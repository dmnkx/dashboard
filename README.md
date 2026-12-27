# MINIPC Dashboard

React and TypeScript render server metrics and service connectivity. FastAPI serves the built page and its API from a single container. Service status reports whether the local TCP port accepts connections.

## Run with Docker Compose

```sh
docker compose up -d --build
```

Open `http://127.0.0.1:3000/` on the Linux host. The service listens on loopback by default. To make it available on Tailscale, set `DASHBOARD_BIND` to the host's Tailscale IPv4 address. `DASHBOARD_PORT` can override the listening port and `DASHBOARD_SERVICE_HOST` can override the hostname used in the admin links.

## Install as an app (PWA)

The dashboard is a Progressive Web App. Over HTTPS, such as `https://dmnkx.com`, Chrome and Edge offer to install it from the address bar, and the command palette (`Ctrl+K`) lists **앱 설치** while installation is available. On iOS, open it in Safari and choose Share → Add to Home Screen.

- `frontend/public/manifest.webmanifest` sets the name, the standalone display mode, the VSCode-style theme colors, the icons in `frontend/public/icons/`, and shortcuts to the 서버 상태, 할 일, 최신뉴스, and 포트폴리오 views.
- `frontend/public/sw.js` serves hashed `/assets/*` files and icons cache-first and keeps the 60 newest assets. Navigation goes to the network first and falls back to the last fetched page when the device is offline. The service worker never handles `/api/`, `/mcp`, `/oauth/`, `/.well-known/`, or `/portfolio-files/` requests, so administrator data and tokens never reach the device cache.
- The backend serves `/manifest.webmanifest` and `/sw.js` with `Cache-Control: no-cache` so that new deployments take effect immediately. To clear old caches, change `CACHE` in `sw.js`.

## Deploy

The MINIPC deployment keeps its settings and secrets outside this repository instead of in a `.env` file. A private deployment script injects them when `./deploy.sh` runs. This repository holds none of the values or references.

```sh
./deploy.sh            # sync secrets, then build and start
./deploy.sh restart    # sync secrets, then restart after changing a secret
./deploy.sh logs -f    # any other Compose command
```

`./deploy.sh` calls the private script at `DEPLOY_SCRIPT` (default `/srv/deploy/dashboard-deploy.sh`). Without it, the script runs `docker compose` with the defaults in `compose.yaml`. The private script supplies the settings (`DASHBOARD_BIND`, `DASHBOARD_SERVICE_HOST`, `DASHBOARD_PROXY_URL`, `DASHBOARD_PORTAINER_URL`, `DASHBOARD_PUBLIC_IP_HOST`, and the Todoist filters), the Compose file list, and the secrets. Before `up` and `restart`, it writes the TOTP secret, Todoist token, MCP token, OAuth signing key, and Toss and Kakao Pay Securities credentials to the `dashboard-secrets` volume. The secret values pass only through pipes. They never appear in command arguments, terminal output, or the container environment. The service keeps its read-only root filesystem, and the volume survives reboots, so the container can restart on its own.

## Dropbox MCP server

`backend/dropbox_mcp.py` serves Dropbox files over MCP at `/mcp/dropbox`, with the same bearer token or OAuth authentication as the Toss server. The server confines every request to one Dropbox folder, `/Claude` by default (`DASHBOARD_DROPBOX_ROOT` changes it). It rewrites each path under that folder, rejects `.` and `..`, restricts search to the folder, and hides results outside it, even if the Dropbox app itself has wider access. The tools list folders, search, read UTF-8 text files up to 2 MB, create folders, and write text files up to 5 MB. Writing refuses to replace an existing file unless the caller passes `overwrite`, and Dropbox keeps the previous version. There are no tools to delete, move, or share.

Prefer a Dropbox app with **App folder** access: the folder restriction then also holds if the refresh token leaks. Create a Dropbox app with **Scoped access** and enable the `files.metadata.read`, `files.content.read`, and `files.content.write` permissions. An app created with **Full Dropbox** access works too, but its token can reach the whole account, so protect it accordingly. The server uses the PKCE flow, so it needs only the app key and a refresh token, not the app secret. Store them in your secret settings as `dropbox-app-key` and `dropbox-refresh-token`, then run `./deploy.sh restart`. Without them, the tools return a setup message.

