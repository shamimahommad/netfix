'use strict';

/**
 * Mugdho Remote Customer Router Reverse-Tunnel Relay (Zero-Dependency Node.js)
 *
 * Bridges ISP Staff HTTP browser requests (/rh/<relayToken>/*) over a persistent
 * RFC-6455 WebSocket connection (/ws/rh-tunnel) maintained by the subscriber's
 * Android Customer App while connected to their Home Wi-Fi router.
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HOST = process.env.REMOTE_ROUTER_RELAY_HOST || '127.0.0.1';
const PORT = parseInt(process.env.REMOTE_ROUTER_RELAY_PORT || '4105', 10);
const STATE_DIR = process.env.REMOTE_ROUTER_STATE_DIR
  ? path.resolve(process.env.REMOTE_ROUTER_STATE_DIR)
  : path.resolve(__dirname, '..', 'storage', 'remote-router');

const TUNNELS_DIR = path.join(STATE_DIR, 'tunnels');
const RELAYS_DIR = path.join(STATE_DIR, 'relays');
const STATS_DIR = path.join(STATE_DIR, 'stats');

const REQUEST_TIMEOUT_MS = 25000;
const MAX_HTTP_BODY_BYTES = 10 * 1024 * 1024; // 10 MB per proxied asset/upload
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024; // 16 MB WebSocket frame limit

for (const dir of [STATE_DIR, TUNNELS_DIR, RELAYS_DIR, STATS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Compute internal shared secret (matches PHP RemoteRouterService)
function getInternalSecret() {
  if (process.env.REMOTE_ROUTER_INTERNAL_SECRET) {
    return process.env.REMOTE_ROUTER_INTERNAL_SECRET;
  }
  const base = process.env.JWT_SECRET || 'mugdho-isp-remote-router-relay-local-key';
  return crypto.createHash('sha256').update(`rr:${base}`).digest('hex');
}
const INTERNAL_SECRET = getInternalSecret();

// Active tunnels keyed by sessionUid
// { ws, sessionUid, routerIp, routerPort, routerScheme, expiresAtMs, bytesIn, bytesOut, requestsCount, connectedAtMs, lastSeenMs, pending: Map<reqId, { res, timer, relayToken, routerOrigin }> }
const activeTunnels = new Map();

function sanitizeToken(raw, pattern = /^[a-zA-Z0-9_-]{8,96}$/) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return pattern.test(trimmed) ? trimmed : null;
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, obj) {
  try {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Non-fatal stats write failure
  }
}

function persistStats(sessionUid, partial = {}) {
  const tunnel = activeTunnels.get(sessionUid);
  const statsPath = path.join(STATS_DIR, `${sessionUid}.json`);
  const existing = readJsonSafe(statsPath) || {};
  const payload = {
    session_uid: sessionUid,
    connected: Boolean(tunnel && !tunnel.closed),
    bytes_in: tunnel ? tunnel.bytesIn : (existing.bytes_in || 0),
    bytes_out: tunnel ? tunnel.bytesOut : (existing.bytes_out || 0),
    requests_count: tunnel ? tunnel.requestsCount : (existing.requests_count || 0),
    connected_at_ms: tunnel ? tunnel.connectedAtMs : (existing.connected_at_ms || null),
    last_seen_ms: tunnel ? tunnel.lastSeenMs : (existing.last_seen_ms || Date.now()),
    updated_at_ms: Date.now(),
    ...partial,
  };
  writeJsonAtomic(statsPath, payload);
}

// ---------------------------------------------------------------------------
// Minimal RFC 6455 WebSocket Frame Encoder / Decoder
// ---------------------------------------------------------------------------
function encodeWsFrame(opcode, payloadBuffer) {
  const data = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(payloadBuffer || '');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function createWsWrapper(socket) {
  let buffer = Buffer.alloc(0);
  let fragmentedOpcode = null;
  let fragmentedChunks = [];
  let closed = false;

  const wrapper = {
    closed: false,
    sendText(objOrStr) {
      if (closed || socket.destroyed) return false;
      const text = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
      const frame = encodeWsFrame(0x1, Buffer.from(text, 'utf8'));
      try {
        socket.write(frame);
        return true;
      } catch {
        return false;
      }
    },
    sendPing() {
      if (closed || socket.destroyed) return;
      try {
        socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
      } catch {}
    },
    close(code = 1000, reason = '') {
      if (closed) return;
      closed = true;
      wrapper.closed = true;
      try {
        const reasonBuf = Buffer.from(String(reason).slice(0, 120), 'utf8');
        const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
        payload.writeUInt16BE(code, 0);
        reasonBuf.copy(payload, 2);
        socket.write(encodeWsFrame(0x8, payload));
      } catch {}
      setTimeout(() => {
        try { socket.destroy(); } catch {}
      }, 80);
    },
    onMessage: null,
    onClose: null,
  };

  socket.on('data', (chunk) => {
    if (closed) return;
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > MAX_WS_PAYLOAD_BYTES + 1024) {
      wrapper.close(1009, 'Frame too large');
      return;
    }

    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
          wrapper.close(1009, 'Payload too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
        wrapper.close(1009, 'Payload too large');
        return;
      }

      const maskLen = masked ? 4 : 0;
      const totalFrameLen = offset + maskLen + payloadLen;
      if (buffer.length < totalFrameLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      buffer = buffer.subarray(totalFrameLen);

      if (opcode === 0x8) {
        wrapper.close(1000, 'Peer closed');
        if (wrapper.onClose) wrapper.onClose();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        try { socket.write(encodeWsFrame(0xA, payload)); } catch {}
        continue;
      }
      if (opcode === 0xA) {
        // Pong -> ignore, handled by tunnel lastSeenMs
        if (wrapper.onPong) wrapper.onPong();
        continue;
      }

      if (opcode === 0x0) {
        // Continuation
        if (fragmentedOpcode !== null) {
          fragmentedChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragmentedChunks);
            const op = fragmentedOpcode;
            fragmentedOpcode = null;
            fragmentedChunks = [];
            if (op === 0x1 && wrapper.onMessage) {
              wrapper.onMessage(full.toString('utf8'));
            }
          }
        }
        continue;
      }

      if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          fragmentedOpcode = opcode;
          fragmentedChunks = [payload];
        } else if (opcode === 0x1 && wrapper.onMessage) {
          wrapper.onMessage(payload.toString('utf8'));
        }
      }
    }
  });

  const handleDrop = () => {
    if (!closed) {
      closed = true;
      wrapper.closed = true;
      if (wrapper.onClose) wrapper.onClose();
    }
  };
  socket.on('close', handleDrop);
  socket.on('error', handleDrop);
  socket.on('end', handleDrop);

  return wrapper;
}

// ---------------------------------------------------------------------------
// Response Rewriting Helpers for Router Web Admin UIs
// ---------------------------------------------------------------------------
function renderErrorPage(res, statusCode, title, message) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title}</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px}
  .card{max-width:460px;width:100%;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:28px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
  h1{margin:0 0 10px;font-size:19px;color:#fff}
  p{margin:0 0 18px;font-size:14px;line-height:1.55;color:#cbd5e1}
  .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#334155;color:#93c5fd;margin-bottom:12px}
  button{background:#2563eb;color:#fff;border:0;border-radius:10px;padding:10px 16px;font-size:13px;font-weight:600;cursor:pointer}
</style>
</head>
<body>
  <div class="card">
    <div class="badge">Mugdho Remote Router Relay</div>
    <h1>${title}</h1>
    <p>${message}</p>
    <button onclick="location.reload()">Retry</button>
  </div>
</body>
</html>`;
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

function rewriteLocationHeader(locValue, prefix, routerOrigin) {
  if (!locValue || typeof locValue !== 'string') return locValue;
  const trimmed = locValue.trim();
  if (trimmed.startsWith(prefix)) return trimmed;
  if (routerOrigin && trimmed.startsWith(routerOrigin)) {
    const rest = trimmed.slice(routerOrigin.length) || '/';
    return `${prefix}${rest.startsWith('/') ? rest : `/${rest}`}`;
  }
  if (trimmed.startsWith('/')) {
    return `${prefix}${trimmed}`;
  }
  return trimmed;
}

function rewriteSetCookieHeader(cookieLine, prefix, isHttpsRequest) {
  if (!cookieLine || typeof cookieLine !== 'string') return cookieLine;
  const parts = cookieLine.split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return cookieLine;
  const filtered = [parts[0]];
  let hasPath = false;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    const lower = part.toLowerCase();
    if (lower.startsWith('domain=')) continue;
    if (lower === 'secure' && !isHttpsRequest) continue;
    if (lower.startsWith('path=')) {
      hasPath = true;
      filtered.push(`Path=${prefix}/`);
      continue;
    }
    filtered.push(part);
  }
  if (!hasPath) {
    filtered.push(`Path=${prefix}/`);
  }
  return filtered.join('; ');
}

function buildInjectedShim(prefix, initialMeta = {}) {
  // Keeps XHR / fetch / dynamic attributes routed under /rh/<relayToken>/
  // and mounts an isolated Shadow-DOM Floating Mini Control Bar on the top window.
  const safePrefix = JSON.stringify(prefix);
  const safeRouterIp = JSON.stringify(initialMeta.routerIp || '');
  const safeExpiresAtMs = Number(initialMeta.expiresAtMs || 0);
  return `<base href="${prefix}/"><script>(function(){
  var P = ${safePrefix};
  var INIT_IP = ${safeRouterIp};
  var INIT_EXP = ${safeExpiresAtMs};
  function rw(u){
    if(typeof u !== 'string') return u;
    if(!u || u.indexOf(P) === 0) return u;
    if(u.charAt(0) === '/' && u.charAt(1) !== '/') return P + u;
    try{
      var cur = window.location.origin;
      if(u.indexOf(cur + '/') === 0){
        var p = u.slice(cur.length);
        if(p.indexOf(P) !== 0) return cur + P + p;
      }
    }catch(e){}
    return u;
  }
  if(window.fetch){
    var origFetch = window.fetch;
    window.fetch = function(input, init){
      if(typeof input === 'string'){ input = rw(input); }
      return origFetch.call(this, input, init);
    };
  }
  if(window.XMLHttpRequest){
    var origOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function(m, url){
      var args = Array.prototype.slice.call(arguments);
      if(typeof args[1] === 'string'){ args[1] = rw(args[1]); }
      return origOpen.apply(this, args);
    };
  }
  if(window.history && window.history.pushState){
    var ops = window.history.pushState;
    window.history.pushState = function(s, t, url){
      if(typeof url === 'string') url = rw(url);
      return ops.call(this, s, t, url);
    };
  }
  if(window.history && window.history.replaceState){
    var ors = window.history.replaceState;
    window.history.replaceState = function(s, t, url){
      if(typeof url === 'string') url = rw(url);
      return ors.call(this, s, t, url);
    };
  }

  try{
    if(window.self === window.top && !window.__mugdhoBarMounted){
      window.__mugdhoBarMounted = true;
      var mountBar = function(){
        if(document.getElementById('__mugdho_tunnel_bar_host')) return;
        var target = document.body || document.documentElement;
        if(!target) return;
        var host = document.createElement('div');
        host.id = '__mugdho_tunnel_bar_host';
        host.style.cssText = 'all:initial;position:fixed;right:14px;bottom:14px;z-index:2147483647;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';
        var shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML =
          '<style>' +
          '@keyframes mpulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.45);opacity:.45}}' +
          '.pill{display:flex;align-items:center;gap:10px;background:rgba(15,23,42,.95);color:#f8fafc;border:1px solid rgba(51,65,85,.9);border-radius:999px;padding:7px 10px 7px 12px;box-shadow:0 10px 28px rgba(2,6,23,.45);backdrop-filter:blur(10px);font-size:12px;line-height:1.2;user-select:none;}' +
          '.pill.min .hide-min{display:none;}' +
          '.dot-wrap{position:relative;width:9px;height:9px;flex-shrink:0;display:flex;align-items:center;justify-content:center;}' +
          '.dot{width:8px;height:8px;border-radius:50%;background:#10b981;}' +
          '.dot.warn{background:#f59e0b;}' +
          '.dot.dead{background:#f43f5e;}' +
          '.ring{position:absolute;inset:-2px;border-radius:50%;background:#10b981;animation:mpulse 1.6s ease-in-out infinite;}' +
          '.ring.off{display:none;}' +
          '.brand{font-weight:700;letter-spacing:.2px;color:#fff;white-space:nowrap;}' +
          '.meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#cbd5e1;background:rgba(30,41,59,.95);border:1px solid rgba(71,85,105,.6);padding:3px 8px;border-radius:999px;white-space:nowrap;}' +
          '.btn{border:none;cursor:pointer;font-family:inherit;font-weight:700;font-size:11px;border-radius:999px;transition:background .15s,opacity .15s;white-space:nowrap;}' +
          '.minbtn{background:rgba(51,65,85,.85);color:#e2e8f0;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;padding:0;}' +
          '.minbtn:hover{background:rgba(71,85,105,.95);}' +
          '.stopbtn{background:#e11d48;color:#fff;padding:5px 11px;}' +
          '.stopbtn:hover{background:#be123c;}' +
          '.stopbtn:disabled{opacity:.6;cursor:not-allowed;}' +
          '</style>' +
          '<div class="pill" id="pill">' +
            '<span class="dot-wrap"><span class="ring" id="ring"></span><span class="dot" id="dot"></span></span>' +
            '<span class="brand">Mugdho Tunnel</span>' +
            '<span class="meta hide-min" id="ip" style="display:none"></span>' +
            '<span class="meta" id="timer">--:--</span>' +
            '<span class="meta hide-min" id="stats">0 req · 0.0 KB</span>' +
            '<button type="button" class="btn minbtn" id="minbtn" title="Minimize/Expand">&#8211;</button>' +
            '<button type="button" class="btn stopbtn hide-min" id="stopbtn">End Session</button>' +
          '</div>';
        target.appendChild(host);

        var pill = shadow.getElementById('pill');
        var dot = shadow.getElementById('dot');
        var ring = shadow.getElementById('ring');
        var ipEl = shadow.getElementById('ip');
        var timerEl = shadow.getElementById('timer');
        var statsEl = shadow.getElementById('stats');
        var minBtn = shadow.getElementById('minbtn');
        var stopBtn = shadow.getElementById('stopbtn');

        var expMs = INIT_EXP || (Date.now() + 1800000);
        var ended = false;

        function fmtBytes(b){
          b = Number(b || 0);
          if(b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
          return (b / 1024).toFixed(1) + ' KB';
        }
        function setIp(val){
          if(val){ ipEl.textContent = val; ipEl.style.display = ''; }
        }
        setIp(INIT_IP);

        function tickTimer(){
          if(ended){ timerEl.textContent = 'Closed'; return; }
          var rem = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
          var m = String(Math.floor(rem / 60)).padStart(2, '0');
          var s = String(rem % 60).padStart(2, '0');
          timerEl.textContent = m + ':' + s;
        }
        tickTimer();
        setInterval(tickTimer, 1000);

        minBtn.addEventListener('click', function(){
          var isMin = pill.classList.toggle('min');
          minBtn.innerHTML = isMin ? '+' : '&#8211;';
        });

        stopBtn.addEventListener('click', function(){
          if(ended) return;
          stopBtn.disabled = true;
          stopBtn.textContent = 'Ending...';
          (window.fetch ? window.fetch(P + '/__mugdho_bar/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }) : Promise.reject())
            .then(function(){
              ended = true;
              dot.className = 'dot dead';
              ring.className = 'ring off';
              stopBtn.textContent = 'Ended';
              timerEl.textContent = 'Closed';
            })
            .catch(function(){
              stopBtn.disabled = false;
              stopBtn.textContent = 'End Session';
            });
        });

        function pollStats(){
          if(ended || !window.fetch) return;
          window.fetch(P + '/__mugdho_bar/status', { cache: 'no-store' })
            .then(function(r){
              if(r.status === 410){
                ended = true;
                dot.className = 'dot dead';
                ring.className = 'ring off';
                stopBtn.disabled = true;
                stopBtn.textContent = 'Ended';
                timerEl.textContent = 'Closed';
                return null;
              }
              return r.ok ? r.json() : null;
            })
            .then(function(d){
              if(!d || !d.ok) return;
              if(d.expires_at_ms) expMs = Number(d.expires_at_ms);
              if(d.router_ip) setIp(d.router_ip);
              statsEl.textContent = (Number(d.requests_count || 0)) + ' req \u00b7 ' + fmtBytes(d.bytes_total || 0);
              if(d.connected){
                dot.className = 'dot';
                ring.className = 'ring';
              }else{
                dot.className = 'dot warn';
                ring.className = 'ring off';
              }
            })
            .catch(function(){});
        }
        pollStats();
        setInterval(pollStats, 4000);
      };
      if(document.readyState === 'loading'){
        document.addEventListener('DOMContentLoaded', mountBar);
      }else{
        mountBar();
      }
    }
  }catch(e){}
})();</script>`;
}

function rewriteHtmlBody(html, prefix, routerOrigin, shimMeta = {}) {
  let out = html;
  if (routerOrigin) {
    out = out.split(`${routerOrigin}/`).join(`${prefix}/`);
    out = out.split(routerOrigin).join(prefix);
  }
  // Rewrite root-relative src/href/action attributes (avoid double-prefixing or //protocol-relative)
  out = out.replace(
    /(\b(?:href|src|action|data-src)\s*=\s*)(["'])\/(?!\/|rh\/)([^"']*)\2/gi,
    `$1$2${prefix}/$3$2`
  );
  const shim = buildInjectedShim(prefix, shimMeta);
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}${shim}`);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (m) => `${m}<head>${shim}</head>`);
  } else {
    out = `${shim}${out}`;
  }
  return out;
}

function rewriteCssBody(css, prefix, routerOrigin) {
  let out = css;
  if (routerOrigin) {
    out = out.split(`${routerOrigin}/`).join(`${prefix}/`);
  }
  out = out.replace(/url\(\s*(["']?)\/(?!\/|rh\/)([^"')]+)\1\s*\)/gi, `url($1${prefix}/$2$1)`);
  return out;
}

// ---------------------------------------------------------------------------
// Session Cleanup Helper
// ---------------------------------------------------------------------------
function terminateTunnel(sessionUid, code = 4000, reason = 'Session closed') {
  const tunnel = activeTunnels.get(sessionUid);
  if (!tunnel) return false;
  tunnel.closed = true;
  for (const [, entry] of tunnel.pending) {
    clearTimeout(entry.timer);
    if (!entry.res.headersSent) {
      renderErrorPage(entry.res, 410, 'Session Ended', 'This remote router session has been closed.');
    }
  }
  tunnel.pending.clear();
  try {
    tunnel.ws.close(code, reason);
  } catch {}
  activeTunnels.delete(sessionUid);
  persistStats(sessionUid, { connected: false });
  return true;
}

// Periodic expiry & keepalive ping sweep
setInterval(() => {
  const now = Date.now();
  for (const [sessionUid, tunnel] of activeTunnels.entries()) {
    const fileState = readJsonSafe(path.join(TUNNELS_DIR, `${sessionUid}.json`));
    if (!fileState || fileState.status === 'closed' || (fileState.expires_at_ms && now > fileState.expires_at_ms)) {
      terminateTunnel(sessionUid, 4001, 'Session expired or closed');
      continue;
    }
    tunnel.expiresAtMs = fileState.expires_at_ms || tunnel.expiresAtMs;
    if (now - tunnel.lastSeenMs > 90000) {
      terminateTunnel(sessionUid, 4002, 'Keepalive timeout');
      continue;
    }
    tunnel.ws.sendPing();
  }
}, 15000);

// ---------------------------------------------------------------------------
// HTTP Request Server (/rh/* & /internal/*)
// ---------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = parsedUrl.pathname;

  // Healthcheck
  if (pathname === '/health' || pathname === '/internal/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, active_tunnels: activeTunnels.size }));
    return;
  }

  // Internal PHP -> Node control plane endpoints (localhost + shared secret)
  if (pathname.startsWith('/internal/')) {
    const provided = String(req.headers['x-relay-secret'] || '');
    if (provided !== INTERNAL_SECRET) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, message: 'Forbidden' }));
      return;
    }

    if (req.method === 'GET' && pathname === '/internal/status') {
      const sessionUid = sanitizeToken(parsedUrl.searchParams.get('session_uid'));
      if (!sessionUid) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid session_uid' }));
        return;
      }
      const tunnel = activeTunnels.get(sessionUid);
      const stats = readJsonSafe(path.join(STATS_DIR, `${sessionUid}.json`));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        connected: Boolean(tunnel && !tunnel.closed),
        bytes_in: tunnel ? tunnel.bytesIn : (stats?.bytes_in || 0),
        bytes_out: tunnel ? tunnel.bytesOut : (stats?.bytes_out || 0),
        requests_count: tunnel ? tunnel.requestsCount : (stats?.requests_count || 0),
      }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > 65536) req.destroy();
    });
    req.on('end', () => {
      let data = {};
      try { data = body ? JSON.parse(body) : {}; } catch {}
      const sessionUid = sanitizeToken(data.session_uid);

      if (req.method === 'POST' && pathname === '/internal/close') {
        if (sessionUid) {
          terminateTunnel(sessionUid, 4000, 'Closed by ISP or Customer');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (req.method === 'POST' && pathname === '/internal/session-sync') {
        if (sessionUid && data.status === 'closed') {
          terminateTunnel(sessionUid, 4000, 'Closed by ISP or Customer');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, message: 'Unknown internal route' }));
    });
    return;
  }

  // Proxied router traffic: /rh/<relayToken>(/*)?
  const rhMatch = pathname.match(/^\/rh\/([a-zA-Z0-9_-]{16,96})(\/.*)?$/);
  if (!rhMatch) {
    renderErrorPage(res, 404, 'Not Found', 'Invalid remote router link.');
    return;
  }

  const relayToken = rhMatch[1];
  const restPath = rhMatch[2];
  if (!restPath) {
    // Ensure trailing slash so relative router assets resolve under /rh/<relayToken>/
    const qs = parsedUrl.search || '';
    res.writeHead(302, {
      Location: `/rh/${relayToken}/${qs}`,
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }

  const relayMeta = readJsonSafe(path.join(RELAYS_DIR, `${relayToken}.json`));
  if (!relayMeta || relayMeta.closed || !relayMeta.session_uid) {
    renderErrorPage(res, 410, 'Session Expired or Stopped', 'This remote router access link is no longer active. Request a new 6-digit code from the customer.');
    return;
  }
  const now = Date.now();
  if (relayMeta.expires_at_ms && now > relayMeta.expires_at_ms) {
    renderErrorPage(res, 410, 'Session Timed Out', 'The 30-minute remote router session window has expired.');
    return;
  }

  const tunnelState = readJsonSafe(path.join(TUNNELS_DIR, `${relayMeta.session_uid}.json`));
  if (!tunnelState || tunnelState.status === 'closed' || tunnelState.relay_token !== relayToken) {
    renderErrorPage(res, 410, 'Session Closed', 'The subscriber or ISP staff ended this remote router session.');
    return;
  }

  // Control bar internal telemetry & instant session stop endpoints
  if (restPath === '/__mugdho_bar/status' && req.method === 'GET') {
    const tLive = activeTunnels.get(relayMeta.session_uid);
    const stats = readJsonSafe(path.join(STATS_DIR, `${relayMeta.session_uid}.json`)) || {};
    const bytesIn = tLive ? tLive.bytesIn : Number(stats.bytes_in || 0);
    const bytesOut = tLive ? tLive.bytesOut : Number(stats.bytes_out || 0);
    const reqs = tLive ? tLive.requestsCount : Number(stats.requests_count || 0);
    const expMs = Number((tLive && tLive.expiresAtMs) || relayMeta.expires_at_ms || tunnelState.expires_at_ms || 0);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: true,
      status: tunnelState.status,
      connected: Boolean(tLive && !tLive.closed),
      router_ip: (tLive && tLive.routerIp) || relayMeta.router_ip || '',
      bytes_in: bytesIn,
      bytes_out: bytesOut,
      bytes_total: bytesIn + bytesOut,
      requests_count: reqs,
      expires_at_ms: expMs,
      remaining_seconds: Math.max(0, Math.floor((expMs - now) / 1000)),
    }));
    return;
  }

  if (restPath === '/__mugdho_bar/stop' && req.method === 'POST') {
    const closedTunnelState = {
      ...tunnelState,
      status: 'closed',
      closed_reason: 'closed_from_bar',
      closed_at_ms: Date.now(),
      updated_at_ms: Date.now(),
    };
    writeJsonAtomic(path.join(TUNNELS_DIR, `${relayMeta.session_uid}.json`), closedTunnelState);
    try {
      fs.unlinkSync(path.join(RELAYS_DIR, `${relayToken}.json`));
    } catch {}
    terminateTunnel(relayMeta.session_uid, 4000, 'Closed from control bar');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, status: 'closed' }));
    return;
  }

  const tunnel = activeTunnels.get(relayMeta.session_uid);
  if (!tunnel || tunnel.closed) {
    renderErrorPage(
      res,
      503,
      'Waiting for Customer App Tunnel',
      'The subscriber’s Customer App is not currently connected to the tunnel. Please ask the customer to keep Router Remote Support active on their home Wi-Fi.'
    );
    return;
  }

  // Read request body
  const bodyChunks = [];
  let totalReqBytes = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    totalReqBytes += chunk.length;
    if (totalReqBytes > MAX_HTTP_BODY_BYTES) {
      aborted = true;
      renderErrorPage(res, 413, 'Payload Too Large', 'Request exceeds maximum upload limit.');
      req.destroy();
      return;
    }
    bodyChunks.push(chunk);
  });

  req.on('end', () => {
    if (aborted) return;
    const reqId = crypto.randomBytes(12).toString('hex');
    const reqBodyBuf = Buffer.concat(bodyChunks);
    const targetPath = `${restPath}${parsedUrl.search || ''}`;
    const routerScheme = tunnel.routerScheme || relayMeta.router_scheme || 'http';
    const routerIp = tunnel.routerIp || relayMeta.router_ip || '';
    const routerPort = tunnel.routerPort || relayMeta.router_port || 80;
    const defaultPort = routerScheme === 'https' ? 443 : 80;
    const hostHeader = Number(routerPort) === defaultPort ? routerIp : `${routerIp}:${routerPort}`;
    const routerOrigin = `${routerScheme}://${hostHeader}`;
    const prefix = `/rh/${relayToken}`;

    // Forward sanitized headers
    const forwardHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) {
      const lk = k.toLowerCase();
      if (
        lk === 'host' ||
        lk === 'connection' ||
        lk === 'keep-alive' ||
        lk === 'proxy-connection' ||
        lk === 'transfer-encoding' ||
        lk === 'content-length' ||
        lk === 'accept-encoding' ||
        lk === 'upgrade' ||
        lk === 'sec-websocket-key' ||
        lk === 'sec-websocket-version' ||
        lk.startsWith('x-forwarded-')
      ) {
        continue;
      }
      if (lk === 'origin' && routerIp) {
        forwardHeaders['Origin'] = routerOrigin;
        continue;
      }
      if (lk === 'referer' && typeof v === 'string' && routerIp) {
        const idx = v.indexOf(prefix);
        if (idx !== -1) {
          forwardHeaders['Referer'] = `${routerOrigin}${v.slice(idx + prefix.length) || '/'}`;
        } else {
          forwardHeaders['Referer'] = `${routerOrigin}/`;
        }
        continue;
      }
      forwardHeaders[k] = Array.isArray(v) ? v.join(', ') : String(v);
    }
    if (hostHeader) {
      forwardHeaders['Host'] = hostHeader;
    }
    forwardHeaders['Accept-Encoding'] = 'identity';

    const timer = setTimeout(() => {
      if (tunnel.pending.has(reqId)) {
        tunnel.pending.delete(reqId);
        if (!res.headersSent) {
          renderErrorPage(
            res,
            504,
            'Router Timed Out',
            'The subscriber router did not respond within 25 seconds. Verify the customer phone is still within home Wi-Fi range.'
          );
        }
      }
    }, REQUEST_TIMEOUT_MS);

    tunnel.pending.set(reqId, {
      res,
      timer,
      relayToken,
      routerOrigin,
      routerIp,
      expiresAtMs: tunnel.expiresAtMs || relayMeta.expires_at_ms || 0,
      isHttpsRequest: req.headers['x-forwarded-proto'] === 'https',
    });

    tunnel.bytesOut += reqBodyBuf.length;
    tunnel.requestsCount += 1;

    const sent = tunnel.ws.sendText({
      type: 'http_request',
      id: reqId,
      method: req.method || 'GET',
      path: targetPath,
      headers: forwardHeaders,
      body_b64: reqBodyBuf.length > 0 ? reqBodyBuf.toString('base64') : '',
    });

    if (!sent) {
      clearTimeout(timer);
      tunnel.pending.delete(reqId);
      renderErrorPage(res, 502, 'Tunnel Disconnected', 'Unable to deliver request to the subscriber Customer App.');
    } else {
      persistStats(relayMeta.session_uid);
    }
  });
});

// ---------------------------------------------------------------------------
// WebSocket Upgrade Server (/ws/rh-tunnel)
// ---------------------------------------------------------------------------
server.on('upgrade', (req, socket, head) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  if (parsedUrl.pathname !== '/ws/rh-tunnel') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  const sessionUid = sanitizeToken(parsedUrl.searchParams.get('session'));
  const tunnelToken = sanitizeToken(parsedUrl.searchParams.get('token'));
  const wsKey = req.headers['sec-websocket-key'];

  if (!sessionUid || !tunnelToken || typeof wsKey !== 'string') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }

  const state = readJsonSafe(path.join(TUNNELS_DIR, `${sessionUid}.json`));
  const now = Date.now();
  if (
    !state ||
    state.status === 'closed' ||
    !state.tunnel_token ||
    state.tunnel_token !== tunnelToken ||
    (state.expires_at_ms && now > state.expires_at_ms)
  ) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  // Replace existing WS connection for same session cleanly if app reconnected
  if (activeTunnels.has(sessionUid)) {
    terminateTunnel(sessionUid, 4003, 'Replaced by new connection');
  }

  const acceptHash = crypto
    .createHash('sha1')
    .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptHash}`,
      '',
      '',
    ].join('\r\n')
  );

  const ws = createWsWrapper(socket);
  const tunnel = {
    ws,
    sessionUid,
    routerIp: state.router_ip || '',
    routerPort: Number(state.router_port || 80),
    routerScheme: state.router_scheme || 'http',
    expiresAtMs: state.expires_at_ms || (now + 30 * 60 * 1000),
    bytesIn: 0,
    bytesOut: 0,
    requestsCount: 0,
    connectedAtMs: now,
    lastSeenMs: now,
    closed: false,
    pending: new Map(),
  };

  // Restore persisted byte counts if reconnecting within session
  const prevStats = readJsonSafe(path.join(STATS_DIR, `${sessionUid}.json`));
  if (prevStats) {
    tunnel.bytesIn = Number(prevStats.bytes_in || 0);
    tunnel.bytesOut = Number(prevStats.bytes_out || 0);
    tunnel.requestsCount = Number(prevStats.requests_count || 0);
  }

  activeTunnels.set(sessionUid, tunnel);
  persistStats(sessionUid, { connected: true });

  ws.sendText({
    type: 'welcome',
    session_uid: sessionUid,
    expires_at_ms: tunnel.expiresAtMs,
  });

  ws.onPong = () => {
    tunnel.lastSeenMs = Date.now();
  };

  ws.onMessage = (rawText) => {
    tunnel.lastSeenMs = Date.now();
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      ws.sendText({ type: 'pong', ts: Date.now() });
      persistStats(sessionUid);
      return;
    }

    if (msg.type === 'hello') {
      if (typeof msg.router_ip === 'string' && msg.router_ip) {
        tunnel.routerIp = msg.router_ip;
      }
      if (msg.router_port) {
        tunnel.routerPort = Number(msg.router_port);
      }
      if (msg.router_scheme === 'http' || msg.router_scheme === 'https') {
        tunnel.routerScheme = msg.router_scheme;
      }
      persistStats(sessionUid);
      return;
    }

    if (msg.type === 'http_error' && msg.id) {
      const entry = tunnel.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      tunnel.pending.delete(msg.id);
      if (!entry.res.headersSent) {
        renderErrorPage(
          entry.res,
          502,
          'Router Unreachable on Home Wi-Fi',
          msg.error ? String(msg.error) : 'Could not reach the local router from the subscriber device.'
        );
      }
      return;
    }

    if (msg.type === 'http_response' && msg.id) {
      const entry = tunnel.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      tunnel.pending.delete(msg.id);

      const status = Math.min(599, Math.max(100, Number(msg.status || 200)));
      const prefix = `/rh/${entry.relayToken}`;
      let bodyBuf = Buffer.alloc(0);
      if (typeof msg.body_b64 === 'string' && msg.body_b64.length > 0) {
        try {
          bodyBuf = Buffer.from(msg.body_b64, 'base64');
        } catch {
          bodyBuf = Buffer.alloc(0);
        }
      }
      tunnel.bytesIn += bodyBuf.length;

      const outHeaders = {};
      const setCookies = [];
      let contentType = '';

      const rawHeaders = msg.headers || {};
      for (const [hk, hv] of Object.entries(rawHeaders)) {
        const lk = hk.toLowerCase();
        if (
          lk === 'transfer-encoding' ||
          lk === 'content-length' ||
          lk === 'content-encoding' ||
          lk === 'connection' ||
          lk === 'content-security-policy' ||
          lk === 'x-frame-options'
        ) {
          continue;
        }
        if (lk === 'content-type') {
          contentType = Array.isArray(hv) ? String(hv[0] || '') : String(hv || '');
          outHeaders['Content-Type'] = contentType;
          continue;
        }
        if (lk === 'location') {
          const val = Array.isArray(hv) ? String(hv[0] || '') : String(hv || '');
          outHeaders['Location'] = rewriteLocationHeader(val, prefix, entry.routerOrigin);
          continue;
        }
        if (lk === 'set-cookie') {
          const arr = Array.isArray(hv) ? hv : [hv];
          for (const item of arr) {
            if (item) {
              setCookies.push(rewriteSetCookieHeader(String(item), prefix, entry.isHttpsRequest));
            }
          }
          continue;
        }
        outHeaders[hk] = hv;
      }

      if (setCookies.length > 0) {
        outHeaders['Set-Cookie'] = setCookies;
      }
      outHeaders['Cache-Control'] = 'no-store';

      const lowerCt = contentType.toLowerCase();
      if (lowerCt.includes('text/html')) {
        const rewritten = rewriteHtmlBody(bodyBuf.toString('utf8'), prefix, entry.routerOrigin, {
          routerIp: entry.routerIp || tunnel.routerIp || '',
          expiresAtMs: entry.expiresAtMs || tunnel.expiresAtMs || 0,
        });
        bodyBuf = Buffer.from(rewritten, 'utf8');
        if (!outHeaders['Content-Type']) {
          outHeaders['Content-Type'] = 'text/html; charset=utf-8';
        }
      } else if (lowerCt.includes('text/css')) {
        const rewritten = rewriteCssBody(bodyBuf.toString('utf8'), prefix, entry.routerOrigin);
        bodyBuf = Buffer.from(rewritten, 'utf8');
      }

      outHeaders['Content-Length'] = bodyBuf.length;

      if (!entry.res.headersSent) {
        entry.res.writeHead(status, outHeaders);
        entry.res.end(bodyBuf);
      }
      persistStats(sessionUid);
    }
  };

  ws.onClose = () => {
    if (activeTunnels.get(sessionUid) === tunnel) {
      terminateTunnel(sessionUid, 1000, 'WebSocket disconnected');
    }
  };
});

server.listen(PORT, HOST, () => {
  console.log(`[remote-router-relay] listening on http://${HOST}:${PORT}`);
});
