#!/bin/sh
# 배포 진입점입니다.
#   ./deploy.sh              빌드·배포 (docker compose up -d --build)
#   ./deploy.sh restart      재시작 (비밀 설정을 바꾼 뒤 사용)
#   ./deploy.sh <명령...>    그 밖의 Compose 명령 (예: ./deploy.sh logs -f)
# 운영 서버에서는 비공개 배포 구성(DEPLOY_SCRIPT, 기본 /srv/deploy/dashboard-deploy.sh)이
# 설정과 비밀값을 주입해 실행합니다. 구성이 없으면 기본값으로 Docker Compose만 실행합니다.
set -eu
cd "$(dirname "$0")"
script="${DEPLOY_SCRIPT:-/srv/deploy/dashboard-deploy.sh}"
if [ -x "$script" ]; then exec "$script" "$@"; fi
if [ "$#" -eq 0 ]; then set -- up -d --build; fi
exec docker compose "$@"
