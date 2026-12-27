# syntax=docker/dockerfile:1.7
# 미디어 다운로드 작업 컨테이너입니다. 공개 대시보드 컨테이너와 분리해 두고,
# 서버 내부 주소(127.0.0.1)로만 응답하며 대시보드 백엔드가 관리자 인증 후에만 호출합니다.
FROM node:22-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH HOME=/tmp PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
USER 65534:65534
CMD ["python", "app.py"]
