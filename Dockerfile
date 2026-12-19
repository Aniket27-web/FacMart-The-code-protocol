FROM node:24-alpine AS base
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY scripts/ scripts/
COPY packages/shared/ packages/shared/
COPY apps/api/ apps/api/
COPY apps/web/ apps/web/

RUN npm install --install-links --ignore-scripts --workspace=@facmart/shared --workspace=@facmart/api --workspace=@facmart/web \
 && node scripts/link-shared.mjs \
 && npm run build:web

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "npm run migrate && npm run start --workspace=@facmart/api"]
