# Local stdio MCP server. Glama and other hosts start this image and speak MCP on stdin/stdout.
FROM node:lts-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY bin ./bin
COPY lib ./lib
COPY data ./data
COPY data-brokers/data ./data-brokers/data

USER node
ENTRYPOINT ["node", "bin/checkout-outcome-index-mcp.js"]
