// Durable Object class - ensures all WebSocket connections are handled by a single instance
export class GameRoom {
  constructor(state, env) {
    this.state = state
    this.env = env
    this.clients = new Map()
    this.MAX_PLAYERS = parseInt(env.MAX_PLAYERS || "40", 10)
    this.STALE_TIMEOUT = 60000 // 1 minute in milliseconds
    this.lastCleanup = Date.now()
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Asteroids Relay Ready", { status: 426 })
    }

    // Limit number of players on CF side, just in case
    if (this.clients.size >= this.MAX_PLAYERS) {
      return new Response("Server full (max " + this.MAX_PLAYERS + " players)", { 
        status: 503,
        headers: {
          "Retry-After": "10"
        }
      })
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)

    this.handleConnection(server)

    return new Response(null, {
      status: 101,
      webSocket: client
    })
  }

  handleConnection(ws) {
    const id = crypto.randomUUID()
    const now = Date.now()

    this.clients.set(id, { 
      ws, 
      state: null, 
      lastUpdate: now 
    })
    ws.accept()

    ws.addEventListener("message", event => {
      try {
        const data = JSON.parse(event.data)
        const client = this.clients.get(id)
        if (client) {
          client.state = data
          client.lastUpdate = Date.now()
        }
        this.broadcast()
      } catch {}
    })

    ws.addEventListener("close", () => {
      this.clients.delete(id)
      this.broadcast()
    })

    ws.addEventListener("error", () => {
      // Remove client on error
      this.clients.delete(id)
      this.broadcast()
    })
  }

  cleanupStaleClients() {
    const now = Date.now()
    let cleaned = false

    for (const [id, client] of this.clients.entries()) {
      // Remove clients that haven't updated in over 1 minute
      if (now - client.lastUpdate > this.STALE_TIMEOUT) {
        try {
          // Try to close the WebSocket if it's still open
          if (client.ws && client.ws.readyState === 1) {
            client.ws.close(1000, "Stale connection")
          }
        } catch {}
        this.clients.delete(id)
        cleaned = true
      }
    }

    return cleaned
  }

  broadcast() {
    // Clean up stale clients periodically (every 10 seconds)
    const now = Date.now()
    if (now - this.lastCleanup > 10000) {
      this.cleanupStaleClients()
      this.lastCleanup = now
    }

    const states = []
    const clientsToRemove = []

    for (const [id, client] of this.clients.entries()) {
      if (client.state) {
        states.push(client.state)
      }
    }

    const payload = JSON.stringify(states)

    for (const [id, client] of this.clients.entries()) {
      try {
        // Only send to clients with open connections
        if (client.ws && client.ws.readyState === 1) {
          client.ws.send(payload)
        } else {
          // Mark clients with closed connections for removal
          clientsToRemove.push(id)
        }
      } catch (error) {
        // Mark clients that error on send for removal
        clientsToRemove.push(id)
      }
    }

    // Remove closed/errored clients
    for (const id of clientsToRemove) {
      this.clients.delete(id)
    }
  }
}

// Main worker - routes all WebSocket connections to the same Durable Object
export default {
  async fetch(request, env) {
    // Verify origin at Cloudflare Worker level before processing
    const origin = request.headers.get("Origin")
    const allowedOrigins = env.ALLOWED_ORIGINS 
      ? env.ALLOWED_ORIGINS.split(",").map(o => o.trim())
      : ["https://team-thermocline.github.io"]
    
    if (request.headers.get("Upgrade") === "websocket") {
      // I think its safe to exolude and put these here, dev is fine, otherwise only the actual whitelisted origin
      const isAllowed = origin && (
        allowedOrigins.includes(origin) ||
        origin.startsWith("http://localhost") ||
        origin.startsWith("http://127.0.0.1")
      )
      
      if (!isAllowed) {
        return new Response("Forbidden: Origin not allowed", { 
          status: 403,
          headers: {
            "Access-Control-Allow-Origin": allowedOrigins[0] || "*"
          }
        })
      }
    } else {
      // For non-WebSocket requests, return ready status
      return new Response("Asteroids Relay Ready")
    }

    // Get or create the Durable Object instance
    // Using a single ID ensures all connections go to the same instance
    const id = env.GAME_ROOM.idFromName("main")
    const stub = env.GAME_ROOM.get(id)

    // Forward the request to the Durable Object
    return stub.fetch(request)
  }
}
