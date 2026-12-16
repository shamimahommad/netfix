'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pino = require('pino');
const QRCode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} = require('@whiskeysockets/baileys');

function loadJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
    return process.env.JWT_SECRET.trim();
  }
  const envPath = path.resolve(__dirname, '../../.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*JWT_SECRET\s*=\s*(.+?)\s*$/);
      if (m && m[1]) {
        const val = m[1].replace(/^['"]|['"]$/g, '').trim();
        if (val) return val;
      }
    }
  }
  return '';
}

const HOST = '127.0.0.1';
const PORT = parseInt(process.env.WA_DAEMON_PORT || '3100', 10);
const SESSIONS_DIR = process.env.WA_SESSIONS_DIR || path.resolve(__dirname, '../storage/wa-sessions');
const JWT_SECRET = loadJwtSecret();
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is required.');
  process.exit(1);
}
const INTERNAL_SECRET = crypto
  .createHash('sha256')
  .update(JWT_SECRET + '|mugdho-wa-daemon-v1')
  .digest('hex');

if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

const silentLogger = pino({ level: 'silent' });
const sessions = new Map();
let cachedBaileysVersion = null;

async function getBaileysVersion() {
  if (cachedBaileysVersion) return cachedBaileysVersion;
  try {
    const res = await fetchLatestBaileysVersion();
    if (res && Array.isArray(res.version)) {
      cachedBaileysVersion = res.version;
      return cachedBaileysVersion;
    }
  } catch (_) {}
  return [2, 3000, 1020608496];
}

function isValidSessionName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(name);
}

function getSessionDir(name) {
  return path.join(SESSIONS_DIR, name);
}

function verifySecret(req) {
  const provided = String(req.headers['x-api-key'] || req.headers['x-internal-secret'] || '');
  if (!provided || provided.length !== INTERNAL_SECRET.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(INTERNAL_SECRET));
  } catch (_) {
    return false;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

async function startSession(name) {
  if (!isValidSessionName(name)) {
    throw new Error('Invalid session identifier');
  }

  const existing = sessions.get(name);
  if (existing && (existing.status === 'WORKING' || existing.status === 'STARTING' || existing.status === 'SCAN_QR_CODE')) {
    return existing;
  }

  const authDir = getSessionDir(name);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  const entry = {
    name,
    sock: null,
    status: 'STARTING',
    qrDataUri: null,
    meId: null,
    reconnectTimer: null,
    stoppedManually: false,
    qrAttempts: 0,
  };
  sessions.set(name, entry);

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const version = await getBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: silentLogger,
    browser: Browsers.ubuntu('Mugdho Hub'),
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
    shouldSyncHistoryMessage: () => false,
    getMessage: async () => undefined,
    connectTimeoutMs: 30000,
    keepAliveIntervalMs: 30000,
  });

  entry.sock = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      entry.qrAttempts += 1;
      try {
        entry.qrDataUri = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        entry.status = 'SCAN_QR_CODE';
      } catch (_) {}
    }

    if (connection === 'open') {
      entry.status = 'WORKING';
      entry.qrDataUri = null;
      entry.qrAttempts = 0;
      entry.meId = sock.user?.id || null;
      return;
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut || code === 401;
      entry.qrDataUri = null;

      if (entry.stoppedManually || loggedOut) {
        entry.status = 'STOPPED';
        entry.meId = null;
        if (loggedOut) {
          try {
            fs.rmSync(authDir, { recursive: true, force: true });
          } catch (_) {}
        }
        return;
      }

      // Limit QR refresh retries for unlinked sessions so server does not spin infinitely
      if (!state.creds?.registered && entry.qrAttempts >= 6) {
        entry.status = 'STOPPED';
        return;
      }

      entry.status = 'STOPPED';
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = setTimeout(() => {
        if (!entry.stoppedManually) {
          startSession(name).catch(() => {});
        }
      }, 4000);
    }
  });

  return entry;
}

async function logoutSession(name) {
  if (!isValidSessionName(name)) return;
  const entry = sessions.get(name);
  if (entry) {
    entry.stoppedManually = true;
    clearTimeout(entry.reconnectTimer);
    try {
      if (entry.sock) {
        await entry.sock.logout().catch(() => {});
        entry.sock.end(undefined);
      }
    } catch (_) {}
    sessions.delete(name);
  }
  try {
    fs.rmSync(getSessionDir(name), { recursive: true, force: true });
  } catch (_) {}
}

function waitForQrOrReady(name, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const entry = sessions.get(name);
      if (!entry) return resolve(null);
      if (entry.status === 'WORKING' || entry.qrDataUri) {
        return resolve(entry);
      }
      if (Date.now() - start >= timeoutMs) {
        return resolve(entry);
      }
      setTimeout(check, 250);
    };
    check();
  });
}

