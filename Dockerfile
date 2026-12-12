FROM node:24-slim AS website
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts eslint.config.js index.html ./
COPY public public
COPY src src
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY server/requirements.txt server/
RUN pip install --no-cache-dir -r server/requirements.txt
COPY server server
COPY --from=website /app/dist dist
RUN useradd --create-home app
USER app
ENV PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=30s --start-period=20s --start-interval=1s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/routes', timeout=3)"]
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8000"]
