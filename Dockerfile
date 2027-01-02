# ─────────────────────────────────────────────────────────────────────────────
# ShinobiX / Shinobi Journey — active Railway container image.
# The image remains portable to other Docker hosts for recovery or migration,
# but Railway is the active deployment direction.
#
# Runs the active Express server (server.ts → dist/server.js),
# serving both the API and the React SPA on a single port.
#
# NOTE: the cPanel entry point (app.js) is intentionally NOT used here. Its
# DNS/IPv4 bypass config exists only for CloudLinux/CageFS (which can't resolve
# DNS or route IPv6); on a normal host it's unnecessary and would be fragile. We run
# `node dist/server.js` directly instead. cPanel/Passenger compatibility uses
# its separate `app.js` entry point only for rollback or data recovery; it is
# not current production.
#
# TWO-STAGE build: the `builder` stage installs ALL deps (incl. the build-only
# vite/three/typescript ≈ 0.5 GB) and builds server + client; the `runtime`
# stage ships ONLY production deps + the built output. This keeps the FINAL image
# small so Railway's image-EXPORT phase doesn't blow past its heartbeat/idle
# timeout (the old single-stage image's export ran ~18 min and intermittently
# failed). The runtime also carries the small game-side sprite dispatcher.
# ─────────────────────────────────────────────────────────────────────────────
# Node 24 (Krypton) is the Active LTS line, supported to 2028-04-30. Node 22
# went to maintenance-only in 2025-10 and reaches end of life 2027-04-30.
# A floor of 22 is a hard requirement, not a preference: @supabase/supabase-js's
# createClient() builds a Realtime client that needs a native global WebSocket,
# which only exists in Node 22+. On Node 20 createClient() throws ("Node.js 20
# detected without native WebSocket support"), breaking every Supabase read.
# THIS TAG MUST MATCH .nvmrc — scripts/check-deployment-config.test.mjs fails
# the build if they drift, because .nvmrc is what CI and local dev install.

# ── Stage 1: builder — install everything + build the server bundle + React client ──
FROM node:24.21.0-bookworm-slim AS builder

WORKDIR /app

# Install API/server dependencies first for better layer caching.
# The committed root package-lock.json makes this build reproducible; use
# `npm ci` rather than `npm install`.
#
# IMPORTANT: Railway (and most PaaS) set NODE_ENV=production during the build,
# which makes npm OMIT devDependencies. But the build toolchain — typescript/tsc,
# vite, sharp — lives in devDependencies, so we must force them in with
# `--include=dev` or the build dies at `tsc: not found`.
COPY package.json package-lock.json ./
RUN npm ci --include=dev --prefer-offline --no-audit --no-fund

# Install client dependencies (vite, typescript, sharp are devDependencies too —
# same --include=dev requirement as above).
COPY shinobij.client/package.json shinobij.client/package-lock.json ./shinobij.client/
RUN cd shinobij.client && npm ci --include=dev --prefer-offline --no-audit --no-fund

# Copy the rest of the source. node_modules and the committed dist/ are excluded
# via .dockerignore, so the installs above are preserved and the build is fresh.
COPY . .

# Public client vars baked into the bundle by Vite AT BUILD TIME. Railway passes
# matching service variables as build args (you must declare ARG to receive them).
# Without these, Supabase Realtime (PvP/clan-war push) silently falls back to
# polling. Defaults are empty so a local `docker build` with no args still works.
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
ARG VITE_SENTRY_DSN=""
ARG VITE_SENTRY_RELEASE=""
ARG VITE_BUILD_COMMIT=""
# Build all immersive streets by default. A comma-separated subset or 0
# can retain the original walking layout for a gradual rollout.
ARG VILLAGE_IMMERSION="1"
ARG VITE_PRODUCT_ANALYTICS_ENABLED=""
ARG VITE_PRODUCT_ANALYTICS_PROVIDER=""
ARG VITE_POSTHOG_KEY=""
ARG VITE_POSTHOG_HOST=""
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    VITE_BUILD_COMMIT=$VITE_BUILD_COMMIT \
    VITE_PRODUCT_ANALYTICS_ENABLED=$VITE_PRODUCT_ANALYTICS_ENABLED \
    VITE_PRODUCT_ANALYTICS_PROVIDER=$VITE_PRODUCT_ANALYTICS_PROVIDER \
    VITE_POSTHOG_KEY=$VITE_POSTHOG_KEY \
    VITE_POSTHOG_HOST=$VITE_POSTHOG_HOST

# Build the server bundle (tsc → dist/) and the React client (vite →
# shinobij.client/dist), then run the post-build sanity check (verify:dist).
# The extra heap headroom guards the client typecheck/bundle of the large
# App.tsx against OOM on smaller builders. Client dependencies were installed
# from the committed lockfile immediately above; tell the wrapper not to repeat
# that npm ci merely because Railway exposes CI=true.
RUN SHINOBIX_CLIENT_DEPS_PREINSTALLED=1 \
    NODE_OPTIONS=--max-old-space-size=4096 \
    npm run build