```sh
claude mcp add --transport http dropbox https://dmnkx.com/mcp/dropbox \
  --header "Authorization: Bearer $MCP_TOKEN"
```

## Kakao Pay Securities MCP server

`backend/kakao_mcp.py` serves the Kakao Pay Securities OpenAPI over MCP at `/mcp/kakao`, with the same bearer token or OAuth authentication as the Toss server. It is read-only. The tools cover accounts, holdings, cash balance, exchange rates, instrument lookup and details, current prices for up to 100 instruments, order books, daily candles, trading warnings, buyable amount, and sellable quantity. Creating or canceling orders and currency exchange are not tools. The server requests only the `openapi:read` scope, and listing order history needs `openapi:trade`, so that is left out as well.

The API uses the OAuth client-credentials flow. A token lasts 24 hours and has no refresh token, and issuing a new token for the same API key revokes the previous one. The server therefore keeps one token for the whole process and issues a new one only when it expires or the API reports it as expired or revoked. Do not use the same API key from another program at the same time, or the two will keep revoking each other's tokens. Kakao also checks the caller's public IPv4 address against the allowed IPs registered for the key, so register the server's address in "내 OpenAPI" on connect.kakaopaysec.com.

Store the Client ID and Client Secret in your secret settings as `kakao-client-id` and `kakao-client-secret`, then run `./deploy.sh restart`. Without them, the tools return a setup message. Without an `account` argument, the account tools use the first stock account.

```sh
claude mcp add --transport http kakaopaysec https://dmnkx.com/mcp/kakao \
  --header "Authorization: Bearer $MCP_TOKEN"
```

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

Store a randomly generated Base32 TOTP secret in the administrator OTP secret. `./deploy.sh` copies it to the Compose `dashboard-secrets` volume as `totp`. The backend accepts either a raw Base32 secret or an `otpauth://` URI. The dashboard mounts the volume read-only and reads the secret at startup. After rotating the secret in your secret settings and your authenticator, run `./deploy.sh restart`.

## Todoist tasks

The `할 일` view shows the Todoist tasks that match a filter as a kanban board. Each column is a Todoist section, in the same order as the Todoist app. Tasks without a section go in a leading `섹션 없음` column, and empty sections still appear as columns. During an OTP administrator session, you can move a card by dragging it to another column or by choosing a column from its select box. `POST /api/todoist/tasks/{id}/move` then moves the task in Todoist, and the backend accepts only sections and projects that appear on the board. The dashboard backend calls the Todoist API v1 with your personal API token, so the token never reaches the browser. Visitors see only tasks that match the public filter and cannot change them. During an OTP administrator session, the view shows every task that matches the administrator filter and lets you complete a task or undo a non-recurring completion.

Copy the API token from Todoist under Settings → Integrations → Developer. Store it as the Todoist token in your secret settings, then run `./deploy.sh restart`.

`DASHBOARD_TODOIST_FILTER` sets the administrator filter, which defaults to `today | overdue`. `DASHBOARD_TODOIST_PUBLIC_FILTER` sets the visitor filter, which defaults to `(today | overdue) & @공개`. The MINIPC deployment sets both to `##MINIPC` in the private deployment settings, so everyone sees the tasks in the MINIPC project and its subprojects. The dashboard caches task lists for 30 seconds and project names for five minutes to stay within the Todoist request limits.

## Server history (PostgreSQL)

Once a minute the backend records CPU, memory and disk usage plus each service's reachability into a `dashboard` database
on the PostgreSQL server (`DASHBOARD_POSTGRES_HOST`/`PORT`/`DB`/`USER`, default `127.0.0.1:5432`, database and role `dashboard`).
The password is read from the `postgres-password` secret. Rows older than 30 days are deleted hourly, and the tables are
created on first connect. `GET /api/history?range=24h|7d|30d` returns averaged buckets and per-service uptime; if the database
is unreachable the rest of the dashboard keeps working and the endpoint reports `available: false`.

## Activity feed

