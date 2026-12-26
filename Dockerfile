FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY web/package.json web/package-lock.json* ./web/
RUN npm --prefix web ci

COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/web/dist ./web/dist
COPY --from=builder /app/data/raw ./data/raw

RUN mkdir -p /app/data
EXPOSE 3000
CMD ["node", "--no-warnings=ExperimentalWarning", "server/dist/index.js"]
