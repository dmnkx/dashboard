#!/bin/sh
# 1Password에서 설정과 비밀값을 읽어 Docker Compose를 실행합니다.
#   ./deploy.sh              비밀값 동기화 후 빌드·배포 (docker compose up -d --build)
#   ./deploy.sh restart      비밀값 동기화 후 재시작 (토큰을 바꾼 뒤 사용)
#   ./deploy.sh <명령...>    그 밖의 Compose 명령 (예: ./deploy.sh logs -f)
set -eu
cd "$(dirname "$0")"
command -v op >/dev/null || { echo '1Password CLI(op)가 필요합니다.' >&2; exit 1; }

volume=dashboard_dashboard-secrets
# 볼륨 파일 이름과 1Password 참조. 값은 파이프로만 전달해 명령 인자와 출력에 남기지 않습니다.
secrets='
totp op://MINIPC/j3bhl5y3fv6eou4kz4akfwbobi/TOTP_dashboard-otp
todoist op://MINIPC/tfmro32hsqxl4xnumebaracpsq/todoist-token
'

sync_secrets() {
  docker volume create "$volume" >/dev/null
  echo "$secrets" | while read -r name reference; do
    [ -n "$name" ] || continue
    op read --no-newline "$reference" | docker run --rm -i -v "$volume:/secrets" alpine:3 \
      sh -c "umask 022; cat > /secrets/.$name.tmp && mv /secrets/.$name.tmp /secrets/$name"
    echo "1Password 비밀값 동기화: $name"
  done
}

if [ "$#" -eq 0 ]; then set -- up -d --build; fi
case "$1" in
  up|restart) sync_secrets ;;
esac
exec op run --env-file=dashboard.op.env -- docker compose "$@"
