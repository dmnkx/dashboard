# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 포트폴리오(stat.dmnkx.com)의 원본 저장소를 빌드할 때마다 가져옵니다.
FROM scratch AS portfolio
ADD --keep-git-dir=false https://github.com/dmnkx/dmnkx.github.io.git#master /

FROM python:3.13-alpine
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/main.py backend/oauth.py backend/toss_mcp.py backend/dropbox_mcp.py backend/kakao_mcp.py backend/market.py backend/weather.py backend/history.py backend/activity.py backend/sky.py backend/techfeeds.py backend/push.py backend/portfolio-theme.css ./
# 토스증권 Open API 명세. 조회 전용 MCP 도구(GET 작업)를 이 명세에서 만듭니다.
ADD --chmod=644 https://openapi.tossinvest.com/openapi-docs/latest/openapi.json ./toss-openapi.json
COPY --from=frontend /build/dist ./dist
COPY --from=portfolio /pages ./portfolio/pages
COPY --from=portfolio /assets ./portfolio/assets
USER 65534:65534
CMD ["python", "-B", "main.py"]
