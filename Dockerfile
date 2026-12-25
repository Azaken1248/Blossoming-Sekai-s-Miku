# syntax=docker/dockerfile:1
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base
WORKDIR /app
COPY package.json package-lock.json .npmrc ./

FROM base AS dependencies
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS docs
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run docs:build

FROM base
RUN apt-get update \
    && apt-get install -y --no-install-recommends libjemalloc2 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /app/.cache
COPY --from=dependencies /app/node_modules ./node_modules
COPY API ./API
COPY Cards ./Cards
COPY Config ./Config
COPY DB ./DB
COPY Discord ./Discord
COPY Runtime ./Runtime
COPY Services ./Services
COPY Staging ./Staging
COPY Utils ./Utils
COPY scripts ./scripts
COPY bot.js icon.png LICENSE ./
COPY --from=docs /app/docs/.vitepress/dist ./docs/.vitepress/dist
ENV LD_PRELOAD=libjemalloc.so.2 \
    FONTCONFIG_FILE=/app/Cards/fonts.conf \
    XDG_CACHE_HOME=/app/.cache
ARG REVISION=unknown
LABEL org.opencontainers.image.source=https://github.com/Azaken1248/Blossoming-Sekai-s-Miku \
      org.opencontainers.image.revision=$REVISION
USER node
ENTRYPOINT ["node"]
CMD ["bot.js"]
