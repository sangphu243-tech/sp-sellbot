FROM node:24-alpine
RUN apk add --no-cache ffmpeg font-dejavu
WORKDIR /app
COPY automation.mjs admin.html server.mjs index.html icon.svg app.webmanifest ./
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DB=/data/shop.db
EXPOSE 8080
CMD ["node","server.mjs"]
