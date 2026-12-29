FROM node:22-alpine
WORKDIR /srv
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY api/ api/
COPY scripts/local.mjs scripts/setup-secret.mjs scripts/
COPY server/ server/
COPY shared/ shared/
COPY db/ db/
COPY web/ web/
COPY docs/ docs/
USER node
CMD ["node","scripts/local.mjs"]