# The client dist is dominated by already-compressed WebP, GLB, and audio
# assets. Keeping all ~363 MB in one Docker layer makes Railway's image-export
# upload a single long-lived blob and has repeatedly timed out after otherwise
# green builds. Partition the immutable output into balanced trees so the image
# can export several sub-85 MB layers independently. The final
# filesystem is byte-for-byte the same shinobij.client/dist tree.
RUN set -eux; \
    mkdir -p \
      /runtime-client/01/shinobij.client/dist \
      /runtime-client/02/shinobij.client/dist \
      /runtime-client/03/shinobij.client/dist \
      /runtime-client/04/shinobij.client/dist \
      /runtime-client/05/shinobij.client/dist \
      /runtime-client/06/shinobij.client/dist; \
    mv shinobij.client/dist/pet-models /runtime-client/01/shinobij.client/dist/; \
    mv shinobij.client/dist/chronicle /runtime-client/02/shinobij.client/dist/; \
    mv shinobij.client/dist/pet-poses shinobij.client/dist/sector-map /runtime-client/03/shinobij.client/dist/; \
    mv shinobij.client/dist/assets shinobij.client/dist/music /runtime-client/04/shinobij.client/dist/; \
    mv shinobij.client/dist/scenes shinobij.client/dist/portraits shinobij.client/dist/sfx /runtime-client/05/shinobij.client/dist/; \
    find shinobij.client/dist -mindepth 1 -maxdepth 1 \
      -exec mv {} /runtime-client/06/shinobij.client/dist/ \;

# ── Stage 2: runtime — production deps + built output only (small final image) ──
FROM node:24.21.0-bookworm-slim AS runtime

WORKDIR /app
# Railway exposes RAILWAY_GIT_COMMIT_SHA automatically at runtime. Generic
# Docker releases can pass --build-arg BUILD_COMMIT=<full sha>; server health
# accepts either source and reports the full immutable revision.
ARG BUILD_COMMIT=""
ENV NODE_ENV=production \
    BUILD_COMMIT=$BUILD_COMMIT \
    AVATAR_MODEL_MODAL_PYTHON=/opt/avatar-dispatch/bin/python

# Production dependencies only (NODE_ENV=production + --omit=dev drops the build
# toolchain — vite/three/typescript/tsx). The server (dist/server.js +
# dist/api/**) needs only these runtime packages: express, @supabase/supabase-js,
# pg, compression, dotenv, @sentry/node, socket.io, undici and sharp — declared under
# "dependencies" (not "devDependencies").
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --prefer-offline --no-audit --no-fund

# Only the control client runs here. Rendering and portrait analysis run on Modal.
COPY workers/avatar-model/requirements-dispatch.txt /tmp/avatar-dispatch.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && python3 -m venv /opt/avatar-dispatch \
    && /opt/avatar-dispatch/bin/pip install --no-cache-dir --no-compile -r /tmp/avatar-dispatch.txt \
    && /opt/avatar-dispatch/bin/pip check \
    && rm -rf /var/lib/apt/lists/* /tmp/avatar-dispatch.txt
COPY workers/avatar-model/dispatch_read.py workers/avatar-model/dispatch_stage.py workers/avatar-model/dispatch_result.py workers/avatar-model/browser_motion.py workers/avatar-model/publish_sprite.py workers/avatar-model/recognition_worker.py workers/avatar-model/cleanup_sprite.py ./workers/avatar-model/

# The built server + API (dist/) and the React SPA static bundle, which
# express.static serves from join(__dirname,'..','shinobij.client','dist').
COPY --from=builder /app/dist ./dist

# Each copy is an independently exportable layer. Together they restore
# the exact client dist tree partitioned at the end of the builder stage.
COPY --from=builder /runtime-client/01/ ./
COPY --from=builder /runtime-client/02/ ./
COPY --from=builder /runtime-client/03/ ./
COPY --from=builder /runtime-client/04/ ./
COPY --from=builder /runtime-client/05/ ./
COPY --from=builder /runtime-client/06/ ./

# The platform injects PORT; the server reads process.env.PORT (server.ts:456)
# and falls back to 3000 for local `docker run`.
EXPOSE 3000

# Drop root for the running process. The official image ships an unprivileged
# `node` user (uid 1000). Everything under /app stays root-owned and read-only
# to it, which is the point: the server only READS dist/, the client bundle and
# node_modules (no runtime writes to the app dir — the disk KV overlay is
# retired), and it binds the platform's PORT (>1024), so it needs no privilege.
# A compromise of the process can no longer rewrite the code it is serving.
USER node

# Exercise both native image decoding and the dispatcher's imports as the service user.
RUN node -e "require('sharp')({create:{width:1,height:1,channels:4,background:'#000'}}).png().toBuffer().then(p=>require('sharp')(p).raw().toBuffer())" \
    && cd workers/avatar-model && "$AVATAR_MODEL_MODAL_PYTHON" -B -c "import boto3, modal, dispatch_read, dispatch_stage, browser_motion, publish_sprite, recognition_worker, cleanup_sprite; from dispatch_result import terminal_result_errors; terminal_result_errors()"

# Run the compiled Express server directly (bypassing the cPanel-only app.js).
CMD ["node", "dist/server.js"]
