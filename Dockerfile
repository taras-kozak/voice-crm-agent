# syntax=docker/dockerfile:1
# The image the demo runs in. Chromium and its system libraries come from the Playwright
# image; Node, npm and pnpm come from the official Node image, so the versions are the ones
# this repository pins (.nvmrc, package.json).
#
# Keep PLAYWRIGHT_VERSION equal to the `playwright` version in package.json: the browser in
# the image must be the one that library version expects.
ARG NODE_VERSION=26.15.1
ARG PLAYWRIGHT_VERSION=1.66.1
ARG PNPM_VERSION=12.29.0

FROM node:${NODE_VERSION}-bookworm-slim AS node
ARG PNPM_VERSION
# pnpm runs without its install scripts, and npm would not run them anyway.
RUN npm install --global --ignore-scripts "pnpm@${PNPM_VERSION}"

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble AS base
COPY --from=node /usr/local/bin /usr/local/bin
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
WORKDIR /app
# The server never runs as root: Chromium's sandbox is on, and the pages it renders hold text
# written by strangers. `pwuser` is the Playwright image's unprivileged user.
RUN chown pwuser:pwuser /app
USER pwuser
COPY --chown=pwuser:pwuser package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./

# The page's bundle needs esbuild, a development dependency: built here, copied below.
FROM base AS client
RUN pnpm install --frozen-lockfile
COPY --chown=pwuser:pwuser public public
COPY --chown=pwuser:pwuser src src
RUN pnpm build:client

FROM base
RUN pnpm install --frozen-lockfile --prod
COPY --chown=pwuser:pwuser public public
COPY --chown=pwuser:pwuser src src
# Every deploy runs scripts/check-image.ts in this image first. scripts/check-live.ts tries it against
# the CRM, by hand: see docs/deploy.md.
COPY --chown=pwuser:pwuser scripts scripts
COPY --from=client --chown=pwuser:pwuser /app/public/build public/build

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node runs the TypeScript sources directly; there is no server build step.
CMD ["node", "src/server/main.ts"]
