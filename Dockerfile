FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4317 KAI_DATA_DIR=/data

# A new Docker volume inherits the mount point's owner and permissions.
RUN install -d -m 0700 -o node -g node /data
COPY LICENSE package.json server.mjs ./
COPY lib/ ./lib/
COPY public/ ./public/
COPY docs/iphone.md ./docs/

# Optional for manual builds without git archive metadata.
ARG KAI_COMMIT
ENV KAI_COMMIT=${KAI_COMMIT}

USER node
EXPOSE 4317
CMD ["node", "server.mjs"]
