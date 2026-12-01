# Mugdho ISP SaaS - Complete Coolify Deployment Guide (A to Z)

এই গাইডে Coolify-তে **Mugdho Multi-Tenant ISP SaaS** প্ল্যাটফর্ম সম্পূর্ণভাবে ডেপ্লয় করার পুরো প্রক্রিয়া ধাপে ধাপে (A to Z) তুলে ধরা হয়েছে।

---

## 🏗️ আর্কিটেকচার ওভারভিউ (Architecture Overview)

Mugdho ISP SaaS একটি অপ্টিমাইজড **Multi-Service Docker Compose Architecture** ব্যবহার করে:
- **Frontend:** React + Vite (বিল্ড হয়ে Nginx `public` ডিরেক্টরিতে যায়)।
- **Backend:** Pure PHP 8.5-FPM (REST API Engine + PDO MySQL + Sockets + `supervisord`)।
- **Web Server:** Nginx (Single Port `80`-এ Frontend SPA ও Backend API রাউটিং হ্যান্ডেল করে)।
- **Real-Time Syslog Daemon:** Supervisor পরিচালিত `syslog_collector.php` (`UDP 514`) — `syslog_hybrid` টেন্যান্টদের কানেক্ট/ডিসকানেক্ট ইভেন্ট রিয়েল-টাইমে প্রসেস করে।
- **Background Cron (`crond`):** ৫-মিনিট PPPoE পোলিং (`polling_5m`), ৩০-মিনিট Delta Reconciliation (`reconcile`), ১০-মিনিট Auto-Cutoff (`expire_worker.php`), ২-ঘণ্টা OLT সিঙ্ক (`sync_olt.php`) ও দৈনিক লগ ক্লিনআপ (`cleanup_logs.php`)।
- **Database:** MariaDB 11.4 (প্রথমবার ফাঁকা ভলিউমে `backend/database/schema.sql` ইমপোর্ট করে সব টেবিল তৈরি করে)।
- **Cache & Log Storage:** Redis 8 (Live Buffer ও Session Cache) + VictoriaLogs (Long-Term Compressed Logs)।
- **SSL / Reverse Proxy:** Coolify-র বিল্ট-ইন Traefik স্বয়ংক্রিয়ভাবে ফ্রি Let's Encrypt SSL সার্টিফিকেট ইস্যু ও রিনিউ করে।

---

## 📋 পূর্বশর্ত (Prerequisites)

1. একটি লিনাক্স VPS (Ubuntu 22.04 LTS অথবা 24.04 LTS বা Debian 12) – ন্যূনতম 2GB RAM (4GB রেকমেন্ডেড) এবং 2 CPU Cores।
2. সার্ভারে **Coolify** ইনস্টল করা থাকতে হবে:
   ```bash
   curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
   ```
3. আপনার ডোমেইন প্রোভাইডারে (e.g. Cloudflare, Namecheap) DNS সেটআপ:
   - **A Record:** `mugdho.net` (এবং `www`) ➔ `Your_VPS_IP`
   - *(Cloudflare ব্যবহার করলে শুরুতে Proxy Status DNS-only অর্থাৎ Grey Cloud রাখুন, SSL ইস্যু হওয়ার পর প্রয়োজনে Proxied করতে পারেন)*।

---

## 🚀 ডেপ্লয়মেন্ট পদ্ধতি ১: Coolify Docker Compose (সবচেয়ে সহজ ও রেকমেন্ডেড)

এই পদ্ধতিতে Coolify একটি সিঙ্গেল স্ট্যাকের ভেতরে `app`, `db` (MariaDB), `redis`, এবং `victorialogs` সার্ভিসগুলো স্বয়ংক্রিয় নেটওয়ার্কিং ও ভলিউম পারসিস্টেন্সসহ চালু করে।

### ধাপ ১: Coolify-তে প্রজেক্ট তৈরি করুন
1. Coolify ড্যাশবোর্ডে লগইন করুন (`http://your-vps-ip:8000`)।
2. **Projects** ট্যাবে যান ➔ **+ Add Project**-এ ক্লিক করে নাম দিন (যেমন: `mugdho.net`)।
3. তৈরি করা Environment (Default `production`)-এ ক্লিক করুন।

### ধাপ ২: Resource যোগ করুন
1. **+ New Resource** বাটনে ক্লিক করুন।
2. অপশন থেকে সিলেক্ট করুন: **Docker Compose**।
3. Source হিসেবে সিলেক্ট করুন: **GitHub App / Public Repository**।
   - **Git Repository URL:** `https://github.com/shamimahommad/netfix.git`
   - **Branch:** `main`
   - **Docker Compose Location:** `/docker-compose.yml`

### ধাপ ৩: Environment Variables কনফিগার করুন
Coolify ড্যাশবোর্ডের **Environment Variables** ➔ **Developer View** ট্যাবে গিয়ে নিচের সব ভেরিয়েবল সেট করুন (রেফারেন্স টেমপ্লেট: `.env.example`):

