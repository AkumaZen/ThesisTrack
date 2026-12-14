# Concall document service. In production (deploy/docker-compose.prod.yml) it runs internal.py's app:
# the same FastAPI service plus POST /_internal/concall-research, which keeps downloaded PDFs in
# Postgres (valuation.master_tracker_documents). Reachable only on the internal Docker network.
FROM python:3.12-slim
WORKDIR /service
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN useradd --system --uid 10001 concall && mkdir -p /data/downloads && chown concall /data/downloads
ENV CONCALL_DATA_DIR=/data/downloads PYTHONUNBUFFERED=1
USER concall
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status == 200 else 1)"]
# One worker: the downloader serialises work per company with in-process locks.
CMD ["uvicorn", "internal:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