const server = http.createServer(async (req, res) => {
  if (!verifySecret(req)) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  const parsed = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = parsed.pathname;
  const method = (req.method || 'GET').toUpperCase();

  try {
    // Health endpoint
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true, sessions: sessions.size });
    }

    // Create / start session: POST /api/sessions
    if (method === 'POST' && pathname === '/api/sessions') {
      const body = await readJsonBody(req);
      const name = String(body.name || '');
      if (!isValidSessionName(name)) {
        return sendJson(res, 422, { message: 'Invalid session name' });
      }
      await startSession(name);
      const entry = await waitForQrOrReady(name, 4500);
      return sendJson(res, 200, {
        name,
        status: entry?.status || 'STARTING',
        me: entry?.meId ? { id: entry.meId } : null,
      });
    }

    // Get session status: GET /api/sessions/:name
    const mStatus = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9_-]{3,64})$/);
    if (method === 'GET' && mStatus) {
      const name = mStatus[1];
      const entry = sessions.get(name);
      if (!entry) {
        return sendJson(res, 404, { message: 'Session not found' });
      }
      return sendJson(res, 200, {
        name,
        status: entry.status,
        me: entry.meId ? { id: entry.meId } : null,
      });
    }

    // Start session: POST /api/sessions/:name/start
    const mStart = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9_-]{3,64})\/start$/);
    if (method === 'POST' && mStart) {
      const name = mStart[1];
      await startSession(name);
      const entry = await waitForQrOrReady(name, 4500);
      return sendJson(res, 200, {
        name,
        status: entry?.status || 'STARTING',
        me: entry?.meId ? { id: entry.meId } : null,
      });
    }

    // Logout session: POST /api/sessions/:name/logout
    const mLogout = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9_-]{3,64})\/logout$/);
    if (method === 'POST' && mLogout) {
      await logoutSession(mLogout[1]);
      return sendJson(res, 200, { ok: true });
    }

    // Get QR code image data URI: GET /api/:name/auth/qr
    const mQr = pathname.match(/^\/api\/([a-zA-Z0-9_-]{3,64})\/auth\/qr$/);
    if (method === 'GET' && mQr) {
      const name = mQr[1];
      let entry = sessions.get(name);
      if (!entry || entry.status === 'STOPPED') {
        await startSession(name);
      }
      entry = await waitForQrOrReady(name, 5500);
      if (entry?.status === 'WORKING') {
        return sendJson(res, 200, { status: 'WORKING', data: null });
      }
      if (entry?.qrDataUri) {
        return sendJson(res, 200, { status: 'SCAN_QR_CODE', data: entry.qrDataUri });
      }
      return sendJson(res, 503, { message: 'QR still generating, please retry in a moment' });
    }

    // Fetch groups: GET /api/:name/groups
    const mGroups = pathname.match(/^\/api\/([a-zA-Z0-9_-]{3,64})\/groups$/);
    if (method === 'GET' && mGroups) {
      const entry = sessions.get(mGroups[1]);
      if (!entry || entry.status !== 'WORKING' || !entry.sock) {
        return sendJson(res, 409, { message: 'Session not connected' });
      }
      const groupsObj = await entry.sock.groupFetchAllParticipating();
      const list = Object.values(groupsObj || {}).map((g) => ({
        id: g.id,
        subject: g.subject || g.id,
      }));
      return sendJson(res, 200, list);
    }

    // Send text message: POST /api/sendText
    if (method === 'POST' && pathname === '/api/sendText') {
      const body = await readJsonBody(req);
      const sessionName = String(body.session || '');
      const chatIdRaw = String(body.chatId || '');
      const text = String(body.text || '');

      const entry = sessions.get(sessionName);
      if (!entry || entry.status !== 'WORKING' || !entry.sock) {
        return sendJson(res, 409, { message: 'Session not ready' });
      }

      let jid = chatIdRaw.trim();
      if (jid.endsWith('@c.us')) {
        jid = jid.replace(/@c\.us$/, '@s.whatsapp.net');
      } else if (!jid.includes('@')) {
        jid = jid.replace(/\D+/g, '') + '@s.whatsapp.net';
      }

      if (!jid.endsWith('@g.us')) {
        const check = await entry.sock.onWhatsApp(jid).catch(() => null);
        if (Array.isArray(check) && check.length > 0 && check[0]?.exists === false) {
          return sendJson(res, 400, { message: 'Recipient is not registered on WhatsApp' });
        }
        if (Array.isArray(check) && check[0]?.jid) {
          jid = check[0].jid;
        }
      }

      const sent = await entry.sock.sendMessage(jid, { text });
      return sendJson(res, 200, { ok: true, id: sent?.key?.id || null });
    }

    return sendJson(res, 404, { message: 'Not found' });
  } catch (err) {
    return sendJson(res, 500, { message: 'Internal daemon error' });
  }
});

// Restore previously paired sessions gently on startup
function bootstrapExistingSessions() {
  try {
    const dirs = fs.readdirSync(SESSIONS_DIR, { withFileTypes: true });
    for (const d of dirs) {
      if (d.isDirectory() && isValidSessionName(d.name)) {
        const credsPath = path.join(SESSIONS_DIR, d.name, 'creds.json');
        if (fs.existsSync(credsPath)) {
          startSession(d.name).catch(() => {});
        }
      }
    }
  } catch (_) {}
}

server.listen(PORT, HOST, () => {
  bootstrapExistingSessions();
});
