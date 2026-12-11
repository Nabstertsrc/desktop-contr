# Build the signaling server into a self-contained bundle and run it.
FROM node:20-alpine AS build
WORKDIR /app
COPY packages/shared ./packages/shared
COPY server ./server
RUN cd server && npm install --no-save esbuild ws
RUN cd server && npx esbuild src/ws.ts --bundle --platform=node --format=cjs --outfile=dist/ws.cjs --external:bufferutil --external:utf-8-validate

FROM node:20-alpine
WORKDIR /app
COPY --from=build /app/server/dist ./dist
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/ws.cjs"]