```env
# App, Build & Timezone
APP_ENV=production
TZ=Asia/Dhaka
FRONTEND_URL=https://mugdho.net
CORS_ALLOWED_ORIGINS=https://mugdho.net,https://www.mugdho.net,https://mugdho.me,https://www.mugdho.me
VITE_API_BASE_URL=/api/v1

# Database Settings (MariaDB)
DB_HOST=db
DB_PORT=3306
DB_NAME=mugdho_db
DB_USER=mugdho_user
DB_PASS=REPLACE_WITH_32_CHAR_HEX_PASSWORD
MYSQL_ROOT_PASSWORD=REPLACE_WITH_32_CHAR_HEX_PASSWORD

# JWT Auth (min 32 characters)
JWT_SECRET=REPLACE_WITH_64_CHAR_HEX_SECRET
JWT_EXPIRATION=86400

# Redis
REDIS_ENABLED=true
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=REPLACE_WITH_48_CHAR_HEX_PASSWORD

# Cron & Webhook Security Keys
CRON_SECRET_KEY=REPLACE_WITH_48_CHAR_HEX_SECRET
WEBHOOK_SECRET=REPLACE_WITH_48_CHAR_HEX_SECRET
PAYBILL_WEBHOOK_SECRET=REPLACE_WITH_48_CHAR_HEX_SECRET

# VictoriaLogs, Syslog Push & MikroTik
VICTORIALOGS_URL=http://victorialogs:9428
SYSLOG_PORT=514
SYSLOG_PUBLIC_IP=
LOG_RETENTION_DAYS=7
MIKROTIK_TIMEOUT=3
```

> [!CAUTION]
> `REDIS_PASSWORD` বা `DB_PASS`-এ `$` চিহ্ন বা কোটেশন ব্যবহার করবেন না — Docker Compose এনভায়রনমেন্ট ইন্টারপোলেশনে `$` থাকলে পাসওয়ার্ড ভেঙে যেতে পারে। সব সিক্রেটের জন্য শুধু আলফানিউমেরিক/হেক্স (`a-f0-9`) কী ব্যবহার করুন।

### ধাপ ৪: Domains & FQDN কনফিগারেশন
1. রিসোর্সের **Configuration ➔ General** পেজে `app` সার্ভিসের **Domains** ফিল্ডে আপনার ডোমেইন দিন:
   ```text
   https://mugdho.net
   ```
   *(প্রয়োজনে কমা দিয়ে `https://www.mugdho.net` যুক্ত করতে পারেন)*।
2. Port `80` Traefik স্বয়ংক্রিয়ভাবে ডিটেক্ট করবে। Save করুন।

### ধাপ ৫: Deploy ক্লিক করুন!
1. উপরের ডানে **Deploy** বাটনে ক্লিক করুন।
2. Coolify কোড পুল করবে, `Dockerfile` দিয়ে মাল্টি-স্টেজ বিল্ড করবে (`npm run build` + PHP 8.5 + Nginx + Supervisor), এবং `db`, `redis`, `victorialogs`, ও `app` কন্টেইনার চালু করবে।
3. প্রথমবার চালু হওয়ার সময় MariaDB `./backend/database/schema.sql` রান করে সব টেবিল তৈরি করে দেবে।
4. সব কন্টেইনার **Running (Healthy)** দেখালে ডেপ্লয়মেন্ট সম্পন্ন!

---

## 🗄️ নতুন সার্ভারে ডেটাবেস ব্যাকআপ ইমপোর্ট / ইনিশিয়াল অ্যাক্সেস

`backend/database/schema.sql` হলো **Structure-Only** স্কিমা (এতে কোনো হার্ডকোডেড ডিফল্ট পাসওয়ার্ড বা ইউজার নেই)। তাই ব্র্যান্ড-নিউ সার্ভারে প্রথম ডেপ্লয়ের পর নিচের যেকোনো একটি কাজ করুন:

### অপশন ১: পুরনো ডেটাবেস ব্যাকআপ ইমপোর্ট (রেকমেন্ডেড)
আপনার আগের সার্ভার বা লোকাল MariaDB-র SQL ডাম্প থাকলে Coolify-র `db` কন্টেইনারে ইমপোর্ট করুন:
```bash
mariadb -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" < backup.sql
```
*(হোস্ট VPS থেকে চালাতে চাইলে `docker exec -i <db_container_name> mariadb -u mugdho_user -p mugdho_db < backup.sql`)*।

### অপশন ২: একদম নতুন সিস্টেমে প্রথম SaaS Admin তৈরি
ফাঁকা ডেটাবেজে শুরু করলে `db` কন্টেইনারের ভেতর থেকে একটি `saas_admin` ইউজার ইনসার্ট করুন (PHP `password_hash` দিয়ে পাসওয়ার্ড জেনারেট করে)। এরপর `https://mugdho.net/login` থেকে লগইন করে সঙ্গে সঙ্গে পাসওয়ার্ড পরিবর্তন করে নেবেন।

---

## 📡 MikroTik Syslog (`UDP 514`) ও PPTP VPN ফায়ারওয়াল সেটআপ

