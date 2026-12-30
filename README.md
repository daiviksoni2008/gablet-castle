# GABLET CASTLE

A real-time two-player Tic Tac Toe game built with React, Vite, and Socket.IO.

There is no cloud database and no external account setup. Room state is kept temporarily in memory by the WebSocket server.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in two browser tabs or devices.

For phones on the same network, open the LAN address printed by Vite, usually `http://192.168.x.x:5173`.

## Deploy

Vercel hosts the frontend, but this app also requires a persistent Socket.IO server. Deploy the server separately to a Node host that supports WebSockets (for example Render), then:

1. Deploy this project to Vercel. Use the repository root as the project root and the default Vite build settings.
2. Deploy the WebSocket server from the same repository to a WebSocket-capable Node host. Set its start command to `npm start`; it listens on the host-provided `PORT`.
3. In Vercel project settings, add `VITE_SOCKET_URL` with the server's public HTTPS URL (for example `https://your-service.onrender.com`) and redeploy.

Without `VITE_SOCKET_URL`, the client connects to the same origin; that is suitable for local development with the Vite proxy, not a Vercel-only deployment.

Room state is held in server memory, so it is lost when the server restarts or sleeps. Keep a single server instance; multiple instances do not share rooms.