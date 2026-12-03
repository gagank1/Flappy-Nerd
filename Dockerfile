FROM --platform=$BUILDPLATFORM node:22 AS build
WORKDIR /workspace

COPY ./web-pixi/package.json ./web-pixi/package-lock.json ./
RUN npm ci
COPY ./web-pixi .
ARG VITE_CONVEX_URL
RUN npm run build

FROM nginx:stable-alpine
ENV PORT=8080
EXPOSE 8080

COPY web-pixi/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /workspace/dist/ /usr/share/nginx/html/