`docker-compose.yml`-এ `${SYSLOG_PORT:-514}:${SYSLOG_PORT:-514}/udp` ম্যাপ করা আছে এবং কন্টেইনারের ভেতরে `syslog_collector.php` রিয়েল-টাইম UDP লিসেনার হিসেবে চলে।

### ১. আপনি যদি MikroTik-গুলো PPTP VPN দিয়ে সার্ভারের সাথে কানেক্ট করেন (সবচেয়ে নিরাপদ)
- **Public Internet-এ `UDP 514` খোলা রাখার দরকার নেই!** VPS ফায়ারওয়ালে (`ufw` / `iptables`) বাইরের `0.0.0.0/0` থেকে `UDP 514` ব্লক রেখে শুধু PPTP VPN ইন্টারফেস (`ppp+`) বা VPN সাবনেট (`10.x.x.x/24`) থেকে `UDP 514` Allow করুন।
- Coolify Environment Variables-এ `SYSLOG_PUBLIC_IP=<আপনার_PPTP_Server_VPN_Gateway_IP>` সেট করুন — তাহলে অটো-জেনারেটেড MikroTik স্ক্রিপ্ট সরাসরি PPTP টানেলের ভেতর দিয়েই Syslog পাঠাবে।

### ২. আপনি যদি Public Internet দিয়ে Syslog নিতে চান (VPN ছাড়া)
- VPS ফায়ারওয়ালে `UDP 514` (বা কাস্টম `SYSLOG_PORT`) ওপেন করুন:
  ```bash
  sudo ufw allow 514/udp
  ```
- এবং `SYSLOG_PUBLIC_IP=<আপনার_VPS_Public_IP>` সেট করুন (খালি রাখলে সিস্টেম HTTP Host / WAN IP থেকে অটো-ডিটেক্ট করার চেষ্টা করবে)।

### ৩. টেন্যান্ট অনুযায়ী Sync Mode নির্বাচন
SaaS Admin প্যানেল থেকে **ISP Profile ➔ Sync & Syslog Policy** ট্যাবে গিয়ে প্রতিটি ISP-র জন্য আলাদাভাবে মোড নির্বাচন করা যাবে:
- **Syslog Hybrid Push + 30m Reconcile** *(Zero-CPU, ROS v6/v7)*: রিয়েল-টাইম অনলাইন/অফলাইন ও MAC আপডেট হবে UDP Syslog থেকে, আর প্রতি ৩০ মিনিটে হালকা Delta Reconciliation চলবে।
- **Standard 5-Minute Polling** *(API/REST)*: যেসব ISP রাউটার UDP Syslog পাঠাতে পারে না, তাদের জন্য প্রতি ৫ মিনিটে রাউটার পোল করবে।

---

## ⚙️ ব্যাকগ্রাউন্ড ক্রন জব ও Supervisor ভেরিফিকেশন

`app` কন্টেইনারে `supervisord` একসাথে `php-fpm`, `nginx`, `cron`, এবং `syslog_collector` চালায়। Coolify-র `app` কন্টেইনার টার্মিনালে গিয়ে যাচাই করতে পারবেন:

```bash
supervisorctl status
cat /etc/crontabs/root
```

ক্রন শিডিউল (`/etc/crontabs/root`):
```text
*/5 * * * * php /var/www/html/backend/cron/sync_pppoe_sessions.php --mode=polling_5m >> /var/log/cron.log 2>&1
*/30 * * * * php /var/www/html/backend/cron/sync_pppoe_sessions.php --mode=reconcile >> /var/log/cron.log 2>&1
*/10 * * * * php /var/www/html/backend/cron/expire_worker.php >> /var/log/cron.log 2>&1
0 */2 * * * php /var/www/html/backend/cron/sync_olt.php >> /var/log/cron.log 2>&1
0 0 * * * php /var/www/html/backend/cron/cleanup_logs.php >> /var/log/cron.log 2>&1
```

---

## 🔍 ট্রাবলশুটিং (Troubleshooting)

1. **ডেটাবেস কানেকশন এরর দেখালে:**
   - Docker Compose স্ট্যাকে `DB_HOST` অবশ্যই `db` হতে হবে (`127.0.0.1` নয়)।
   - Standalone/External DB হলে Coolify ডেটাবেসের Internal Hostname দিন।
2. **Redis বা Auth এরর দেখালে:**
   - নিশ্চিত করুন `REDIS_PASSWORD` ও `DB_PASS`-এ কোনো `$` ক্যারেক্টার নেই এবং প্রতিটি রিকোয়ার্ড কী সেট করা আছে।
3. **নতুন কোড পুশ করার পর অটো আপডেট:**
   - কোনো ডেটাবেস স্কিমা পরিবর্তন করলে লোকালি `php backend/database/export_schema.php` চালিয়ে `backend/database/schema_structure_only.sql` ও `backend/database/schema.sql` কমিটসহ পুশ করুন, তারপর Coolify-তে Deploy (বা Auto Deploy Webhook) চালান।
