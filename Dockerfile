# ---- build ----
FROM node:26-slim AS build
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
# Retry flags make transient registry failures in CI non-fatal.
RUN npm ci --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-timeout=300000

COPY packages packages
COPY apps apps
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:26-slim
ENV NODE_ENV=production \
    PREFS_FILE=/data/prefs.json \
    PORT=8090 \
    HOST=0.0.0.0
WORKDIR /app

# npm does not hoist every workspace dependency to the root, so the whole pruned install is kept.
COPY --from=build /app /app

# Linked folders are mounted at /projects; the preferences file lives in the /data volume.
RUN mkdir -p /data /projects && chown node:node /data /projects
USER node
EXPOSE 8090
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 8090}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "apps/server/dist/main.js"]
