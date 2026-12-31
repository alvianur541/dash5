FROM node:24.22.1-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:24.22.1-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY server.js .
COPY server ./server
COPY --from=postgrest/postgrest:v16.8@sha256:ffef8afee67c1496cf617f21720073295ea5cf8809e8b9b9c1adbb58853f68fe /bin/postgrest /usr/local/bin/postgrest
ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "server.js"]
