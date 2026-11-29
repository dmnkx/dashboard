# Repository Guidelines

## Project Structure

- `frontend/src/main.tsx` contains the React dashboard and its polling logic. `frontend/src/style.css` defines the responsive layout and status animations. `frontend/index.html` is the Vite entry point. Vite generates production assets in `frontend/dist/`.
- `backend/main.py` defines the FastAPI status and configuration endpoints, collects Linux host metrics, and serves the bundled frontend in production.
- `Dockerfile` builds both layers. `compose.yaml` defines the standalone service. `compose.proxy.yaml` connects it to the existing Nginx Proxy Manager, PostgreSQL, and Portainer networks.

## Build and Development

- `python -m venv .venv` creates a local backend environment. Activate it and run `pip install -r backend/requirements.txt`.
- `uvicorn main:app --app-dir backend --port 8000` runs the API on a Linux host. Run `npm ci && npm run dev` from `frontend/` in another terminal. Vite forwards `/api` to port 8000.
- `npm run build` from `frontend/` type-checks the TypeScript and builds production assets.
- `docker compose up -d --build` builds and runs the container. For an explicit proxy deployment, add `-f compose.yaml -f compose.proxy.yaml` before `up`.

## Coding Style

Use two-space indentation in TypeScript and four spaces in Python. Follow the existing PascalCase React component names, camelCase TypeScript names, snake_case Python names, and kebab-case CSS classes. Keep UI copy in Korean. Keep deployment-specific addresses in local configuration and keep `.env` files and credentials out of Git.

## Validation

The repository has no automated test runner, coverage threshold, or dedicated linter. Run the frontend build and `git diff --check`. For runtime changes, verify `/` serves the new bundle and `/api/status` returns metrics and service connectivity. Check visual or timing changes in a browser when available and record what was verified.

## Issues, Commits, and Pull Requests

Open a GitHub issue before starting each requested dashboard change. Use concise, imperative commit subjects, such as `Smooth the dashboard refresh gauge`. After validation, push the commit, post the result and commit link on the issue, and close it. Leave blocked work open. If opening a pull request, link the issue, summarize the change, report verification, and include screenshots for visual changes when available.
