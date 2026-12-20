# syntax=docker/dockerfile:1.7
#
# Multi-stage build for the Conduit API.
#   build   : full toolchain, compiles TypeScript with Nx and generates the
#             Prisma client for the runtime platform.
#   runtime : production dependencies only, non-root, no build tools.
#
# Build:  docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -t conduit-api .
# Run:    docker run -p 3000:3000 -e DATABASE_URL=... -e JWT_SECRET=... conduit-api
# Migrate (same image, used by the Kubernetes PreSync job):
#         docker run -e DATABASE_URL=... conduit-api npx prisma migrate deploy

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /src
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*
ENV NX_DAEMON=false NX_NO_CLOUD=true CI=true
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npx prisma generate \
 && npx nx build api --skip-nx-cache

FROM ${NODE_IMAGE} AS runtime
# openssl is required by the Prisma query engine.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=3000

# Nx generates a pruned package.json/lockfile containing only runtime deps.
COPY --from=build /src/dist/api/package.json /src/dist/api/package-lock.json ./
# The Prisma CLI is kept in the image so the same immutable artifact runs the
# schema migration job; versions must match @prisma/client.
# npm and corepack are removed afterwards: nothing at runtime uses them (the
# migration job calls node_modules/.bin/prisma directly), and their bundled
# dependencies are most of what an image scanner finds in a Node base image.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --no-audit --no-fund \
 && npm install --no-save --no-audit --no-fund prisma@4.16.2 \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

COPY --from=build /src/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /src/dist/api ./
# package.json points the Prisma CLI at src/prisma/schema.prisma.
COPY --from=build /src/src/prisma/schema.prisma ./src/prisma/schema.prisma
COPY --from=build /src/src/prisma/migrations ./src/prisma/migrations

ARG GIT_SHA=unknown
ENV GIT_SHA=${GIT_SHA}
LABEL org.opencontainers.image.revision=${GIT_SHA} \
      org.opencontainers.image.source="https://github.com/mdurden/conduit-api"

# The node user (uid 1000) ships with the base image. A numeric UID lets
# Kubernetes verify runAsNonRoot without resolving /etc/passwd.
USER 1000:1000
EXPOSE 3000
CMD ["node", "main.js"]
