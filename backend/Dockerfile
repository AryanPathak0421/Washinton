FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src src
COPY test test
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
# pg_dump must not be older than the database in hosting/compose.yml.
RUN apk add --no-cache postgresql17-client && mkdir -p /data/uploads /data/backups && chown -R node:node /data
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 UPLOAD_DIR=/data/uploads BACKUP_DIR=/data/backups
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist/src dist/src
COPY migrations migrations
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --start-period=30s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "dist/src/main.js"]
