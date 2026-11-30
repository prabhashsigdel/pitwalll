# PITWALL in one container: FastAPI serves the API (/api) and the built React site (/).
#
#   docker build -t pitwall .
#   docker run --rm -p 8080:8080 pitwall      ->  http://localhost:8080
#
# The race data (data/f1.duckdb and data/circuits_2026.json) is copied in from your
# machine: it isn't in git, so build from this folder (fly deploy does), not from GitHub.

# --- 1. the React site -> web/dist -------------------------------------------------
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- 2. the API, serving the site --------------------------------------------------
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PITWALL_SKIP_FASTF1=1 \
    PITWALL_HIDE_DOCS=1 \
    PORT=8080
WORKDIR /app

COPY requirements.txt ./
# generous timeout and retries: a slow mirror shouldn't fail the whole build
RUN pip install --no-cache-dir --timeout 120 --retries 10 -r requirements.txt

COPY api/ api/
COPY src/ src/
COPY data/f1.duckdb data/circuits_2026.json data/
COPY --from=web /web/dist web/dist
RUN mkdir -p cache \
    && useradd --create-home pitwall \
    && chown -R pitwall /app
USER pitwall

EXPOSE 8080
# no --reload (that's for development); one worker keeps the in-memory cache simple
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT}"]
