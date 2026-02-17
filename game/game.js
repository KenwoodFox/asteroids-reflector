// ==== Config / Connection ====
const isLocal =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"

const WS_URL = isLocal
  ? "ws://localhost:8787"
  : "wss://asteroids-reflector.kenwood364.workers.dev"

let ws = null
let gameStarted = false

// ==== Canvas / Rendering Setup ====
const canvas = document.getElementById("game")
const ctx = canvas.getContext("2d")

// Fixed game dimensions
canvas.width = 300
canvas.height = 800

// ==== Cookie Utilities ====
function getCookie(name) {
  const value = `; ${document.cookie}`
  const parts = value.split(`; ${name}=`)
  if (parts.length === 2) return parts.pop().split(';').shift()
  return null
}

function setCookie(name, value, days = 365) {
  const expires = new Date()
  expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000)
  document.cookie = `${name}=${value};expires=${expires.toUTCString()};path=/`
}

// ==== Player Name ====
function getPlayerName() {
  let name = getCookie('playerName')
  if (!name) {
    name = prompt('Enter your name:') || 'Player'
    if (name.trim()) {
      setCookie('playerName', name.trim())
      name = name.trim()
    } else {
      name = 'Player'
    }
  }
  return name
}

const playerName = getPlayerName()

// ==== Game Constants ====
const PROJECTILE_SPEED = 8
const PROJECTILE_MAX_DISTANCE = 300
const RESPAWN_TIME = 10000 // 10 seconds in milliseconds
const MAX_SHIP_SPEED = 5 // Maximum velocity
const ROTATION_SPEED = 0.05 // Radians per frame (will be multiplied by delta)
const THRUST_ACCELERATION = 0.2 // Acceleration per frame (will be multiplied by delta)
const FRICTION = 0.99 // Velocity decay per frame
// Sidenote: all of these are client side and could tottally be changed or hacked, oops. sorry not sorry!

// ==== Game State ====
const id = crypto.randomUUID()
const color = `hsl(${Math.random() * 360}, 80%, 60%)`

// Players keyed by id
let players = {}

// Local ship state
let ship = {
  x: canvas.width / 2,
  y: canvas.height / 2,
  vx: 0,
  vy: 0,
  angle: 0,
  alive: true,
  respawnAt: 0
}

// Local projectile state (only one at a time)
let projectile = null

// Frame timing for consistent movement
let lastFrameTime = performance.now()
let loopRunning = false

// ==== Input Handling ====
const keys = {}
let spacePressed = false

window.addEventListener("keydown", (e) => {
  keys[e.key] = true
  if (e.key === " " && !spacePressed && ship.alive && !projectile) {
    spacePressed = true
    shoot()
  }
})

window.addEventListener("keyup", (e) => {
  keys[e.key] = false
  if (e.key === " ") {
    spacePressed = false
  }
})

// ==== Networking ====
function setupWebSocket() {
  if (!ws) return // If no websocket, return
  
  ws.onmessage = (event) => {
    const data = JSON.parse(event.data)

    const nextPlayers = {}
    for (const p of data) {
      nextPlayers[p.id] = p
      
      // Sync our local state with server state (for death/respawn)
      if (p.id === id) {
        if (p.alive === false && ship.alive) {
          // Server says we're dead, sync it
          ship.alive = false
          ship.respawnAt = p.respawnAt || Date.now() + RESPAWN_TIME
        }
      }
    }
    players = nextPlayers
  }
}

// ==== Projectile Functions ====
function shoot() {
  if (!ship.alive || projectile) return

  projectile = {
    x: ship.x + Math.cos(ship.angle) * 20,
    y: ship.y + Math.sin(ship.angle) * 20,
    vx: Math.cos(ship.angle) * PROJECTILE_SPEED,
    vy: Math.sin(ship.angle) * PROJECTILE_SPEED,
    startX: ship.x,
    startY: ship.y,
    ownerId: id
  }
}

function updateProjectile() {
  if (!projectile) return

  projectile.x += projectile.vx
  projectile.y += projectile.vy

  // Wrap screen
  projectile.x = (projectile.x + canvas.width) % canvas.width
  projectile.y = (projectile.y + canvas.height) % canvas.height

  // Check max distance
  const dx = projectile.x - projectile.startX
  const dy = projectile.y - projectile.startY
  const distance = Math.sqrt(dx * dx + dy * dy)

  if (distance > PROJECTILE_MAX_DISTANCE) {
    projectile = null
  }
}

function checkCollisions() {
  if (!ship.alive) return

  // Check collisions with all projectiles from all players
  for (const pid in players) {
    const p = players[pid]
    
    // Skip if no projectile
    if (!p.projectile) continue
    
    // Skip if this projectile belongs to us
    if (p.projectile.ownerId === id) continue

    // Simple distance-based collision
    const dx = p.projectile.x - ship.x
    const dy = p.projectile.y - ship.y
    const distance = Math.sqrt(dx * dx + dy * dy)

    if (distance < 15) {
      // We got hit!
      ship.alive = false
      ship.respawnAt = Date.now() + RESPAWN_TIME
      projectile = null // Clear our projectile if we have one
      break
    }
  }
}

