# ChainCut API + editing worker + the built client web pages, in one image.
# Build from the repo root (deploy/ship.sh does this):  docker build -f server/Dockerfile -t chaincut-server .
FROM node:26-trixie-slim

# FFmpeg (with libass for captions), fonts for burned-in captions, fontconfig for fc-list, CA certs for HTTPS calls.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-inter fonts-dejavu-core fontconfig ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g pnpm@12.15.0 \
 && npm cache clean --force

WORKDIR /app/server
COPY server/package.json server/pnpm-lock.yaml server/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile && pnpm store prune

COPY shared /app/shared
COPY server/src ./src
COPY server/tsconfig.json ./
COPY web/dist /app/web/dist

ENV NODE_ENV=production PORT=4000 DATA_DIR=/data
VOLUME /data
EXPOSE 4000
# Run as the unprivileged "node" user that ships with the image.
RUN mkdir -p /data && chown -R node:node /data /app
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/config').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "src/index.ts"]
