FROM node:26.13.1-alpine AS frontend-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig*.json ./
COPY src ./src
RUN npm run build

FROM python:3.12.6-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_DEBUG=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . ./
COPY --from=frontend-build /app/dist ./dist
RUN python manage.py collectstatic --noinput
ENV DJANGO_DEBUG=0
EXPOSE 10000
CMD ["sh", "-c", "python manage.py migrate && exec gunicorn traineros.wsgi:application --bind 0.0.0.0:${PORT:-10000} --workers 1 --timeout 120"]
