# One-off admin account tool for a deployed environment (staging, production).
#
# The web image is a standalone Next.js build and the migrate image holds only the db package, so
# neither can run `scripts/admin-user.ts`. This image holds exactly what the script imports
# (shared, db, core and its workspace dependency payments) and nothing else. It is NOT started on
# deploy: the compose service `admin` is behind the `tools` profile and runs only when called:
#
#   printf %s "$PASSWORD" | docker compose ... run --build --no-deps --rm -T admin create --email=... --role=owner
#
# `--no-deps` is required: the service must join the running database, never recreate or start one.
#
# The password is read from standard input, never from an argument (see docs/DEVELOPMENT.md).
ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-slim
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/payments/package.json packages/payments/
COPY packages/media/package.json packages/media/
COPY packages/core/package.json packages/core/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter @store/core... --filter @store/db...
ENV NODE_ENV=production
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/payments packages/payments
COPY packages/core packages/core
COPY scripts/admin-user.ts scripts/admin-user.ts
USER node
# `tsx` is a dependency of the db package, so the script runs from there (as `pnpm admin:create` does).
WORKDIR /repo/packages/db
ENTRYPOINT ["node", "--import", "tsx", "../../scripts/admin-user.ts"]
