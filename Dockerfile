# Multi-stage Dockerfile for Photobooth Application (matching undangan-digital pattern)
# Stage 1: Build frontend (client/dist) with Bun
FROM oven/bun:1-alpine AS client-builder

WORKDIR /app/client

COPY client/package.json ./
RUN bun install

COPY client ./

ENV NODE_ENV=production
ENV VITE_API_BASE_URL=""
RUN bun run build


# Stage 2: Install server dependencies and generate Prisma client
FROM oven/bun:1-alpine AS server-builder

WORKDIR /app/server

# Install openssl required by Prisma engine on Alpine
RUN apk add --no-cache openssl

COPY server/package.json ./
COPY server/prisma ./prisma/

RUN bun install --production

# Generate Prisma Client (requires prisma CLI which is in devDependencies)
RUN bunx prisma generate


# Stage 3: Production runner
FROM oven/bun:1-alpine AS runner

WORKDIR /app

# Install openssl required by Prisma engine on Alpine
RUN apk add --no-cache openssl

ENV NODE_ENV=production
ENV PORT=5025
ENV SERVE_STATIC=true

# Copy server dependencies (with generated Prisma client) first so layer stays cached
COPY --chown=bun:bun --from=server-builder /app/server/node_modules ./server/node_modules
COPY --chown=bun:bun server/package.json ./server/package.json
COPY --chown=bun:bun server/prisma ./server/prisma
COPY --chown=bun:bun server/docker-entrypoint.sh ./docker-entrypoint.sh

# Copy static frame assets
COPY --chown=bun:bun client/public/frames ./client/public/frames

# Copy frequently changed code and built frontend last
COPY --chown=bun:bun server/src ./server/src
COPY --chown=bun:bun --from=client-builder /app/client/dist ./client/dist

# Ensure entrypoint executable and runtime directories exist with bun ownership
# (Avoid `chown -R /app` which duplicates node_modules into a huge extra layer)
RUN chmod +x /app/docker-entrypoint.sh && \
    mkdir -p /app/server/uploads /app/server/data && \
    chown bun:bun /app /app/server /app/server/uploads /app/server/data

USER bun

EXPOSE 5025

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:${PORT:-5025}/health || exit 1

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["bun", "server/src/index.js"]
