FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
FROM base AS build
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --offline --no-audit --no-fund && rm -rf .next/cache
FROM base
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["npm","run","start","--","--hostname","0.0.0.0"]