Every 10 minutes the backend reads the public GitHub events of `DASHBOARD_GITHUB_USER` (default `dmnkx`) and stores commits,
issue open/close, pull request and release events in the `activity_events` table (deduplicated by id; push events are expanded
through the compare API because they carry no commit list). Private repositories never appear. `GET /api/activity` returns the latest 300
and requires the OTP administrator session (401 otherwise); the menu, tab and palette entries are hidden until you sign in.

## Media download page

`/download` takes a link to a single Instagram post/reel, YouTube video/short/community post, or X post, lists the images and videos it contains with previews, and downloads only the ones you select (several at once come as one ZIP). Accounts and playlists are not supported. The real feature requires the OTP administrator session. Visitors without it see a notice and a sample screen: any link entered lists two static sample photos (`frontend/public/demo/`) that can be selected or all saved, entirely in the browser with no server calls.

The work runs in a separate `downloader` container (`downloader/`: gallery-dl, yt-dlp, FFmpeg, Node) so the public dashboard image stays small. It publishes `127.0.0.1:3010` only and shares an internal `downloader` network with the dashboard. The dashboard backend (`/api/dl/*`) checks the admin session before forwarding anything. Results are kept in memory for 30 minutes and temporary files are removed after each response. Posts that need an Instagram login are not supported here (no session is configured). Files are capped at 500 MB.

## Sky page

`/sky` shows aircraft over Seoul (OpenSky, anonymous, counted against a 300-calls/day budget), recent earthquakes in East Asia (USGS),
the ISS position (wheretheiss.at) and the planetary K index (NOAA SWPC). `backend/sky.py` caches each source for its own TTL
(60 s / 5 min / 5 s / 10 min) and keeps the last value when a source fails. No keys are needed.

## robots.txt and sitemap

`/robots.txt` and `/sitemap.xml` are generated by the backend (base URL from `DASHBOARD_PUBLIC_URL`, default `https://dmnkx.com`).
The sitemap lists only public screens plus one `/portfolio?p=<id>` entry per portfolio item; the admin-only `/activity` screen is
left out. `robots.txt` asks crawlers to skip `/api/`, `/mcp`, `/oauth/`, `/.well-known/`, `/activity` and the raw portfolio pages.
It is a request to well-behaved crawlers, not access control.

## Latest news

The `최신뉴스` view lists the latest GeekNews posts from `https://feeds.feedburner.com/geeknews-feed`. `DASHBOARD_NEWS_FEED_URL` can point it at another Atom feed. The backend fetches the feed so the browser avoids cross-origin restrictions, then caches it for ten minutes. It converts each post's HTML content to a plain-text summary of at most 200 characters, accepts only `http` and `https` links, and removes `utm_*` tracking parameters. If a refresh fails, the view keeps showing the last feed it fetched, adds a warning, and waits a minute before trying again.

## Portfolio

The `포트폴리오` view brings the portfolio site at `https://stat.dmnkx.com` into the dashboard. Each image build fetches the `master` branch of `dmnkx/dmnkx.github.io` and copies its `pages/` and `assets/` directories into the image, so run `./deploy.sh` to pick up portfolio changes. The backend serves those files under `/portfolio-files/`. `GET /api/portfolio` reads `assets/js/catalog.js` as data and returns the project list without running it.

The list view groups the projects as cards, and the explorer and command palette list them too. Opening a project shows its page in a sandboxed iframe at `/portfolio?p=<id>`. The sandbox omits `allow-same-origin`, so third-party scripts on the page, such as the Mermaid CDN, cannot reach the dashboard or its administrator session.

When the dashboard serves a portfolio page, it inserts `backend/portfolio-theme.css` before `</head>`. That stylesheet maps the portfolio's CSS variables, hardcoded colors, and inline SVG `fill`/`stroke` colors to the dashboard's VSCode Dark Modern palette. It also fixes a few layouts that overflow horizontally. The original site at stat.dmnkx.com keeps its own design.

## MCP servers

The dashboard serves each Model Context Protocol (MCP) server on its own path, `https://dmnkx.com/mcp/<service>`. All services share one OAuth authorization server. Each service registers its own protected resource URL and scopes through `oauth.register_resource()`. A token issued for one service is rejected by every other service.

| Path | Service | Scope |
|---|---|---|
| `/mcp/toss` | Toss Securities, read-only | `toss:read` |
| `/mcp/kakao` | Kakao Pay Securities, read-only | `kakaopaysec:read` |

