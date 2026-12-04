FROM node:24-alpine

WORKDIR /app

COPY . .

# De server draait als de gebruiker "node" (geen root) en moet
# kunnen schrijven in data/ en assets/uploads/.
RUN mkdir -p /app/assets/uploads && chown -R node:node /app

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1

CMD ["node", "server.js"]
