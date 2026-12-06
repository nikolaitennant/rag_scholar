# Multi-stage Dockerfile for RAG Scholar

FROM python:3.11-slim AS encoder
COPY dev/bundle-encoder.py /tmp/bundle-encoder.py
RUN python /tmp/bundle-encoder.py /opt/rag-scholar/minilm

# Stage 1: Builder
FROM python:3.11-slim AS builder

WORKDIR /app

# Copy dependency files and source (needed for build)
COPY pyproject.toml README.md ./
COPY src/ ./src/

# Install Python dependencies (can cache if pyproject.toml unchanged)
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --disable-pip-version-check --retries 5 ".[hosted]"

# Stage 2: Runtime
FROM python:3.11-slim

WORKDIR /app

COPY --from=dopplerhq/cli:3.77.1@sha256:955488ce31f51293e8f956fa1ce138664134699350d5ad690a5d7889ef92af87 /bin/doppler /usr/local/bin/doppler

COPY --from=encoder /opt/rag-scholar/minilm /opt/rag-scholar/minilm

# Copy from builder
COPY --from=builder /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

# Copy application code
COPY src/ ./src/
COPY pyproject.toml ./

# Set environment variables
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app/src

# Expose port (Cloud Run will set PORT env var)
EXPOSE 8080

# Cloud Run can inject settings directly or provide a Doppler token.
CMD ["sh", "-c", "if [ -n \"$DOPPLER_TOKEN\" ]; then exec doppler run -- \"$@\"; fi; exec \"$@\"", "rag-scholar", "python", "-m", "rag_scholar.main"]
