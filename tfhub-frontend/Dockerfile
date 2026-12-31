FROM node:26-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Shown in the footer; deploy.sh passes the version counted from the Git tags.
ARG APP_VERSION=dev
RUN npm run build -- --configuration production --define "APP_VERSION='${APP_VERSION}'"

FROM nginx:stable-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker/40-real-visitor-address.sh /docker-entrypoint.d/
COPY --from=build /app/dist/tfhub-frontend/browser/ /usr/share/nginx/html/
RUN nginx -t

EXPOSE 80
