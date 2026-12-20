FROM node:20-alpine
WORKDIR /app
COPY server.js index.html icon-256.png icon-512.png thumbnail.png ./
EXPOSE 8787
CMD ["node", "server.js"]
