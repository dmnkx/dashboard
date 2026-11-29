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

## Dashboard administrator mode

The OTP button accepts a six-digit TOTP from your authenticator. The HTTPS dashboard session lasts one hour. The logout button ends it immediately. Management links appear only during that session. The management services still enforce their own login and proxy access rules for anyone visiting them directly.

Store a randomly generated Base32 TOTP secret in a password manager and place a copy in the Compose `dashboard-secrets` volume as `totp`. The file must be readable by the container user (UID 65534). The dashboard mounts the volume read-only and reads the secret at startup. Restart the dashboard after rotating the secret in the volume and authenticator.

## Todoist tasks

The `할 일` view shows Todoist tasks due today or overdue. The dashboard backend calls the Todoist API v1 with your personal API token, so the token never reaches the browser. Visitors see only tasks with the public label (`공개` by default) and cannot change them. During an OTP administrator session, the view shows every matching task and lets you complete a task or undo a non-recurring completion.

Copy the API token from Todoist under Settings → Integrations → Developer. Store it in the `dashboard-secrets` volume as `todoist`, then restart the dashboard. For example, run the following in a terminal, paste the token, and press Ctrl+D:

```sh
docker run --rm -i -v dashboard_dashboard-secrets:/secrets alpine \
  sh -c 'umask 022; cat > /secrets/todoist'
docker compose -f compose.yaml -f compose.proxy.yaml restart
```

`DASHBOARD_TODOIST_FILTER` overrides the Todoist filter, which defaults to `today | overdue`. `DASHBOARD_TODOIST_PUBLIC_LABEL` overrides the public label. The dashboard caches task lists for 30 seconds and project names for five minutes to stay within the Todoist request limits.
