FROM node:22-alpine
WORKDIR /srv
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY scripts/local.mjs scripts/setup-secret.mjs scripts/migrate.mjs scripts/backup.mjs scripts/
COPY server/ server/
COPY shared/ shared/
COPY db/ db/
COPY web/ web/
COPY docs/ docs/
ARG NIGHTSHIFT_REVISION
ENV NIGHTSHIFT_REVISION=$NIGHTSHIFT_REVISION
USER node
CMD ["node","scripts/local.mjs"]
