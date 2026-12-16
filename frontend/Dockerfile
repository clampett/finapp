FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY landing/package*.json ./landing/
COPY dashboard/package*.json ./dashboard/
RUN npm ci && npm ci --prefix landing && npm ci --prefix dashboard
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
# Retained built public assets and gateway dependencies without build tools or source credentials.
COPY --from=build --chown=node:node /app/build ./build
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node express.js package.json ./
COPY --chown=node:node server ./server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node", "express.js"]
