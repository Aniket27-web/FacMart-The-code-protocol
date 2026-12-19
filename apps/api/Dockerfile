# Build from repo root: docker build -f apps/api/Dockerfile -t facmart-api .
FROM node:24-alpine AS base
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY scripts/link-shared.mjs scripts/link-shared.mjs
COPY packages/shared/ packages/shared/
COPY apps/api/ apps/api/

RUN npm install --install-links --ignore-scripts --workspace=@facmart/shared --workspace=@facmart/api \
 && node scripts/link-shared.mjs

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "npm run migrate && npm run start --workspace=@facmart/api"]
