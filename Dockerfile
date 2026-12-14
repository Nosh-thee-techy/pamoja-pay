FROM node:22-bookworm-slim

WORKDIR /app

COPY backend/package.json backend/package-lock.json backend/
COPY web/package.json web/package-lock.json web/
RUN npm ci --prefix backend && npm ci --prefix web

COPY backend backend
COPY web web
RUN npm run build --prefix backend && npm prune --omit=dev --prefix backend \
  && npm run build --prefix web && rm -rf web/node_modules

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "backend/dist/server.js"]
