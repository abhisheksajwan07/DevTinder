FROM node:24-alpine AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ENV VITE_API_URL=/v1
RUN npm run build

FROM node:24-alpine AS server-builder

WORKDIR /app/server
COPY server/package*.json ./
COPY server/vendor ./vendor
RUN npm ci
COPY server/ ./
RUN npm run build

FROM node:24-alpine AS runner

WORKDIR /app/server
COPY server/package*.json ./
COPY server/vendor ./vendor
RUN npm ci --omit=dev

COPY --from=server-builder /app/server/dist ./dist
COPY --from=server-builder /app/server/drizzle/migrations ./drizzle/migrations
COPY --from=frontend-builder /app/frontend/dist ./public

ENV NODE_ENV=production
ENV RUN_WORKERS_IN_PROCESS=true
ENV DB_POOL_MAX=10
ENV DB_CONNECTION_TIMEOUT_MS=10000

EXPOSE 10000
CMD ["node", "dist/server.js"]