### Toss Securities MCP server

`https://dmnkx.com/mcp/toss` serves a read-only MCP server for the Toss Securities Open API over Streamable HTTP. `backend/toss_mcp.py` builds one tool for each `GET /api/...` operation in the Toss OpenAPI document, which the image build downloads. That gives 36 tools for quotes, stock information, exchange rates, market calendars, rankings, indices, sectors, accounts, holdings, transactions, order and conditional-order history, buying power, sellable quantity, and commissions. The server exposes no tool that creates, modifies, or cancels orders or conditional orders.

Clients authenticate with `Authorization: Bearer <token>` in one of two ways:

- **Static token** for clients that can send custom headers, such as Claude Code or Cursor: the MCP token stored in your secret settings. The server compares it in constant time.
- **OAuth 2.1** for clients that support only OAuth, such as ChatGPT: `backend/oauth.py` runs a minimal authorization server. The administrator approves each connection with the dashboard OTP.

After 20 failed attempts within a minute, the endpoint returns 429. A 401 response carries `resource_metadata` in its `WWW-Authenticate` header so that clients can discover OAuth.

### OAuth for ChatGPT

- Discovery: `/.well-known/oauth-protected-resource/<service path>` (RFC 9728 path insertion, such as `/.well-known/oauth-protected-resource/mcp/toss`) describes each service and points to the authorization server. The path-less document returns 404. 401 responses name the service's document in `resource_metadata`. The authorization server metadata, `/.well-known/oauth-authorization-server` (RFC 8414, also served as `openid-configuration`) describes it.
- Clients: the server supports Client ID Metadata Documents for HTTPS `client_id` URLs on `DASHBOARD_OAUTH_CIMD_HOSTS`, which defaults to `chatgpt.com,openai.com,claude.ai`. It also supports dynamic client registration at `/oauth/register`, which returns a signed `client_id` instead of storing state. Every client is public: it uses `token_endpoint_auth_method=none` with PKCE `S256`.
- Consent: `/oauth/authorize` reads the `resource` parameter, rejects unknown resources and scopes from other services, and shows the client name, redirect host, service, and scope. A request without `resource` is rejected with `invalid_target`. Approving requires a fresh dashboard OTP and shares the dashboard login's replay protection and attempt limit. Authorization responses include `iss` (RFC 9207).
- Tokens: `/oauth/token` issues one-time authorization codes valid for five minutes, access tokens valid for one hour whose audience is the requested service's resource URL, and rotating refresh tokens valid for 30 days. Each token is a JWT signed with HMAC-SHA256 using the OAuth signing key stored in your secret settings. Tokens survive restarts. To revoke every OAuth connection, rotate that key and run `./deploy.sh restart`.

To add a server in ChatGPT, open Plugins, select **Add custom MCP server**, enter the service URL such as `https://dmnkx.com/mcp/toss`, and choose OAuth. When ChatGPT opens the consent page, enter the dashboard OTP.

```sh
claude mcp add --transport http tossinvest https://dmnkx.com/mcp/toss \
  --header "Authorization: Bearer $MCP_TOKEN"
```

Issue a `client_id` and `client_secret` in the Toss Securities web trading system under Settings → Open API. Register the server's public IP address, the address `dmnkx.com` resolves to, in the allowed IP list. Store the credentials as the Toss `ClientID` and `ClientSecret` in your secret settings, then run `./deploy.sh restart`. The server keeps a single shared access token, because Toss allows only one valid token per client. It renews the token 60 seconds before expiry, or once after an `expired-token`, `token-revoked`, or `invalid-token` response, and retries a 429 response once after `Retry-After`. Account tools use the first account unless the caller passes `account` or `DASHBOARD_TOSS_ACCOUNT` sets an `accountSeq`. `DASHBOARD_MCP_ALLOWED_HOSTS` lists the `Host` header values the endpoint accepts.

## Sample photo credits

The sample photos on the media download page are CC0 (public domain dedication) images from Wikimedia Commons: "Golden-retriever-1827903 1920.jpg" by RetyiRetyi and "Cute Bichon.JPG" by JoshCool776. Attribution is not required; it is listed here for reference.