// ==== Simulation / Update ====
function update(deltaTime) {
  const now = Date.now()
  
  // Normalize delta time to 60fps (16.67ms per frame)
  // This ensures consistent movement regardless of actual frame rate
  const normalizedDelta = Math.min(deltaTime / 16.67, 2.0) // Cap at 2x to prevent huge jumps

  // Handle respawn
  if (!ship.alive && now >= ship.respawnAt) {
    ship.alive = true
    ship.x = canvas.width / 2
    ship.y = canvas.height / 2
    ship.vx = 0
    ship.vy = 0
  }

  // Only update ship if alive
  if (ship.alive) {
    if (keys["ArrowLeft"]) ship.angle -= ROTATION_SPEED * normalizedDelta
    if (keys["ArrowRight"]) ship.angle += ROTATION_SPEED * normalizedDelta

    if (keys["ArrowUp"]) {
      ship.vx += Math.cos(ship.angle) * THRUST_ACCELERATION * normalizedDelta
      ship.vy += Math.sin(ship.angle) * THRUST_ACCELERATION * normalizedDelta
    }

    // Clamp velocity to max speed
    const speed = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy)
    if (speed > MAX_SHIP_SPEED) {
      ship.vx = (ship.vx / speed) * MAX_SHIP_SPEED
      ship.vy = (ship.vy / speed) * MAX_SHIP_SPEED
    }

    ship.x += ship.vx * normalizedDelta
    ship.y += ship.vy * normalizedDelta

    // Apply friction
    ship.vx *= Math.pow(FRICTION, normalizedDelta)
    ship.vy *= Math.pow(FRICTION, normalizedDelta)

    // Wrap screen
    ship.x = (ship.x + canvas.width) % canvas.width
    ship.y = (ship.y + canvas.height) % canvas.height
  }

  // Update our local projectile
  updateProjectile()
  
  // Check collisions
  checkCollisions()

  // Send our state to the server
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(
      JSON.stringify({
        id,
        name: playerName,
        x: ship.x,
        y: ship.y,
        vx: ship.vx,
        vy: ship.vy,
        angle: ship.angle,
        color,
        alive: ship.alive,
        respawnAt: ship.respawnAt,
        projectile: projectile
      })
    )
  }
}

// ==== Rendering ====
function drawShip(x, y, angle, color, alive = true) {
  if (!alive) return // Don't draw dead ships
  
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(15, 0)
  ctx.lineTo(-10, -10)
  ctx.lineTo(-10, 10)
  ctx.closePath()
  ctx.stroke()
  ctx.restore()
}

function drawProjectile(x, y, color) {
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawPlayerName(x, y, name, color, alive = true) {
  if (!alive) {
    // Show respawn timer
    const p = players[id] || ship
    if (p && p.respawnAt) {
      const timeLeft = Math.ceil((p.respawnAt - Date.now()) / 1000)
      if (timeLeft > 0) {
        name = `Respawn in ${timeLeft}s`
      }
    } else {
      return
    }
  }
  
  ctx.save()
  ctx.fillStyle = color
  ctx.font = '12px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  
  // Draw text shadow for readability
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
  ctx.fillText(name, x + 1, y - 15 + 1)
  
  ctx.fillStyle = color
  ctx.fillText(name, x, y - 15)
  ctx.restore()
}

function render() {
  ctx.fillStyle = "black"
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Draw all projectiles first (so they appear behind ships)
  for (const pid in players) {
    const p = players[pid]
    if (p.projectile) {
      drawProjectile(p.projectile.x, p.projectile.y, p.color)
    }
  }
  
  // Draw local projectile
  if (projectile) {
    drawProjectile(projectile.x, projectile.y, color)
  }

  // Draw all ships
  for (const pid in players) {
    const p = players[pid]
    const isAlive = p.alive !== false
    drawShip(p.x, p.y, p.angle, p.color, isAlive)
    if (p.name) {
      drawPlayerName(p.x, p.y, p.name, p.color, isAlive)
    }
  }
  
  // Draw local ship (if we're not in players yet or for local state)
  if (ship.alive) {
    drawShip(ship.x, ship.y, ship.angle, color, true)
    drawPlayerName(ship.x, ship.y, playerName, color, true)
  } else {
    // Show respawn timer even when dead
    drawPlayerName(ship.x, ship.y, playerName, color, false)
  }
}

// ==== Main Loop ====
function loop(currentTime) {
  // Calculate delta time
  const deltaTime = currentTime - lastFrameTime
  lastFrameTime = currentTime
  
  // Update
  update(deltaTime)
  // Render the game
  render()
  // Request next frame
  requestAnimationFrame(loop)
}

// ==== Start Screen ====
function startGame() {
  if (gameStarted) return
  gameStarted = true

  // Hide start screen
  const startScreen = document.getElementById("startScreen")
  if (startScreen) {
    startScreen.classList.add("hidden")
  }

  // Create WebSocket connection
  ws = new WebSocket(WS_URL)
  
  // Setup message handler
  setupWebSocket()

  ws.onopen = () => {
    // Only start the loop once
    if (!loopRunning) {
      loopRunning = true
      lastFrameTime = performance.now()
      requestAnimationFrame(loop)
    }
  }
}

// Wait for user input to start
const startScreen = document.getElementById("startScreen")
if (startScreen) {
  startScreen.addEventListener("click", startGame)
  
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !gameStarted) {
      startGame()
    }
  })
}

