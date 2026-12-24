#######################################
# Build stage
#######################################
# Keep the Node.js version in step with .nvmrc, package.json engines and
# .github/workflows/javascript.yml. Pinned to the full patch release so security
# fixes are deliberate and auditable rather than picked up by drift.
FROM node:24.24.0 AS builder

WORKDIR /app

# Install pnpm
ENV PNPM_HOME="/pnpm"
ENV PNPM_STORE_DIR="/pnpm/store"
ENV PATH="$PNPM_HOME:$PATH"

# Install package dependencies (cache first)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm config set store-dir "$PNPM_STORE_DIR"
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile

# copy remaining files
COPY . .

# Copy commercial fonts
RUN scripts/build-deps.sh

# build app
RUN pnpm run build
RUN pnpm prune --prod

#######################################
# Serve stage
#######################################
FROM node:24.24.0-slim

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
# server.js imports these modules at runtime; copy every local module it imports
COPY --from=builder /app/scripts/server.js ./scripts/server.js
COPY --from=builder /app/scripts/diagnostic-report.js ./scripts/diagnostic-report.js
COPY --from=builder /app/scripts/static-cache-control.js ./scripts/static-cache-control.js
COPY --from=builder /app/scripts/cache-scheduler.js ./scripts/cache-scheduler.js
COPY --from=builder /app/scripts/check-connectivity.mjs ./scripts/check-connectivity.mjs

# Named Compose volumes are mounted here at runtime. Keep it distinct from the
# read-only /app/data dataset mount.
RUN mkdir -p /app/cache/strategies

EXPOSE 3000

# libuv threadpool size (default 4). dns.lookup, fs and the native image/DuckDB jobs all
# share this pool; the code caps native jobs at 2 image + 4 DuckDB (see docs/server-threadpool.md),
# so 32 leaves ample headroom for DNS and file reads even under a burst of slow native work.
# http://docs.libuv.org/en/v1.x/threadpool.html
ENV UV_THREADPOOL_SIZE=32

# All server code assumes UTC: `new Date()` parsing, DuckDB's `current_date` and log
# timestamps. Set it explicitly instead of relying on the base image's default.
ENV TZ=UTC

# Keep environment variables, which hold every secret, out of Node diagnostic reports,
# including the worker threads' sections. scripts/diagnostic-report.js enables reports only
# when this flag is set. NODE_OPTIONS applies to every node process in the container, and a
# Compose `command` override cannot drop it. Do not override NODE_OPTIONS in Compose.
ENV NODE_OPTIONS=--report-exclude-env

CMD ["node", "scripts/server.js"]
