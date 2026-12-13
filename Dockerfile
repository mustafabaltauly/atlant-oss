FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 ATLANT_DATA_DIR=/data
WORKDIR /app
COPY package.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node public/board ./public/board
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
CMD ["node","server/index.mjs"]
