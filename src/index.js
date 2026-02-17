// Durable Object class - ensures all WebSocket connections are handled by a single instance
export class GameRoom {
  constructor(state, env) {
    this.state = state
    this.env = env
    this.clients = new Map()
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Asteroids Relay Ready", { status: 426 })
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
    if (request.headers.get("Upgrade") !== "websocket") {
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
