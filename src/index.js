// Durable Object class - ensures all WebSocket connections are handled by a single instance
export class GameRoom {
  constructor(state, env) {
    this.state = state
    this.env = env
    this.clients = new Map()
    this.MAX_PLAYERS = parseInt(env.MAX_PLAYERS || "40", 10)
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

    this.clients.set(id, { ws, state: null })
    ws.accept()

    ws.addEventListener("message", event => {
      try {
        const data = JSON.parse(event.data)
        this.clients.get(id).state = data
        this.broadcast()
      } catch {}
    })

    ws.addEventListener("close", () => {
      this.clients.delete(id)
      this.broadcast()
    })
  }

  broadcast() {
    const states = []

    for (const client of this.clients.values()) {
      if (client.state) {
        states.push(client.state)
      }
    }

    const payload = JSON.stringify(states)

    for (const client of this.clients.values()) {
      try {
        client.ws.send(payload)
      } catch {}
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
