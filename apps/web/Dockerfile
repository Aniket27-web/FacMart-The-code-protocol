# Build from repo root:
# docker build -f apps/web/Dockerfile --build-arg VITE_API_BASE_URL=https://api.your-domain.com -t facmart-web .
FROM node:24-alpine AS builder
WORKDIR /app

ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY scripts/link-shared.mjs scripts/link-shared.mjs
COPY packages/shared/ packages/shared/
COPY apps/web/ apps/web/

RUN npm install --install-links --ignore-scripts --workspace=@facmart/shared --workspace=@facmart/web \
 && node scripts/link-shared.mjs \
 && npm run build --workspace=@facmart/web

FROM nginx:1.27-alpine AS runtime
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.standalone.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
