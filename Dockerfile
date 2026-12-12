FROM node:22-bookworm-slim

WORKDIR /app

COPY backend/package.json backend/package-lock.json backend/
RUN npm ci --prefix backend

COPY backend backend
RUN npm run build --prefix backend && npm prune --omit=dev --prefix backend

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "backend/dist/server.js"]
