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

To add a shadcn/ui component, run `npx shadcn add <component>` from `frontend/`. The CLI writes components to `frontend/src/components/ui/`. `frontend/src/shadcn.css` contains the Tailwind theme for those components.

## Connect to Nginx Proxy Manager

Use the Compose override when Nginx Proxy Manager runs in Docker on the same host. It joins the existing proxy, PostgreSQL, and Portainer networks. Their Docker network names can be overridden with `DASHBOARD_PROXY_NETWORK`, `DASHBOARD_DATABASE_NETWORK`, and `DASHBOARD_PORTAINER_NETWORK`.

```sh
docker compose -f compose.yaml -f compose.proxy.yaml up -d --build
```

Set the Nginx Proxy Manager upstream scheme to `http`, host to `dashboard`, and port to `3000`.

For normal access, bookmark the HTTPS URL configured on the proxy host. Users can open that URL without Tailscale and sign in with the proxy access-list credentials. Set `DASHBOARD_PROXY_URL` and `DASHBOARD_PORTAINER_URL` to the full HTTPS URLs of the two management proxy hosts. Where a URL is unset, its link uses the corresponding management port on `DASHBOARD_SERVICE_HOST` or on the dashboard hostname. Keep the dashboard container port private when exposing the proxy publicly.
