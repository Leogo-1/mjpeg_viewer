FROM node:18-alpine

RUN apk add --no-cache curl

WORKDIR /app

# Копируем backend зависимости
COPY backend/package*.json ./
RUN npm install

# Копируем весь backend
COPY backend/ ./

# Копируем frontend в папку public (чтобы бэкенд мог раздавать)
COPY frontend/ ./public/

# Создаем директории
RUN mkdir -p /app/data/recordings /app/logs

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3001/api/health || exit 1

CMD ["npm", "start"]