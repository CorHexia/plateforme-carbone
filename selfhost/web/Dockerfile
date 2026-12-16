# The web container: builds the platform and the operator console, then serves
# them with Caddy (selfhost/web/Caddyfile). The build runs here, so the server
# needs neither Node nor pnpm.
#
# Build from the repository's root, with the address and the publishable key of
# the Supabase project (selfhost/docker-compose.carbone.yml does it):
#   docker build -f selfhost/web/Dockerfile \
#       --build-arg VITE_SUPABASE_URL=https://api.example.com \
#       --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_… \
#       --build-arg VITE_PLATFORM_URL=https://carbone.example.com/ \
#       --build-arg VITE_CONSOLE_URL=https://console.example.com/ .
# Without VITE_SUPABASE_URL the build fails (vite.config.ts).

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.14.4 --activate

# The packages first: this layer is reused while the lock file does not change.
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# Neither is a secret: both are written into the pages every browser downloads.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_PLATFORM_URL=
ARG VITE_CONSOLE_URL=
RUN pnpm build && pnpm console:build

FROM caddy:2-alpine
COPY selfhost/web/Caddyfile /etc/caddy/Caddyfile
# Where the API's address block goes when Supabase runs on the same server (see the Caddyfile).
RUN mkdir -p /etc/caddy/api
COPY --from=build /app/dist /srv/platform
COPY --from=build /app/console/dist /srv/console
COPY supabase/templates/*.html /srv/email-templates/
