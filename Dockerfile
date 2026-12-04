# Browser UI companion only. Native VPN requires Android; the production API is separate.
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY preview-server.js ./
COPY monarch-app/index.html monarch-app/style.css monarch-app/app.js monarch-app/config.js monarch-app/servers.js monarch-app/catalog.js monarch-app/tunnel.js ./monarch-app/
COPY monarch-app/flags/ ./monarch-app/flags/
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["node", "preview-server.js"]
