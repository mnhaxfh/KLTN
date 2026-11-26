FROM python:3.11-slim

WORKDIR /app

# libsndfile1 cần cho một số bản sherpa-onnx wheel xử lý audio
RUN apt-get update && apt-get install -y --no-install-recommends \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-agents.txt .
RUN pip install --no-cache-dir -r requirements-agents.txt

COPY agent_worker.py .

CMD ["python", "agent_worker.py", "start"]