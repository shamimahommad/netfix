# =====================================================================
# Multi-Stage Dockerfile for Coolify 1-Click Deployment
# Builds Frontend Assets & Runs Core PHP API on a Single Port (80)
# =====================================================================

# Stage 1: Build Frontend
FROM node:24-alpine AS frontend-builder
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

# Stage 1b: Install production Node dependencies for lightweight internal WhatsApp daemon
FROM node:24-alpine AS wa-builder
WORKDIR /app/wa
COPY backend/whatsapp-daemon/package*.json ./
RUN npm ci --omit=dev

# Stage 2: Production Latest Patched PHP 8.5 + Nginx Web Server
FROM php:8.5-fpm-alpine

# Install Nginx, supervisor, curl, nodejs, tzdata, and compile required PHP extensions
RUN apk add --no-cache \
        nginx \
        supervisor \
        curl \
        nodejs \
        tzdata \
        bash \
        linux-headers \
    && apk add --no-cache --virtual .build-deps \
        $PHPIZE_DEPS \
    && docker-php-ext-install -j$(nproc) pdo_mysql bcmath sockets \
    && apk del .build-deps

# Set container timezone to Asia/Dhaka (UTC+06:00)
ENV TZ=Asia/Dhaka
RUN ln -snf /usr/share/zoneinfo/Asia/Dhaka /etc/localtime && echo "Asia/Dhaka" > /etc/timezone

# PHP runtime security hardening
RUN { \
        echo "date.timezone = Asia/Dhaka"; \
        echo "expose_php = Off"; \
        echo "display_errors = Off"; \
        echo "display_startup_errors = Off"; \
        echo "log_errors = On"; \
        echo "upload_max_filesize = 5M"; \
        echo "post_max_size = 8M"; \
        echo "memory_limit = 256M"; \
        echo "session.cookie_httponly = 1"; \
        echo "session.cookie_samesite = Lax"; \
    } > /usr/local/etc/php/conf.d/security.ini

# PHP-FPM pool concurrency tuning for multi-tenant & 1,000+ concurrent portal viewers
RUN { \
        echo "[www]"; \
        echo "pm = dynamic"; \
        echo "pm.max_children = 40"; \
        echo "pm.start_servers = 8"; \
        echo "pm.min_spare_servers = 5"; \
        echo "pm.max_spare_servers = 16"; \
        echo "pm.max_requests = 500"; \
    } > /usr/local/etc/php-fpm.d/zz-mugdho-pool.conf

WORKDIR /var/www/html

# Copy compiled frontend from Stage 1
COPY --from=frontend-builder /app/dist /var/www/html/public

# Copy backend PHP code & built-in WhatsApp daemon dependencies
COPY backend/ /var/www/html/backend
COPY --from=wa-builder /app/wa/node_modules /var/www/html/backend/whatsapp-daemon/node_modules
RUN mkdir -p /var/www/html/backend/storage/wa-sessions /var/www/html/backend/storage/remote-router/tunnels /var/www/html/backend/storage/remote-router/relays /var/www/html/backend/storage/remote-router/stats

# Configure Nginx
COPY docker/nginx.conf /etc/nginx/http.d/default.conf

# Configure Supervisor to run Nginx, PHP-FPM, and Crond
COPY docker/supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# Setup cron jobs: PPPoE polling (5m), Hybrid Syslog Reconcile (30m), Auto-Cutoff (10m), Hotspot fast expiry (1m) & usage sync (5m), OLT sync check (5m honoring SaaS interval), Log cleanup (daily midnight)
RUN echo "*/5 * * * * php /var/www/html/backend/cron/sync_pppoe_sessions.php --mode=polling_5m >> /var/log/cron.log 2>&1" > /etc/crontabs/root \
    && echo "*/30 * * * * php /var/www/html/backend/cron/sync_pppoe_sessions.php --mode=reconcile >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "*/10 * * * * php /var/www/html/backend/cron/expire_worker.php >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "* * * * * php /var/www/html/backend/cron/hotspot_expire_worker.php >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "*/5 * * * * php /var/www/html/backend/cron/hotspot_expire_worker.php --sync-usage >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "*/5 * * * * php /var/www/html/backend/cron/sync_olt.php >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "0 0 * * * php /var/www/html/backend/cron/cleanup_logs.php >> /var/log/cron.log 2>&1" >> /etc/crontabs/root \
    && echo "*/2 * * * * php /var/www/html/backend/cron/whatsapp_worker.php >> /var/log/cron.log 2>&1" >> /etc/crontabs/root

# Set least-privilege permissions (app source read-only to www-data; write access only on runtime dirs)
RUN mkdir -p /var/www/html/backend/storage /var/www/html/backend/uploads /var/www/html/backend/cache \
    && chown -R root:www-data /var/www/html \
    && chmod -R 750 /var/www/html \
    && chmod -R 755 /var/www/html/public \
    && chown -R www-data:www-data /var/www/html/backend/storage /var/www/html/backend/uploads /var/www/html/backend/cache \
    && chmod -R 770 /var/www/html/backend/storage /var/www/html/backend/uploads /var/www/html/backend/cache

EXPOSE 80 514/udp 5514/udp

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -f http://127.0.0.1/health || exit 1

CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
