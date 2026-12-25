# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/api/Dockerfile -t alocamio-api .
FROM node:20.19-bookworm-slim AS build
# Prisma's migration engine needs OpenSSL; the slim image does not ship it.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm ci -w @alocamio/shared -w @alocamio/api --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @alocamio/shared && npm run build -w @alocamio/api

# One-shot job: applies pending migrations, then exits. Run it before each API release.
FROM build AS migrate
WORKDIR /app/apps/api
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:20.19-bookworm-slim AS runtime
ENV NODE_ENV=production
# Prisma's migration engine needs OpenSSL; the slim image does not ship it.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# Scripts stay on: @prisma/engines downloads the migration engine for this platform.
RUN npm ci -w @alocamio/shared -w @alocamio/api --omit=dev && npm cache clean --force
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
COPY --chmod=755 apps/api/docker-entrypoint.sh apps/api/
# Private uploads when STORAGE_DRIVER=local: mount a persistent volume here, never a public folder.
RUN mkdir -p /data/uploads && chown -R node:node /data
ENV STORAGE_DIR=/data/uploads PORT=4000
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Applies migrations, then starts. RUN_MIGRATIONS=false to skip (when a separate job runs them).
CMD ["./docker-entrypoint.sh"]
