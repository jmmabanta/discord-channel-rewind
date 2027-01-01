# Multi-stage slim image shared by Cloud Run Service (bot/dist/http.js)
# and Cloud Run Job (bot/dist/job.js), kept well under Artifact Registry's 0.5 GB Always Free limit.
FROM node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS builder

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY core/package.json core/tsconfig.json ./core/
COPY collector/package.json collector/tsconfig.json ./collector/
COPY bot/package.json bot/tsconfig.json ./bot/

RUN pnpm install --frozen-lockfile --filter @rewind/core --filter @rewind/collector --filter @rewind/bot

COPY core/src ./core/src
COPY collector/src ./collector/src
COPY bot/src ./bot/src

RUN pnpm --filter @rewind/core build \
  && pnpm --filter @rewind/collector build \
  && pnpm --filter @rewind/bot build \
  && pnpm prune --prod

FROM node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS runtime

ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/core/package.json ./core/
COPY --from=builder /app/core/dist ./core/dist
COPY --from=builder /app/collector/package.json ./collector/
COPY --from=builder /app/collector/dist ./collector/dist
COPY --from=builder /app/collector/node_modules ./collector/node_modules
COPY --from=builder /app/bot/package.json ./bot/
COPY --from=builder /app/bot/dist ./bot/dist
COPY --from=builder /app/bot/node_modules ./bot/node_modules

USER node
EXPOSE 8080

CMD ["node", "bot/dist/http.js"]
