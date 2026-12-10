# syntax=docker/dockerfile:1

FROM node:22.23.1-bookworm-slim AS base

WORKDIR /app

# Keep the container aligned with the npm version pinned by package.json.
RUN npm install --global npm@12.0.2

FROM base AS build

# Public frontend values are compiled into the Vite bundle. Never pass secrets
# through these build arguments; runtime secrets are supplied by Compose.
ARG VITE_API_URL
ARG VITE_COMPANY_NAME
ARG COMPANY_NAME
ARG COMPANY_BRAND_NAME
ENV VITE_API_URL=${VITE_API_URL} \
    VITE_COMPANY_NAME=${VITE_COMPANY_NAME} \
    COMPANY_NAME=${COMPANY_NAME} \
    COMPANY_BRAND_NAME=${COMPANY_BRAND_NAME}

# ssh2/cpu-features may need native compilation on platforms without a
# matching prebuilt binary. Keep the toolchain out of the final image.
RUN apt-get update \
  && apt-get install --no-install-recommends --yes python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .
RUN npm run build

FROM base AS production-deps

# Install native modules once more without the build-only dependencies. The
# repository .npmrc enables dev dependencies, so use the explicit peer option
# here instead of copying that file into this stage.
RUN apt-get update \
  && apt-get install --no-install-recommends --yes python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --legacy-peer-deps

FROM base AS runtime

ENV NODE_ENV=production \
    IN_DOCKER=true \
    PORT=3001 \
    UPLOAD_PATH=/app/uploads

COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/api ./api
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/migrations ./migrations
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/src/theme ./src/theme

RUN mkdir -p /app/uploads \
  && chown node:node /app/uploads

USER node

EXPOSE 3001

# Longer start-period for cold boot (DB/Redis mesh + Node import graph).
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--import", "tsx", "api/server.ts"]
