# Stage 1: Build frontend
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

# Stage 2: Production runtime
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=18083 \
    DATA_DIR=/app/assets-data

COPY package.json ./
COPY server.cjs ./
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/assets-data

EXPOSE 18083

CMD ["node", "server.cjs"]
