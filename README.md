# Asteroids Reflector

I kept getting pushed to try out cloudflare workers and thought this could be a fun project!

Its meant to just share the state between multiple mini-game instances for my capstone website https://team-thermocline.github.io

## Local Development

1. **Start the local development server:**
   ```bash
   npx wrangler dev
   ```
   This will start the worker on `http://localhost:8787`

2. **Open the test client:**
   - Open `test/index.html` in your browser (or serve it with a simple HTTP server)
   - The client will automatically detect localhost and connect to `ws://localhost:8787`
   - Open multiple browser windows/tabs to test multiplayer functionality

3. **Test with multiple clients:**
   - Open `test/index.html` in multiple browser windows
   - All players should see each other's ships in real-time
   - Use arrow keys to control your ship:
     - `←` / `→` : Rotate
     - `↑` : Thrust

## Deployment

```bash
npx wrangler deploy
```
