FROM node:24-alpine AS builder

WORKDIR /app
COPY package*.json ./
COPY vendor ./vendor
RUN npm ci
COPY . .
RUN npm run build


FROM node:24-alpine AS dev

WORKDIR /app
COPY package*.json ./
COPY vendor ./vendor
RUN npm ci
COPY . .

EXPOSE 3000
CMD ["npm", "run", "dev"]


FROM node:24-alpine AS runner

WORKDIR /app
COPY package*.json ./
COPY vendor ./vendor
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/drizzle/migrations ./drizzle/migrations

EXPOSE 3000
CMD ["node", "dist/server.js"]

