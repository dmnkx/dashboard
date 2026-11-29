# MINIPC Dashboard

React and TypeScript render server metrics and service connectivity. FastAPI serves the built page and its API from a single container. Service status reports whether the local TCP port accepts connections.

## Run with Docker Compose

```sh
docker compose up -d --build
```

Open `http://127.0.0.1:3000/` on the Linux host. The service listens on loopback by default. To make it available on Tailscale, set `DASHBOARD_BIND` to the host's Tailscale IPv4 address in a local `.env` file. `DASHBOARD_PORT` can override the listening port and `DASHBOARD_SERVICE_HOST` can override the hostname used in the admin links.

## Develop locally

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn main:app --app-dir backend --port 8000
```

In a second terminal, run `npm ci` and `npm run dev` in `frontend/`. Vite proxies `/api` to FastAPI. The status API reads Linux host metrics.
