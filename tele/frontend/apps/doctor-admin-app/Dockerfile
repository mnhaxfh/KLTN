# ── Stage 1: Build ────────────────────────────────────────────────
FROM node:22-alpine AS builder

# Cài pnpm
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate

WORKDIR /app

# Copy workspace config trước để tận dụng layer cache
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./

# Copy package.json của tất cả packages/apps
COPY packages/api-client/package.json    ./packages/api-client/
COPY packages/ui/package.json            ./packages/ui/
COPY packages/types/package.json         ./packages/types/
COPY apps/doctor-admin-app/package.json  ./apps/doctor-admin-app/

# Cài dependencies (toàn bộ workspace)
RUN pnpm install --frozen-lockfile
COPY --from=ui-foundation / /shared/ui/
COPY --from=dentai-ui /ui-tokens.json /web/frontend/src/styles/ui-tokens.json

# Copy source code
COPY packages/ ./packages/
COPY apps/doctor-admin-app/ ./apps/doctor-admin-app/

# Nhận VITE_ args lúc build (build-time env)
ARG VITE_API_BASE_URL
ARG VITE_WS_BASE_URL
ARG VITE_LIVEKIT_URL
ARG VITE_DENTAI_WEB_URL
ARG VITE_UNIFIED_SESSIONS_ENABLED=false

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_WS_BASE_URL=$VITE_WS_BASE_URL
ENV VITE_LIVEKIT_URL=$VITE_LIVEKIT_URL
ENV VITE_DENTAI_WEB_URL=$VITE_DENTAI_WEB_URL
ENV VITE_UNIFIED_SESSIONS_ENABLED=$VITE_UNIFIED_SESSIONS_ENABLED

# Build
RUN pnpm --filter doctor-admin-app build

# ── Stage 2: Serve ────────────────────────────────────────────────
FROM nginx:alpine AS runner

# Copy build output
COPY --from=builder /app/apps/doctor-admin-app/dist /usr/share/nginx/html

# Cấu hình nginx cho React SPA (redirect 404 → index.html)
COPY apps/doctor-admin-app/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
