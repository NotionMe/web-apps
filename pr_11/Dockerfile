# ---- Етап 1: збірка TypeScript та встановлення залежностей ----
FROM node:24-alpine AS builder

# better-sqlite3 компілюється з вихідних кодів, тому потрібен toolchain
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- Етап 2: мінімальний робочий образ ----
FROM node:24-alpine AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/store.sqlite

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "dist/main"]
