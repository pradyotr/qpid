# The website: the Expo app exported for browsers, behind Caddy. Build it from the app/ folder.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --legacy-peer-deps --no-audit --no-fund --fetch-retries=6 --fetch-timeout=120000
COPY . .
# The website talks to its own address, so it needs no EXPO_PUBLIC_API_URL.
ENV CI=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_VARIANT=lab QPID_WEB=1
RUN npx expo export --platform web --output-dir dist

FROM caddy:2-alpine
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
