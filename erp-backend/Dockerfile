FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /data/secure-files && chown -R node:node /data /app
USER node
EXPOSE 3000
# Migrations (no ts-node):  node_modules/.bin/typeorm migration:run -d dist/config/typeorm.config.js
# CLI (superadmin):         node dist/cli.js create-superadmin ...
CMD ["node", "dist/main"]
