const clients = new Map()

export default {
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Asteroids Relay Ready")
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)

    handleConnection(server)

    return new Response(null, {
      status: 101,
      webSocket: client
    })
  }
}

function handleConnection(ws) {
  const id = crypto.randomUUID()

  clients.set(id, { ws, state: null })
  ws.accept()

  ws.addEventListener("message", event => {
    try {
      const data = JSON.parse(event.data)
      clients.get(id).state = data
      broadcast()
    } catch {}
  })

  ws.addEventListener("close", () => {
    clients.delete(id)
    broadcast()
  })
}

function broadcast() {
  const states = []

  for (const client of clients.values()) {
    if (client.state) {
      states.push(client.state) // IMPORTANT CHANGE
    }
  }

  const payload = JSON.stringify(states)

  for (const client of clients.values()) {
    try {
      client.ws.send(payload)
    } catch {}
  }
}
