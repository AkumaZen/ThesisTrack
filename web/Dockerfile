# Production image for the SvelteKit app (adapter-node). Built by GitHub Actions, never on the VPS.
# The same image runs the app (`node build`) and the migration step (`node scripts/migrate.mjs`).

FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    LLM_LOG_DIR=/tmp/llm_calls
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/scripts/migrate.mjs /app/scripts/db-roles.mjs /app/scripts/create-admin.mjs ./scripts/
# Commit id shown by /api/health; the deploy compares it with the commit it deployed.
ARG APP_COMMIT=dev
ENV APP_COMMIT=$APP_COMMIT
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "build"]
