# Reference client: jellyfin-web built from the pinned commit, served under
# `/web` by the same nginx that proxies the Jellyfin API.
#
# The image is tagged with the commit and reused across runs (the harness only
# builds it when `docker image inspect` misses). First build needs network
# (git clone + npm ci + webpack); later runs are fully offline.
#
# Build context: qa/parity
#   docker build -f qa/parity/docker/reference.Dockerfile \
#     --build-arg REF_COMMIT=$(node -p "require('./version.json').reference.commit") \
#     -t sveltefin-parity-reference:$(node -p "require('./version.json').reference.commit.slice(0,7)") qa/parity
#
# REF_COMMIT has no default on purpose: the pinned commit lives in `version.json`
# only, so it cannot silently drift from the harness (qa/parity/lib/config.mjs).

ARG NODE_IMAGE=node:24-bookworm@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f
FROM ${NODE_IMAGE} AS build

ARG REF_REPOSITORY=https://github.com/jellyfin/jellyfin-web.git
ARG REF_COMMIT

RUN apt-get update \
	&& apt-get install -y --no-install-recommends git ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

RUN test -n "${REF_COMMIT}" \
	|| (echo "REF_COMMIT build-arg is required; read it from version.json" >&2 && exit 1)

WORKDIR /src
RUN git init -q \
	&& git remote add origin "${REF_REPOSITORY}" \
	&& git fetch -q --depth 1 origin "${REF_COMMIT}" \
	&& git checkout -q FETCH_HEAD

RUN npm ci --no-audit --no-fund --loglevel=error
RUN npm run build:production

FROM nginx:1.29-alpine@sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html/web

# Fail the image build (not the run) if the commit produced no shell.
RUN test -f /usr/share/nginx/html/web/index.html
