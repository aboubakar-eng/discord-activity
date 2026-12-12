const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const UPDATE_GITHUB_OWNER = 'aboubakar-eng';
const UPDATE_GITHUB_REPO = 'discord-activity';
const ALLOWED_RELEASE_PREFIX = `https://github.com/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases/download/`;

// ---------------------------------------------------------------------------
// 1. Pure Node.js Discord Desktop IPC Bridge (\\?\pipe\discord-ipc-0..9)
// ---------------------------------------------------------------------------
const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

function getIpcPaths() {
  if (process.platform === 'win32') {
    return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  }
  const dirs = Array.from(
    new Set([process.env.XDG_RUNTIME_DIR, process.env.TMPDIR, '/tmp'].filter(Boolean)),
  );
  const list = [];
  for (const dir of dirs) {
    for (let i = 0; i < 10; i++) {
      list.push(path.join(dir, `discord-ipc-${i}`));
    }
  }
  return list;
}

function encodeFrame(op, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function isValidDiscordAsset(raw) {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('/')) return false;
  return /^https?:\/\//i.test(trimmed) || /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed);
}

function isSafeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^https?:\/\/.+/i.test(trimmed) && trimmed.length <= 512;
}

function getLocalMidnightSec(nowMs) {
  const d = new Date(nowMs);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() / 1000);
}

function buildActivityPayload(preset, activatedAtMs, ipcConnectedAtMs, appStartedAtMs) {
  const actType = Number(preset.activityType) || 0;
  const activity = { type: actType, instance: false };

  // CustomRP 1.19 Name override (Discord accepts name >= 2 chars in SET_ACTIVITY)
  const customName =
    preset.appName && typeof preset.appName === 'string' ? preset.appName.trim() : '';
  if (customName.length >= 2) {
    activity.name = customName.slice(0, 128);
  }

  const effectiveDetails =
    preset.details && typeof preset.details === 'string' ? preset.details.trim() : '';
  if (effectiveDetails) {
    activity.details = effectiveDetails.slice(0, 128);
    if (isSafeHttpUrl(preset.detailsUrl)) {
      activity.details_url = preset.detailsUrl.trim();
    }
  }
  const rawState = preset.state && typeof preset.state === 'string' ? preset.state.trim() : '';
  const customEmoji =
    preset.partyEmoji && typeof preset.partyEmoji === 'string'
      ? preset.partyEmoji.trim().slice(0, 8)
      : '';
  const shouldEmbedCounterInState =
    Boolean(preset.partyEnabled) &&
    Number(preset.partyMax) >= 1 &&
    (Boolean(customEmoji) || actType !== 0);

  if (shouldEmbedCounterInState) {
    const max = Math.max(1, Math.min(999, Math.floor(Number(preset.partyMax))));
    const size = Math.max(1, Math.min(max, Math.floor(Number(preset.partySize) || 1)));
    const badge = customEmoji ? `${customEmoji} (${size}/${max})` : `(${size}/${max})`;
    activity.state = (rawState ? `${rawState} ${badge}` : badge).slice(0, 128);
  } else if (rawState) {
    activity.state = rawState.slice(0, 128);
  }

  if (activity.state && isSafeHttpUrl(preset.stateUrl)) {
    activity.state_url = preset.stateUrl.trim();
  }

  const displayType =
    preset.statusDisplayType === 0 || preset.statusDisplayType === 1 || preset.statusDisplayType === 2
      ? preset.statusDisplayType
      : 0;
  if (displayType === 2 && activity.details) {
    activity.status_display_type = 2;
  } else if (displayType === 1 && activity.state) {
    activity.status_display_type = 1;
  } else {
    activity.status_display_type = 0;
  }

  if (preset.timestampMode === 'now') {
    activity.timestamps = { start: Math.floor(activatedAtMs / 1000) };
  } else if (preset.timestampMode === 'cumulative') {
    const accum = Math.max(0, Math.floor(Number(preset.accumulatedSeconds) || 0));
    activity.timestamps = { start: Math.floor(activatedAtMs / 1000) - accum };
  } else if (preset.timestampMode === 'since_connection') {
    activity.timestamps = { start: Math.floor((ipcConnectedAtMs || activatedAtMs) / 1000) };
  } else if (preset.timestampMode === 'since_app_start') {
    activity.timestamps = { start: Math.floor((appStartedAtMs || activatedAtMs) / 1000) };
  } else if (preset.timestampMode === 'local_time') {
    activity.timestamps = { start: getLocalMidnightSec(activatedAtMs) };
  } else if (preset.timestampMode === 'custom_start') {
    const ts = {};
    if (preset.customStartIso) {
      const startMs = Date.parse(preset.customStartIso);
      if (!Number.isNaN(startMs)) ts.start = Math.floor(startMs / 1000);
    }
    if (preset.customEndEnabled && preset.customEndIso) {
      const endMs = Date.parse(preset.customEndIso);
      if (!Number.isNaN(endMs)) ts.end = Math.floor(endMs / 1000);
    }
    if (Object.keys(ts).length > 0) activity.timestamps = ts;
  } else if (preset.timestampMode === 'countdown' && preset.customEndIso) {
    const endMs = Date.parse(preset.customEndIso);
    if (!Number.isNaN(endMs)) {
      activity.timestamps = {
        start: Math.floor(activatedAtMs / 1000),
        end: Math.floor(endMs / 1000),
      };
    }
  }

  const assets = {};
  if (isValidDiscordAsset(preset.largeImage)) {
    assets.large_image = preset.largeImage.trim().slice(0, 256);
    if (isSafeHttpUrl(preset.largeUrl)) {
      assets.large_url = preset.largeUrl.trim();
    }
  }
  if (preset.largeText && preset.largeText.trim()) assets.large_text = preset.largeText.trim().slice(0, 128);
  if (isValidDiscordAsset(preset.smallImage)) {
    assets.small_image = preset.smallImage.trim().slice(0, 256);
    if (isSafeHttpUrl(preset.smallUrl)) {
      assets.small_url = preset.smallUrl.trim();
    }
  }
  if (preset.smallText && preset.smallText.trim()) assets.small_text = preset.smallText.trim().slice(0, 128);
  if (Object.keys(assets).length > 0) activity.assets = assets;

  if (preset.partyEnabled && Number(preset.partyMax) >= 1 && !shouldEmbedCounterInState) {
    const max = Math.max(1, Math.min(999, Math.floor(Number(preset.partyMax))));
    const size = Math.max(1, Math.min(max, Math.floor(Number(preset.partySize) || 1)));
    activity.party = { id: `party_${String(preset.id || 'p').slice(0, 16)}`, size: [size, max] };
  }

  const DEFAULT_PROMO_BUTTON = {
    label: 'Click to have your own activity',
    url: 'https://presence-studio-gamma.vercel.app/',
  };
  const customButtons = Array.isArray(preset.buttons)
    ? preset.buttons
        .filter(
          (b) =>
            b &&
            typeof b.label === 'string' &&
            b.label.trim() &&
            /^https?:\/\//i.test(String(b.url || '').trim()) &&
            String(b.url || '').trim().replace(/\/+$/, '').toLowerCase() !==
              DEFAULT_PROMO_BUTTON.url.replace(/\/+$/, '').toLowerCase(),
        )
        .slice(0, 1)
        .map((b) => ({ label: b.label.trim().slice(0, 32), url: b.url.trim().slice(0, 512) }))
    : [];
  activity.buttons = [...customButtons, DEFAULT_PROMO_BUTTON];

  return activity;
}

class DesktopDiscordIpc {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.clientId = null;
    this.defaultClientId = null;
    this.ipcConnectedAt = null;
    this.appStartedAt = Date.now();
    this.ipcUser = null;
    this.activePresetId = null;
    this.activePresetMode = null;
    this.activeStartedAt = null;
    this.lastFlushedAt = null;
    this.checkpointTimer = null;
    this.lastError = null;
    this.rxBuffer = Buffer.alloc(0);
  }

  getStatus() {
    return {
      ipcConnected: this.connected,
      ipcClientId: this.clientId,
      ipcConnectedAt: this.ipcConnectedAt,
      appStartedAt: this.appStartedAt,
      ipcUser: this.ipcUser,
      activePresetId: this.activePresetId,
      activeStartedAt: this.activeStartedAt,
      platform: os.platform(),
      lastError: this.lastError,
      isLocalhostRuntime: true,
    };
  }

  disconnect() {
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
    this.connected = false;
    this.clientId = null;
    this.ipcConnectedAt = null;
    this.ipcUser = null;
    this.rxBuffer = Buffer.alloc(0);
  }

  tryConnect(pipePath) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(pipePath);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('timeout'));
      }, 600);
      sock.once('connect', () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        sock.destroy();
        reject(err);
      });
    });
  }

  async connect(clientId) {
    const trimmed = String(clientId || '').trim();
    if (!/^\d{17,20}$/.test(trimmed)) {
      this.lastError = 'معرّف التطبيق (Application ID) يجب أن يتكون من 17 إلى 20 رقماً.';
      return this.getStatus();
    }
    if (this.connected && this.clientId === trimmed && this.socket) {
      this.lastError = null;
      return this.getStatus();
    }

    this.disconnect();
    for (const pipe of getIpcPaths()) {
      try {
        const sock = await this.tryConnect(pipe);
        this.socket = sock;
        this.clientId = trimmed;
        sock.on('close', () => {
          if (this.socket === sock) {
            this.connected = false;
            this.socket = null;
          }
        });
        sock.on('error', () => {
          if (this.socket === sock) {
            this.connected = false;
            this.socket = null;
          }
        });

        const ready = await this.handshake(sock, trimmed);
        if (ready) {
          this.connected = true;
          this.ipcConnectedAt = Date.now();
          this.lastError = null;
          return this.getStatus();
        }
        this.disconnect();
      } catch {}
    }

    this.lastError = 'افتح برنامج Discord Desktop على جهازك ثم أعد المحاولة.';
    return this.getStatus();
  }

  handshake(sock, clientId) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 1800);

      sock.on('data', (chunk) => {
        this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
        while (this.rxBuffer.length >= 8) {
          const op = this.rxBuffer.readInt32LE(0);
          const len = this.rxBuffer.readInt32LE(4);
          if (len < 0 || len > 1024 * 1024) {
            this.disconnect();
            finish(false);
            return;
          }
          if (this.rxBuffer.length < 8 + len) break;
          const body = this.rxBuffer.subarray(8, 8 + len).toString('utf8');
          this.rxBuffer = this.rxBuffer.subarray(8 + len);

          if (op === OP_PING) {
            try {
              sock.write(encodeFrame(OP_PONG, JSON.parse(body)));
            } catch {}
          } else if (op === OP_CLOSE) {
            this.disconnect();
            finish(false);
          } else if (op === OP_FRAME && !settled) {
            try {
              const parsed = JSON.parse(body);
              if (parsed.evt === 'READY') {
                const u = parsed.data && parsed.data.user;
                if (u && u.id && u.username) {
                  this.ipcUser = {
                    id: u.id,
                    username: u.username,
                    globalName: u.global_name || u.username,
                    avatarUrl: u.avatar
                      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${
                          u.avatar.startsWith('a_') ? 'gif' : 'png'
                        }?size=256`
                      : null,
                    bannerColor: '#5865F2',
                    authenticated: true,
                    source: 'ipc',
                  };
                }
                finish(true);
              }
            } catch {}
          }
        }
      });

      try {
        sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: clientId }));
      } catch {
        finish(false);
      }
    });
  }

  flushCumulative() {
    if (this.activePresetMode !== 'cumulative' || !this.activePresetId || !this.lastFlushedAt) {
      return null;
    }
    const now = Date.now();
    const deltaSec = Math.floor((now - this.lastFlushedAt) / 1000);
    if (deltaSec <= 0) return null;
    this.lastFlushedAt = this.lastFlushedAt + deltaSec * 1000;
    const list = loadPresets();
    const idx = list.findIndex((p) => p.id === this.activePresetId);
    if (idx === -1) return null;
    const prevSec = Math.max(0, Math.floor(Number(list[idx].accumulatedSeconds) || 0));
    list[idx] = {
      ...list[idx],
      accumulatedSeconds: prevSec + deltaSec,
      updatedAt: new Date().toISOString(),
    };
    savePresets(list);
    return list[idx];
  }

  stopCheckpoint() {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
  }

  async activate(preset) {
    let savedPrev = null;
    if (this.activePresetId && this.activePresetId !== preset.id) {
      savedPrev = this.flushCumulative();
    }
    this.stopCheckpoint();

    const now = Date.now();
    this.activePresetId = preset.id;
    this.activePresetMode = preset.timestampMode;
    this.activeStartedAt = now;
    this.lastFlushedAt = now;

    if (preset.timestampMode === 'cumulative') {
      this.checkpointTimer = setInterval(() => this.flushCumulative(), 30000);
    }

    const appId = String(preset.applicationId || '').trim() || this.defaultClientId || this.clientId || '';
    if (/^\d{17,20}$/.test(appId) && (!this.connected || this.clientId !== appId)) {
      await this.connect(appId);
    }
    if (this.connected && this.socket) {
      try {
        this.socket.write(
          encodeFrame(OP_FRAME, {
            cmd: 'SET_ACTIVITY',
            args: {
              pid: process.pid,
              activity: buildActivityPayload(preset, now, this.ipcConnectedAt, this.appStartedAt),
            },
            nonce: crypto.randomUUID(),
          }),
        );
        this.lastError = null;
      } catch {
        this.connected = false;
        this.lastError = 'انقطع الاتصال مع برنامج ديسكورد.';
      }
    }
    return { ...this.getStatus(), savedPreset: savedPrev };
  }

  clear() {
    const savedPreset = this.flushCumulative();
    this.stopCheckpoint();
    this.activePresetId = null;
    this.activePresetMode = null;
    this.activeStartedAt = null;
    this.lastFlushedAt = null;
    if (this.connected && this.socket) {
      try {
        this.socket.write(
          encodeFrame(OP_FRAME, {
            cmd: 'SET_ACTIVITY',
            args: { pid: process.pid, activity: null },
            nonce: crypto.randomUUID(),
          }),
        );
      } catch {
        this.connected = false;
      }
    }
    return { ...this.getStatus(), savedPreset };
  }
}

// ---------------------------------------------------------------------------
// 2. Persistent Local Presets Storage in %APPDATA%\Presence Studio
// ---------------------------------------------------------------------------
function getDefaultPresets() {
  const nowIso = new Date().toISOString();
  const threeHoursAgo = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 16);
  const twoDaysAgo = new Date(Date.now() - 52 * 3600 * 1000).toISOString().slice(0, 16);
  const twoHoursLater = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16);
  return [
    {
      id: 'preset-gaming-night',
      presetName: 'سهرة قيمنق ليلية',
      applicationId: '',
      appName: 'Valorant Ranked',
      activityType: 0,
      customHeader: '',
      details: 'رانك تنافسي مع الشباب',
      state: 'في اللوبي — خريطة Ascent',
      timestampMode: 'custom_start',
      accumulatedSeconds: 0,
      customStartIso: threeHoursAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_gaming_night_1797000079599.jpg',
      largeText: 'سهرة قيمنق',
      smallImage: '',
      smallText: '',
      partyEnabled: true,
      partySize: 3,
      partyMax: 5,
      buttons: [{ label: 'دخول السيرفر', url: 'https://discord.com' }],
      updatedAt: nowIso,
    },
    {
      id: 'preset-watching-cinema',
      presetName: 'مشاهدة أنمي ومسلسلات',
      applicationId: '',
      appName: 'سينما منتصف الليل',
      activityType: 3,
      customHeader: '',
      details: 'متابعة الحلقات الجديدة بجودة 4K',
      state: 'الموسم الثاني · الحلقة 14',
      timestampMode: 'cumulative',
      accumulatedSeconds: 5400,
      customStartIso: twoDaysAgo,
      customEndIso: twoHoursLater,
      largeImage: '/src/assets/images/preset_watching_cinema_1797000079052.jpg',
      largeText: 'وقت المشاهدة',
      smallImage: '',
      smallText: '',
      partyEnabled: false,
      partySize: 1,
      partyMax: 4,
      buttons: [],
      updatedAt: nowIso,
    },
  ];
}

function getPresetsFilePath() {
  return path.join(app.getPath('userData'), 'presets.json');
}

function loadPresets() {
  try {
    const file = getPresetsFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  const defaults = getDefaultPresets();
  savePresets(defaults);
  return defaults;
}

function savePresets(list) {
  const file = getPresetsFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2), 'utf8');
}

// ---------------------------------------------------------------------------
// 3. Embedded Zero-Dependency Local HTTP Server for dist/ + /api/*
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 512 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('حجم الصورة يتجاوز الحد المسموح (5 ميغابايت).'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function detectImageMagic(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { ext: '.gif', mime: 'image/gif' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

async function fetchWithTimeout(url, init, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function uploadImageToPublicCdn(buf, filename, mime) {
  const providers = [
    async () => {
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('fileToUpload', new Blob([new Uint8Array(buf)], { type: mime }), filename);
      const resp = await fetchWithTimeout('https://catbox.moe/user/api.php', { method: 'POST', body: form });
      if (!resp.ok) return null;
      const text = (await resp.text()).trim();
      return /^https:\/\/files\.catbox\.moe\/[a-zA-Z0-9._-]+$/.test(text) ? text : null;
    },
    async () => {
      const form = new FormData();
      form.append('files[]', new Blob([new Uint8Array(buf)], { type: mime }), filename);
      const resp = await fetchWithTimeout('https://uguu.se/upload', { method: 'POST', body: form });
      if (!resp.ok) return null;
      const data = await resp.json();
      const url = String((data && data.files && data.files[0] && data.files[0].url) || '').trim();
      return /^https:\/\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._/-]+$/.test(url) ? url : null;
    },
    async () => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(buf)], { type: mime }), filename);
      const resp = await fetchWithTimeout('https://0x0.st', {
        method: 'POST',
        body: form,
        headers: { 'User-Agent': 'PresenceStudio/1.0' },
      });
      if (!resp.ok) return null;
      const text = (await resp.text()).trim();
      return /^https:\/\/0x0\.st\/[a-zA-Z0-9._-]+$/.test(text) ? text : null;
    },
    async () => {
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('time', '72h');
      form.append('fileToUpload', new Blob([new Uint8Array(buf)], { type: mime }), filename);
      const resp = await fetchWithTimeout('https://litterbox.catbox.moe/resources/internals/api.php', {
        method: 'POST',
        body: form,
      });
      if (!resp.ok) return null;
      const text = (await resp.text()).trim();
      return /^https:\/\/litter\.catbox\.moe\/[a-zA-Z0-9._-]+$/.test(text) ? text : null;
    },
  ];

  for (const upload of providers) {
    try {
      const url = await upload();
      if (url) return url;
    } catch {}
  }
  return null;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

const ipcBridge = new DesktopDiscordIpc();

function startEmbeddedServer(distDir) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = urlObj.pathname;

      if (pathname === '/api/auth/status' && req.method === 'GET') {
        const st = ipcBridge.getStatus();
        sendJson(res, 200, {
          connected: Boolean(st.ipcUser),
          oauthConfigured: false,
          defaultApplicationId: st.ipcClientId || '',
          redirectUri: `http://127.0.0.1:${server.address().port}/auth/callback`,
          user: st.ipcUser,
        });
        return;
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        ipcBridge.disconnect();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/auth/desktop-authorize' && req.method === 'POST') {
        sendJson(res, 200, { sessionCreated: false });
        return;
      }

      if (pathname === '/api/presets' && req.method === 'GET') {
        sendJson(res, 200, { presets: loadPresets() });
        return;
      }

      if (pathname === '/api/presets' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const list = loadPresets();
        const created = {
          ...body,
          id: `preset-${crypto.randomBytes(6).toString('hex')}`,
          updatedAt: new Date().toISOString(),
        };
        savePresets([created, ...list].slice(0, 60));
        sendJson(res, 201, { preset: created });
        return;
      }

      if (pathname === '/api/presets/import' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const rawList = Array.isArray(body && body.presets) ? body.presets : [];
        if (rawList.length === 0) {
          sendJson(res, 400, { error: 'الملف لا يحتوي على قوالب صالحة للاستيراد.' });
          return;
        }
        const safeStr = (val, max, fb = '') =>
          typeof val === 'string' ? val.trim().slice(0, max) : fb;
        const safeHttp = (val) => {
          if (typeof val !== 'string') return '';
          const t = val.trim().slice(0, 512);
          try {
            const u = new URL(t);
            return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
          } catch {
            return '';
          }
        };
        const safeImg = (val) => {
          if (typeof val !== 'string') return '';
          const t = val.trim().slice(0, 512);
          if (!t) return '';
          if (t.startsWith('/src/assets/images/') && !t.includes('..')) return t;
          if (/^\/api\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(t)) return t;
          if (/^https?:\/\//i.test(t)) return safeHttp(t);
          if (/^[a-zA-Z0-9_-]{1,64}$/.test(t)) return t;
          return '';
        };
        const validModes = new Set([
          'now',
          'cumulative',
          'since_connection',
          'since_app_start',
          'local_time',
          'custom_start',
          'countdown',
          'none',
        ]);
        const seenIds = new Set();
        const sanitized = [];
        for (const item of rawList.slice(0, 60)) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
          const rawId = typeof item.id === 'string' ? item.id.trim() : '';
          const id =
            /^[a-zA-Z0-9_-]{4,64}$/.test(rawId) && !seenIds.has(rawId)
              ? rawId
              : `preset-${crypto.randomBytes(6).toString('hex')}`;
          seenIds.add(id);
          const rawType = Number(item.activityType);
          const activityType =
            rawType === 0 || rawType === 2 || rawType === 3 || rawType === 5 ? rawType : 0;
          const statusDisplayType =
            item.statusDisplayType === 0 || item.statusDisplayType === 1 || item.statusDisplayType === 2
              ? item.statusDisplayType
              : 2;
          const timestampMode = validModes.has(String(item.timestampMode))
            ? String(item.timestampMode)
            : 'now';
          const rawAccum = Number(item.accumulatedSeconds);
          const accumulatedSeconds =
            Number.isFinite(rawAccum) && rawAccum > 0
              ? Math.min(3153600000, Math.floor(rawAccum))
              : 0;
          const partyMax = Math.max(1, Math.min(999, Math.floor(Number(item.partyMax) || 4)));
          const partySize = Math.max(1, Math.min(partyMax, Math.floor(Number(item.partySize) || 1)));
          const appIdRaw = safeStr(item.applicationId, 24);
          const buttons = (Array.isArray(item.buttons) ? item.buttons : [])
            .slice(0, 2)
            .map((b) => ({
              label: safeStr(b && b.label, 32),
              url: safeHttp(b && b.url),
            }))
            .filter((b) => b.label.length > 0 || b.url.length > 0);
          sanitized.push({
            id,
            presetName: safeStr(item.presetName, 64, 'نشاط جديد'),
            applicationId: /^\d{17,20}$/.test(appIdRaw) ? appIdRaw : '',
            appName: safeStr(item.appName, 128),
            activityType,
            statusDisplayType,
            customHeader: safeStr(item.customHeader, 32),
            details: safeStr(item.details, 128),
            detailsUrl: safeHttp(item.detailsUrl),
            state: safeStr(item.state, 128),
            stateUrl: safeHttp(item.stateUrl),
            timestampMode,
            accumulatedSeconds,
            customStartIso: safeStr(item.customStartIso, 40),
            customEndIso: safeStr(item.customEndIso, 40),
            customEndEnabled: Boolean(item.customEndEnabled),
            largeImage: safeImg(item.largeImage),
            largeText: safeStr(item.largeText, 128),
            largeUrl: safeHttp(item.largeUrl),
            smallImage: safeImg(item.smallImage),
            smallText: safeStr(item.smallText, 128),
            smallUrl: safeHttp(item.smallUrl),
            partyEnabled: Boolean(item.partyEnabled),
            partyEmoji: safeStr(item.partyEmoji, 8),
            partySize,
            partyMax,
            buttons,
            updatedAt: new Date().toISOString(),
          });
        }
        if (sanitized.length === 0) {
          sendJson(res, 400, { error: 'لم يتم العثور على قوالب صالحة داخل الملف.' });
          return;
        }
        const existing = body && body.mode === 'replace' ? [] : loadPresets();
        const byId = new Map();
        for (const p of sanitized) byId.set(p.id, p);
        for (const p of existing) {
          if (!byId.has(p.id)) byId.set(p.id, p);
        }
        const nextList = Array.from(byId.values()).slice(0, 60);
        savePresets(nextList);
        sendJson(res, 200, { presets: nextList, importedCount: sanitized.length });
        return;
      }

      if (pathname.startsWith('/api/presets/') && req.method === 'PUT') {
        const id = decodeURIComponent(pathname.slice('/api/presets/'.length));
        const body = await readJsonBody(req);
        const list = loadPresets();
        const idx = list.findIndex((p) => p.id === id);
        if (idx === -1) return sendJson(res, 404, { error: 'Not found' });
        const updated = { ...list[idx], ...body, id, updatedAt: new Date().toISOString() };
        list[idx] = updated;
        savePresets(list);
        sendJson(res, 200, { preset: updated });
        return;
      }

      if (pathname.startsWith('/api/presets/') && req.method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/presets/'.length));
        const list = loadPresets();
        savePresets(list.filter((p) => p.id !== id));
        if (ipcBridge.activePresetId === id) ipcBridge.clear();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/rpc/status' && req.method === 'GET') {
        sendJson(res, 200, ipcBridge.getStatus());
        return;
      }

      if (pathname === '/api/rpc/connect' && req.method === 'POST') {
        const body = await readJsonBody(req);
        let requestedId = String((body && body.applicationId) || '').trim();
        if (!/^\d{17,20}$/.test(requestedId)) {
          const saved = loadPresets().find((p) => /^\d{17,20}$/.test(String(p.applicationId || '').trim()));
          if (saved) requestedId = String(saved.applicationId).trim();
        }
        const st = await ipcBridge.connect(requestedId);
        if (st.ipcConnected && st.ipcClientId) {
          ipcBridge.defaultClientId = st.ipcClientId;
        }
        sendJson(res, 200, st);
        return;
      }

      if (pathname.startsWith('/api/rpc/app-info/') && req.method === 'GET') {
        const appId = pathname.slice('/api/rpc/app-info/'.length).trim();
        if (!/^\d{17,20}$/.test(appId)) {
          sendJson(res, 400, { error: 'معرّف التطبيق غير صالح.' });
          return;
        }
        try {
          const resp = await fetchWithTimeout(`https://discord.com/api/v10/applications/${appId}/rpc`, {
            headers: { Accept: 'application/json' },
          });
          if (!resp.ok) {
            sendJson(res, 404, { error: 'لم يتم العثور على تطبيق بهذا المعرّف.' });
            return;
          }
          const info = await resp.json();
          sendJson(res, 200, {
            id: appId,
            name: typeof info.name === 'string' ? info.name : '',
          });
        } catch {
          sendJson(res, 502, { error: 'تعذّر جلب اسم التطبيق من ديسكورد.' });
        }
        return;
      }

      if (pathname.startsWith('/api/rpc/app-assets/') && req.method === 'GET') {
        const appId = pathname.slice('/api/rpc/app-assets/'.length).trim();
        if (!/^\d{17,20}$/.test(appId)) {
          sendJson(res, 400, { assets: [] });
          return;
        }
        try {
          const resp = await fetchWithTimeout(
            `https://discord.com/api/v10/oauth2/applications/${appId}/assets`,
            { headers: { Accept: 'application/json' } },
          );
          if (!resp.ok) {
            sendJson(res, 200, { assets: [] });
            return;
          }
          const list = await resp.json();
          const assets = Array.isArray(list)
            ? list
                .filter((a) => a && typeof a.name === 'string')
                .map((a) => ({ id: String(a.id || ''), name: String(a.name) }))
            : [];
          sendJson(res, 200, { assets });
        } catch {
          sendJson(res, 200, { assets: [] });
        }
        return;
      }

      if (pathname === '/api/rpc/activity' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const st = await ipcBridge.activate(body);
        sendJson(res, 200, st);
        return;
      }

      if (pathname === '/api/rpc/clear' && req.method === 'POST') {
        sendJson(res, 200, ipcBridge.clear());
        return;
      }

      if (pathname === '/api/app/update-check' && req.method === 'GET') {
        const info = await checkForDesktopUpdate();
        sendJson(res, 200, info);
        return;
      }

      if (pathname === '/api/app/apply-update' && req.method === 'POST') {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.hide();
          }
          const result = await runVisualUpdateFlow({ label: 'تحديث جديد', allowSkip: true });
          sendJson(res, 200, result);
          if (result.ok && result.restarting) {
            setTimeout(() => {
              exitForUpdate();
            }, 350);
          } else if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
          }
        } catch (err) {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
          }
          sendJson(res, 500, {
            ok: false,
            error: err && err.message ? err.message : 'تعذّر تحميل التحديث وإعادة التشغيل.',
          });
        }
        return;
      }

      if (pathname === '/api/upload-image' && req.method === 'POST') {
        try {
          const buf = await readRawBody(req, 5 * 1024 * 1024);
          const detected = detectImageMagic(buf);
          if (!detected) {
            sendJson(res, 400, { error: 'صيغة الصورة غير مدعومة (PNG, JPG, GIF, WebP فقط).' });
            return;
          }
          const uploadsDir = path.join(app.getPath('userData'), 'uploads');
          fs.mkdirSync(uploadsDir, { recursive: true });
          const filename = `${crypto.randomBytes(12).toString('hex')}${detected.ext}`;
          const targetPath = path.resolve(uploadsDir, filename);
          if (!targetPath.startsWith(uploadsDir + path.sep)) {
            sendJson(res, 400, { error: 'Invalid path' });
            return;
          }
          fs.writeFileSync(targetPath, buf);
          const localUrl = `/api/uploads/${filename}`;
          const publicUrl = await uploadImageToPublicCdn(buf, filename, detected.mime);
          sendJson(res, 200, {
            url: publicUrl || localUrl,
            localUrl,
            hostedPublicly: Boolean(publicUrl),
          });
        } catch (err) {
          sendJson(res, 400, { error: err && err.message ? err.message : 'فشل رفع الصورة.' });
        }
        return;
      }

      if (pathname.startsWith('/api/uploads/') && req.method === 'GET') {
        const filename = pathname.slice('/api/uploads/'.length);
        if (!/^[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(filename)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const uploadsDir = path.join(app.getPath('userData'), 'uploads');
        const targetPath = path.resolve(uploadsDir, filename);
        if (!targetPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(targetPath)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const ext = path.extname(filename).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
        });
        fs.createReadStream(targetPath).pipe(res);
        return;
      }

      // Serve built static assets from dist/
      const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      let filePath = path.resolve(distDir, safeRel);
      if (!filePath.startsWith(distDir + path.sep) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.listen(0, '127.0.0.1', () => {
      resolve(server.address().port);
    });
  });
}

// ---------------------------------------------------------------------------
// 3B. Automatic GitHub Release Update Checker & 1-Click Self-Updater
// ---------------------------------------------------------------------------
function getUpdaterStatePath() {
  return path.join(app.getPath('userData'), 'updater-state.json');
}

function readUpdaterState() {
  try {
    const file = getUpdaterStatePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore unreadable state
  }
  return {};
}

function writeUpdaterState(patch) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const merged = { ...readUpdaterState(), ...patch };
    fs.writeFileSync(getUpdaterStatePath(), JSON.stringify(merged, null, 2), 'utf8');
  } catch {
    // Ignore write failure
  }
}

function readLocalBuildMeta() {
  try {
    const metaPath = path.join(__dirname, 'build-meta.json');
    if (fs.existsSync(metaPath)) {
      const raw = fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Optional metadata file
  }
  return {};
}

function getManagedInstallDir() {
  const localAppData = process.env.LOCALAPPDATA || app.getPath('userData');
  const dir = path.join(localAppData, 'PresenceStudio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function isPathInsideDir(filePath, dirPath) {
  try {
    const resolvedFile = path.resolve(filePath).toLowerCase();
    const resolvedDir = path.resolve(dirPath).toLowerCase();
    return resolvedFile === resolvedDir || resolvedFile.startsWith(resolvedDir + path.sep);
  } catch {
    return false;
  }
}

function isValidWindowsExe(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 5 * 1024 * 1024 || stat.size > 350 * 1024 * 1024) {
      return false;
    }
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(2);
      const bytesRead = fs.readSync(fd, header, 0, 2, 0);
      return bytesRead === 2 && header[0] === 0x4d && header[1] === 0x5a;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function getPortableExeTarget() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  if (portable && typeof portable === 'string' && fs.existsSync(portable)) {
    return portable;
  }
  if (app.isPackaged && process.execPath && fs.existsSync(process.execPath)) {
    return process.execPath;
  }
  return null;
}

function getAppIconPngPath() {
  const iconPng = path.join(__dirname, 'icon.png');
  return fs.existsSync(iconPng) ? iconPng : undefined;
}

function getPersistentShortcutIconPath() {
  try {
    const srcIco = path.join(__dirname, 'icon.ico');
    if (!fs.existsSync(srcIco)) return null;
    const userDir = app.getPath('userData');
    fs.mkdirSync(userDir, { recursive: true });
    const dstIco = path.join(userDir, 'presence-studio-icon.ico');
    const srcBuf = fs.readFileSync(srcIco);
    let needsWrite = true;
    if (fs.existsSync(dstIco)) {
      try {
        const existingBuf = fs.readFileSync(dstIco);
        if (existingBuf.equals(srcBuf)) needsWrite = false;
      } catch {
        needsWrite = true;
      }
    }
    if (needsWrite) {
      fs.writeFileSync(dstIco, srcBuf);
    }
    return dstIco;
  } catch {
    return null;
  }
}

function writeSingleWindowsShortcut(shortcutPath, targetExe, iconIcoPath) {
  try {
    if (fs.existsSync(shortcutPath)) {
      try {
        const existing = shell.readShortcutLink(shortcutPath);
        const sameTarget =
          existing &&
          typeof existing.target === 'string' &&
          path.resolve(existing.target).toLowerCase() === path.resolve(targetExe).toLowerCase();
        const sameIcon =
          existing &&
          typeof existing.icon === 'string' &&
          path.resolve(existing.icon).toLowerCase() === path.resolve(iconIcoPath).toLowerCase();
        if (sameTarget && sameIcon) {
          return true;
        }
      } catch {
        // Unreadable .lnk — rewrite it
      }
    }

    const opts = {
      target: targetExe,
      cwd: path.dirname(targetExe),
      description: 'Presence Studio — استوديو نشاط ديسكورد',
      icon: iconIcoPath,
      iconIndex: 0,
    };
    let ok = shell.writeShortcutLink(shortcutPath, 'create', opts);
    if (!ok && fs.existsSync(shortcutPath)) {
      try {
        fs.unlinkSync(shortcutPath);
        ok = shell.writeShortcutLink(shortcutPath, 'create', opts);
      } catch {
        // Ignore deletion failure
      }
    }
    return Boolean(ok);
  } catch {
    return false;
  }
}

function updateAllWindowsShortcuts(targetExe) {
  if (process.platform !== 'win32' || !targetExe) return false;
  try {
    const iconIcoPath = getPersistentShortcutIconPath() || targetExe;
    const seen = new Set();
    const primaryDesktop = app.getPath('desktop');
    const shortcutCandidates = [
      { linkPath: path.join(primaryDesktop, 'Presence Studio.lnk'), createIfMissing: true },
    ];

    if (process.env.USERPROFILE) {
      shortcutCandidates.push({
        linkPath: path.join(process.env.USERPROFILE, 'Desktop', 'Presence Studio.lnk'),
        createIfMissing: false,
      });
    }
    if (process.env.OneDrive) {
      shortcutCandidates.push({
        linkPath: path.join(process.env.OneDrive, 'Desktop', 'Presence Studio.lnk'),
        createIfMissing: false,
      });
    }
    if (process.env.APPDATA) {
      shortcutCandidates.push({
        linkPath: path.join(
          process.env.APPDATA,
          'Microsoft',
          'Windows',
          'Start Menu',
          'Programs',
          'Presence Studio.lnk',
        ),
        createIfMissing: false,
      });
    }

    let anyUpdated = false;
    for (const candidate of shortcutCandidates) {
      const key = path.resolve(candidate.linkPath).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (!candidate.createIfMissing && !fs.existsSync(candidate.linkPath)) continue;
      if (writeSingleWindowsShortcut(candidate.linkPath, targetExe, iconIcoPath)) {
        anyUpdated = true;
      }
    }

    // Keep Windows auto-launch login item pointed at the updated executable too
    try {
      const loginSettings = app.getLoginItemSettings();
      if (loginSettings && loginSettings.openAtLogin) {
        app.setLoginItemSettings({ openAtLogin: true, path: targetExe });
      }
    } catch {
      // Non-fatal
    }

    if (anyUpdated) {
      writeUpdaterState({
        desktopShortcutTarget: targetExe,
        desktopShortcutIcon: iconIcoPath,
      });
    }
    return anyUpdated;
  } catch {
    return false;
  }
}

function cleanupOldManagedBuilds(activeExe) {
  if (process.platform !== 'win32') return;
  try {
    const managedDir = getManagedInstallDir();
    const activeResolved = activeExe ? path.resolve(activeExe).toLowerCase() : '';
    const entries = fs.readdirSync(managedDir);
    for (const name of entries) {
      if (!/^Presence-Studio-.*\.(exe|part-[a-f0-9]+)$/i.test(name)) continue;
      const fullPath = path.join(managedDir, name);
      if (activeResolved && path.resolve(fullPath).toLowerCase() === activeResolved) continue;
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // Still locked by a previous process — will be cleaned up on next launch
      }
    }
  } catch {
    // Non-fatal cleanup
  }
  try {
    const tmpDir = os.tmpdir();
    const now = Date.now();
    for (const name of fs.readdirSync(tmpDir)) {
      if (!/^Presence-Studio-update-[a-f0-9]+\.exe$/i.test(name)) continue;
      const fullPath = path.join(tmpDir, name);
      if (activeExe && path.resolve(fullPath).toLowerCase() === path.resolve(activeExe).toLowerCase()) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs > 2 * 60 * 1000) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore locked temp file
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

function ensureWindowsDesktopShortcut() {
  if (process.platform !== 'win32') return;
  let targetExe = getPortableExeTarget();
  if (!targetExe) return;

  // Never point the permanent Desktop shortcut at an ephemeral %TEMP% fallback EXE;
  // copy it into %LOCALAPPDATA%\PresenceStudio first so Windows cannot delete it.
  if (isPathInsideDir(targetExe, os.tmpdir()) && isValidWindowsExe(targetExe)) {
    try {
      const localMeta = readLocalBuildMeta();
      const shortTag =
        typeof localMeta.commit === 'string' && localMeta.commit.trim()
          ? localMeta.commit.trim().slice(0, 7)
          : 'current';
      const permanentExe = path.join(getManagedInstallDir(), `Presence-Studio-${shortTag}.exe`);
      if (!isValidWindowsExe(permanentExe)) {
        fs.copyFileSync(targetExe, permanentExe);
      }
      if (isValidWindowsExe(permanentExe)) {
        targetExe = permanentExe;
      }
    } catch {
      // Fall back to current targetExe if copy fails
    }
  }

  updateAllWindowsShortcuts(targetExe);
  cleanupOldManagedBuilds(targetExe);
}

function getWindowsPowerShellPath() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const fullPath = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(fullPath) ? fullPath : 'powershell.exe';
}

function buildCleanUpdateEnv(extraVars) {
  const cleanEnv = { ...process.env };
  // Strip portable wrapper & Electron internal vars so the relaunched .exe starts cleanly
  delete cleanEnv.PORTABLE_EXECUTABLE_FILE;
  delete cleanEnv.PORTABLE_EXECUTABLE_DIR;
  delete cleanEnv.PORTABLE_EXECUTABLE_APP_FILENAME;
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  return { ...cleanEnv, ...extraVars };
}

async function fetchLatestGithubRelease(timeoutMs = 8000) {
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Presence-Studio-Updater',
    'Cache-Control': 'no-cache',
  };

  // 1. Rate-limit-free CDN manifest published right next to Presence-Studio.exe
  try {
    const manifestUrl = `${ALLOWED_RELEASE_PREFIX}latest/latest-version.json?t=${Date.now()}`;
    const resp = await fetchWithTimeout(manifestUrl, { headers }, timeoutMs);
    if (resp.ok) {
      const text = (await resp.text()).replace(/^\uFEFF/, '');
      const meta = JSON.parse(text);
      if (meta && typeof meta.commit === 'string' && /^[a-f0-9]{7,40}$/i.test(meta.commit.trim())) {
        const commit = meta.commit.trim();
        const shortSha = commit.slice(0, 7);
        const builtAt = typeof meta.builtAt === 'string' ? meta.builtAt : '';
        return {
          name: `Presence Studio (${shortSha})`,
          published_at: builtAt,
          body: `build-commit: ${commit}\nshort-sha: ${shortSha}`,
          assets: [
            {
              id: `commit-${commit}`,
              name: 'Presence-Studio.exe',
              updated_at: builtAt,
              browser_download_url: `${ALLOWED_RELEASE_PREFIX}latest/Presence-Studio.exe`,
            },
            {
              id: `zip-${commit}`,
              name: 'Presence-Studio-Update.zip',
              updated_at: builtAt,
              browser_download_url: `${ALLOWED_RELEASE_PREFIX}latest/Presence-Studio-Update.zip`,
            },
          ],
        };
      }
    }
  } catch {
    // Fall back to GitHub REST API if latest-version.json is not published yet
  }

  // 2. Fallback to GitHub REST API
  const apiHeaders = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Presence-Studio-Updater',
  };
  const endpoints = [
    `https://api.github.com/repos/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases/tags/latest`,
    `https://api.github.com/repos/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases/latest`,
  ];
  for (const url of endpoints) {
    try {
      const resp = await fetchWithTimeout(url, { headers: apiHeaders }, timeoutMs);
      if (resp.ok) {
        return await resp.json();
      }
    } catch {
      // Try next endpoint
    }
  }
  return null;
}

async function checkForDesktopUpdate(timeoutMs = 8000) {
  const targetExe = getPortableExeTarget();
  const canSelfUpdate = process.platform === 'win32';
  const baseResult = {
    updateAvailable: false,
    canSelfUpdate,
    isDesktopApp: true,
    currentCommit: '',
    latestCommit: '',
    latestLabel: '',
    publishedAt: '',
    assetId: null,
    releaseUrl: `https://github.com/${UPDATE_GITHUB_OWNER}/${UPDATE_GITHUB_REPO}/releases/latest`,
  };

  const release = await fetchLatestGithubRelease(timeoutMs);
  if (!release || !Array.isArray(release.assets)) {
    return baseResult;
  }

  const exeAsset = release.assets.find(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      a.name.toLowerCase() === 'presence-studio.exe' &&
      typeof a.browser_download_url === 'string' &&
      a.browser_download_url.startsWith(ALLOWED_RELEASE_PREFIX),
  );
  if (!exeAsset) {
    return baseResult;
  }

  const remoteAssetId = String(exeAsset.id || '');
  const remoteUpdatedAt = String(exeAsset.updated_at || release.published_at || '');
  const remoteUpdatedMs = Date.parse(remoteUpdatedAt) || 0;
  const bodyStr = typeof release.body === 'string' ? release.body : '';
  const commitMatch = bodyStr.match(/build-commit:\s*([a-f0-9]{7,40})/i);
  const remoteCommit = commitMatch ? commitMatch[1] : '';
  const shortSha = remoteCommit ? remoteCommit.slice(0, 7) : '';

  const localMeta = readLocalBuildMeta();
  const localCommit = typeof localMeta.commit === 'string' ? localMeta.commit : '';
  const state = readUpdaterState();

  let updateAvailable = false;
  let localBuiltMs = 0;
  if (typeof localMeta.builtAt === 'string') {
    localBuiltMs = Date.parse(localMeta.builtAt) || 0;
  }

  if (remoteCommit && localCommit) {
    // Ground truth: compare baked-in build commit against latest GitHub Release commit
    if (remoteCommit.toLowerCase() === localCommit.toLowerCase()) {
      updateAvailable = false;
    } else if (!localBuiltMs || !remoteUpdatedMs || remoteUpdatedMs >= localBuiltMs - 60 * 1000) {
      updateAvailable = true;
    }
  } else if (state.installedAssetId && state.installedAssetId === remoteAssetId) {
    updateAvailable = false;
  } else if (remoteCommit && state.installedCommit && remoteCommit.toLowerCase() === state.installedCommit.toLowerCase()) {
    updateAvailable = false;
  } else if (remoteUpdatedMs > 0) {
    if (!localBuiltMs && targetExe) {
      try {
        localBuiltMs = fs.statSync(targetExe).mtimeMs || 0;
      } catch {
        localBuiltMs = 0;
      }
    }
    if (!localBuiltMs) {
      try {
        localBuiltMs = fs.statSync(path.join(__dirname, 'main.cjs')).mtimeMs || 0;
      } catch {
        localBuiltMs = Date.now();
      }
    }
    updateAvailable = remoteUpdatedMs > localBuiltMs + 15 * 1000;
  }

  return {
    ...baseResult,
    updateAvailable,
    currentCommit: localCommit ? localCommit.slice(0, 7) : '',
    latestCommit: shortSha,
    latestLabel: shortSha ? `تحديث #${shortSha}` : release.name || 'نسخة جديدة',
    publishedAt: remoteUpdatedAt,
    assetId: remoteAssetId,
  };
}

function formatMb(bytes) {
  return (bytes / (1024 * 1024)).toFixed(1);
}

async function downloadBufferWithProgress(url, maxBytes, timeoutMs, onProgress, externalSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new Error('UPDATE_SKIPPED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Presence-Studio-Updater' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`فشل تحميل التحديث من GitHub (رمز ${resp.status}).`);
    }

    const totalBytes = Number(resp.headers.get('content-length')) || 0;
    if (totalBytes > maxBytes) {
      throw new Error('حجم ملف التحديث يتجاوز الحد المسموح.');
    }

    if (!resp.body || typeof resp.body.getReader !== 'function') {
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length > maxBytes) throw new Error('حجم ملف التحديث يتجاوز الحد المسموح.');
      if (onProgress) onProgress({ percent: 95, loadedBytes: buf.length, totalBytes: buf.length });
      return buf;
    }

    const reader = resp.body.getReader();
    const chunks = [];
    let loadedBytes = 0;
    let lastEmit = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      loadedBytes += chunk.length;
      if (loadedBytes > maxBytes) {
        controller.abort();
        throw new Error('حجم ملف التحديث يتجاوز الحد المسموح.');
      }
      chunks.push(chunk);

      const now = Date.now();
      if (onProgress && now - lastEmit >= 110) {
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(98, Math.round((loadedBytes / totalBytes) * 100)) : 50;
        onProgress({ percent, loadedBytes, totalBytes });
      }
    }

    if (onProgress) {
      onProgress({ percent: 99, loadedBytes, totalBytes: totalBytes || loadedBytes });
    }
    return Buffer.concat(chunks);
  } catch (err) {
    if (externalSignal && externalSignal.aborted) {
      throw new Error('UPDATE_SKIPPED');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

let updateInProgress = false;

async function applyDesktopUpdate(options = {}) {
  const { onProgress, signal } = options;
  const emit = (payload) => {
    if (typeof onProgress === 'function') onProgress(payload);
  };

  if (process.platform !== 'win32') {
    throw new Error('التحديث التلقائي متاح على نظام Windows فقط.');
  }
  if (updateInProgress) {
    throw new Error('عملية التحديث قيد التنفيذ بالفعل.');
  }
  updateInProgress = true;
  try {
    emit({ status: 'جاري الاتصال بـ GitHub...', percent: 4 });
    const release = await fetchLatestGithubRelease(10000);
    if (!release || !Array.isArray(release.assets)) {
      throw new Error('تعذّر الوصول إلى إصدارات GitHub. تأكد من اتصالك بالإنترنت.');
    }

    const bodyStr = typeof release.body === 'string' ? release.body : '';
    const commitMatch = bodyStr.match(/build-commit:\s*([a-f0-9]{7,40})/i);
    const remoteCommit = commitMatch ? commitMatch[1] : '';
    const shortSha = remoteCommit ? remoteCommit.slice(0, 7) : '';
    const releaseLabel = shortSha ? `تحديث #${shortSha}` : 'نسخة جديدة';

    const targetExe = getPortableExeTarget();

    // Case A: Packaged Portable EXE — install into a versioned file in %LOCALAPPDATA%\PresenceStudio,
    // retarget all Windows shortcuts immediately (zero file-lock conflict!), relaunch right away,
    // and sync/clean old copies quietly in the background.
    if (targetExe) {
      const exeAsset = release.assets.find(
        (a) =>
          a &&
          typeof a.name === 'string' &&
          a.name.toLowerCase() === 'presence-studio.exe' &&
          typeof a.browser_download_url === 'string' &&
          a.browser_download_url.startsWith(ALLOWED_RELEASE_PREFIX),
      );
      if (!exeAsset) {
        throw new Error('لم يتم العثور على ملف Presence-Studio.exe في آخر إصدار.');
      }

      const tmpId = crypto.randomBytes(6).toString('hex');
      const versionTag = (shortSha || tmpId).replace(/[^a-zA-Z0-9_-]/g, '');
      const managedDir = getManagedInstallDir();
      const managedExe = path.join(managedDir, `Presence-Studio-${versionTag}.exe`);
      const sameAsRunning = path.resolve(managedExe).toLowerCase() === path.resolve(targetExe).toLowerCase();

      // If this exact version was ALREADY downloaded earlier (e.g., user clicked an old copy in Downloads),
      // skip re-downloading 90+ MB and switch directly to the installed version!
      const alreadyStaged = Boolean(shortSha) && !sameAsRunning && isValidWindowsExe(managedExe);

      if (!alreadyStaged) {
        emit({ label: releaseLabel, status: 'جاري تحميل النسخة الجديدة...', percent: 6 });

        const buf = await downloadBufferWithProgress(
          exeAsset.browser_download_url,
          350 * 1024 * 1024,
          180000,
          ({ percent, loadedBytes, totalBytes }) => {
            emit({
              label: releaseLabel,
              status: 'جاري تحميل التحديث...',
              percent: Math.max(6, Math.min(96, percent)),
              detail:
                totalBytes > 0
                  ? `${formatMb(loadedBytes)} / ${formatMb(totalBytes)} MB`
                  : `${formatMb(loadedBytes)} MB`,
            });
          },
          signal,
        );

        // Verify valid Windows PE binary (MZ magic bytes) and realistic file size
        if (buf.length < 5 * 1024 * 1024 || buf.length > 350 * 1024 * 1024 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
          throw new Error('الملف المحمّل غير مكتمل أو تالف، أعد المحاولة.');
        }

        const partFile = path.join(managedDir, `Presence-Studio-${versionTag}.part-${tmpId}`);
        fs.writeFileSync(partFile, buf);
        try {
          if (fs.existsSync(managedExe)) {
            fs.unlinkSync(managedExe);
          }
          fs.renameSync(partFile, managedExe);
        } catch {
          fs.copyFileSync(partFile, managedExe);
          try {
            fs.unlinkSync(partFile);
          } catch {}
        }
      }

      emit({
        label: releaseLabel,
        status: alreadyStaged
          ? 'النسخة الجديدة جاهزة، جاري تشغيلها الآن...'
          : 'جاري تثبيت التحديث وإعادة التشغيل...',
        percent: 100,
        detail: 'سيُعاد فتح البرنامج تلقائياً الآن',
        installing: true,
      });

      // Immediately retarget Desktop / Start Menu / Auto-launch shortcuts BEFORE exiting
      // so clicking the shortcut always opens the brand-new version immediately.
      updateAllWindowsShortcuts(managedExe);

      const helperScript = path.join(os.tmpdir(), `presence-studio-apply-${tmpId}.ps1`);
      const logFile = path.join(app.getPath('userData'), 'last-update.log');

      const psScript = [
        '$ErrorActionPreference = "SilentlyContinue"',
        '$oldPid = [int]$env:PS_OLD_PID',
        '$newExe = $env:PS_NEW_EXE',
        '$oldExe = $env:PS_OLD_EXE',
        '$managedDir = $env:PS_MANAGED_DIR',
        '$log = $env:PS_LOG_FILE',
        'function Write-Log([string]$msg) {',
        '  if ($log) {',
        '    try { Add-Content -LiteralPath $log -Value ("[" + (Get-Date -Format "s") + "] " + $msg) -Encoding UTF8 } catch {}',
        '  }',
        '}',
        'if ($log) { try { Set-Content -LiteralPath $log -Value ("[" + (Get-Date -Format "s") + "] Updater started -> " + $newExe) -Encoding UTF8 } catch {} }',
        'if ($oldPid -gt 0) {',
        '  try { Wait-Process -Id $oldPid -Timeout 12 -ErrorAction SilentlyContinue } catch {}',
        '}',
        'Start-Sleep -Milliseconds 450',
        'if ($newExe -and (Test-Path -LiteralPath $newExe)) {',
        '  try { Unblock-File -LiteralPath $newExe -ErrorAction SilentlyContinue } catch {}',
        '  $newDir = Split-Path -Parent $newExe',
        '  Remove-Item Env:PORTABLE_EXECUTABLE_* -ErrorAction SilentlyContinue',
        '  Remove-Item Env:PS_OLD_PID, Env:PS_NEW_EXE, Env:PS_OLD_EXE, Env:PS_MANAGED_DIR, Env:PS_LOG_FILE -ErrorAction SilentlyContinue',
        '  try {',
        '    Start-Process -FilePath $newExe -WorkingDirectory $newDir -WindowStyle Normal -ErrorAction Stop',
        '    Write-Log "Relaunched managed EXE immediately: $newExe"',
        '  } catch {',
        '    Write-Log "Start-Process failed, trying explorer.exe fallback"',
        '    try { Start-Process -FilePath "explorer.exe" -ArgumentList @($newExe) } catch {}',
        '  }',
        '}',
        '# Background best-effort sync of the original EXE (e.g., in Downloads) after NSIS wrapper exits',
        'if ($oldExe -and $newExe -and (Test-Path -LiteralPath $newExe) -and (Test-Path -LiteralPath $oldExe)) {',
        '  $oldNorm = [System.IO.Path]::GetFullPath($oldExe).ToLowerInvariant()',
        '  $newNorm = [System.IO.Path]::GetFullPath($newExe).ToLowerInvariant()',
        '  $dirNorm = [System.IO.Path]::GetFullPath($managedDir).ToLowerInvariant()',
        '  if ($oldNorm -ne $newNorm -and -not $oldNorm.StartsWith($dirNorm + "\\")) {',
        '    Start-Sleep -Seconds 3',
        '    for ($i = 0; $i -lt 12; $i++) {',
        '      try {',
        '        Copy-Item -LiteralPath $newExe -Destination $oldExe -Force -ErrorAction Stop',
        '        try { Unblock-File -LiteralPath $oldExe -ErrorAction SilentlyContinue } catch {}',
        '        Write-Log "Synced original EXE on attempt $($i + 1): $oldExe"',
        '        break',
        '      } catch {',
        '        Start-Sleep -Seconds 1',
        '      }',
        '    }',
        '  }',
        '}',
        '# Clean up older versioned binaries inside %LOCALAPPDATA%\\PresenceStudio',
        'if ($managedDir -and (Test-Path -LiteralPath $managedDir)) {',
        '  $newNorm = if ($newExe) { [System.IO.Path]::GetFullPath($newExe).ToLowerInvariant() } else { "" }',
        '  Get-ChildItem -LiteralPath $managedDir -Filter "Presence-Studio-*.exe" -File | ForEach-Object {',
        '    if ($_.FullName.ToLowerInvariant() -ne $newNorm) {',
        '      try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue } catch {}',
        '    }',
        '  }',
        '}',
        'Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue',
      ].join('\r\n');
      fs.writeFileSync(helperScript, psScript, 'utf8');

      // Record installed release state and flush Discord presence before exiting
      writeUpdaterState({
        installedAssetId: String(exeAsset.id || ''),
        installedUpdatedAt: String(exeAsset.updated_at || ''),
        installedCommit: remoteCommit,
        managedExe,
        updatedAt: new Date().toISOString(),
      });
      ipcBridge.clear();

      const child = spawn(
        getWindowsPowerShellPath(),
        ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', helperScript],
        {
          cwd: os.tmpdir(),
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
          env: buildCleanUpdateEnv({
            PS_OLD_PID: String(process.pid),
            PS_NEW_EXE: managedExe,
            PS_OLD_EXE: targetExe,
            PS_MANAGED_DIR: managedDir,
            PS_LOG_FILE: logFile,
          }),
        },
      );
      child.unref();

      return { ok: true, restarting: true };
    }

    // Case B: Unpacked folder (run-desktop.bat) — download Presence-Studio-Update.zip, extract, and relaunch!
    const zipAsset = release.assets.find(
      (a) =>
        a &&
        typeof a.name === 'string' &&
        a.name.toLowerCase() === 'presence-studio-update.zip' &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.startsWith(ALLOWED_RELEASE_PREFIX),
    );
    const exeAssetForId = release.assets.find(
      (a) => a && typeof a.name === 'string' && a.name.toLowerCase() === 'presence-studio.exe',
    );
    if (!zipAsset) {
      throw new Error('لم يتم العثور على حزمة التحديث في آخر إصدار.');
    }

    emit({ label: releaseLabel, status: 'جاري تحميل حزمة التحديث...', percent: 6 });

    const zipBuf = await downloadBufferWithProgress(
      zipAsset.browser_download_url,
      150 * 1024 * 1024,
      120000,
      ({ percent, loadedBytes, totalBytes }) => {
        emit({
          label: releaseLabel,
          status: 'جاري تحميل التحديث...',
          percent: Math.max(6, Math.min(96, percent)),
          detail:
            totalBytes > 0
              ? `${formatMb(loadedBytes)} / ${formatMb(totalBytes)} MB`
              : `${formatMb(loadedBytes)} MB`,
        });
      },
      signal,
    );

    // Verify ZIP signature (PK\x03\x04)
    if (zipBuf.length < 1024 || zipBuf[0] !== 0x50 || zipBuf[1] !== 0x4b) {
      throw new Error('ملف التحديث غير صالح.');
    }

    emit({
      label: releaseLabel,
      status: 'جاري تثبيت التحديث وإعادة التشغيل...',
      percent: 100,
      detail: 'سيُعاد فتح البرنامج تلقائياً الآن',
      installing: true,
    });

    const appRoot = path.resolve(__dirname, '..');
    const tmpId = crypto.randomBytes(6).toString('hex');
    const stagedZip = path.join(os.tmpdir(), `Presence-Studio-update-${tmpId}.zip`);
    const helperScript = path.join(os.tmpdir(), `presence-studio-unzip-${tmpId}.ps1`);
    fs.writeFileSync(stagedZip, zipBuf);

    const psScript = [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$oldPid = [int]$env:PS_OLD_PID',
      '$zipPath = $env:PS_ZIP_PATH',
      '$destDir = $env:PS_DEST_DIR',
      '$exePath = $env:PS_RELAUNCH_EXE',
      'if ($oldPid -gt 0) { Wait-Process -Id $oldPid -Timeout 15 -ErrorAction SilentlyContinue }',
      'Start-Sleep -Milliseconds 1000',
      'Expand-Archive -LiteralPath $zipPath -DestinationPath $destDir -Force',
      'Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue',
      'Start-Process -FilePath $exePath -ArgumentList @($destDir) -WorkingDirectory $destDir -WindowStyle Normal',
      'Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue',
    ].join('\r\n');
    fs.writeFileSync(helperScript, psScript, 'utf8');

    writeUpdaterState({
      installedAssetId: String((exeAssetForId && exeAssetForId.id) || zipAsset.id || ''),
      installedUpdatedAt: String((exeAssetForId && exeAssetForId.updated_at) || zipAsset.updated_at || ''),
      installedCommit: remoteCommit,
      updatedAt: new Date().toISOString(),
    });
    ipcBridge.clear();

    const child = spawn(
      getWindowsPowerShellPath(),
      ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', helperScript],
      {
        cwd: os.tmpdir(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
        env: buildCleanUpdateEnv({
          PS_OLD_PID: String(process.pid),
          PS_ZIP_PATH: stagedZip,
          PS_DEST_DIR: appRoot,
          PS_RELAUNCH_EXE: process.execPath,
        }),
      },
    );
    child.unref();

    return { ok: true, restarting: true };
  } finally {
    updateInProgress = false;
  }
}

async function runVisualUpdateFlow({ label = 'تحديث جديد', allowSkip = true } = {}) {
  const abortController = new AbortController();
  const updaterWin = new BrowserWindow({
    width: 420,
    height: 214,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    center: true,
    show: true,
    alwaysOnTop: true,
    backgroundColor: '#14171E',
    title: 'تحديث Presence Studio',
    icon: getAppIconPngPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload-updater.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const sendProgress = (payload) => {
    if (!updaterWin.isDestroyed()) {
      updaterWin.webContents.send('updater:progress', payload);
    }
  };

  const onSkip = () => {
    if (allowSkip) {
      abortController.abort();
    }
  };
  ipcMain.once('updater:skip', onSkip);

  try {
    await updaterWin.loadFile(path.join(__dirname, 'updater.html'));
    sendProgress({
      label,
      status: 'تم العثور على تحديث جديد، جاري التحميل...',
      percent: 5,
    });

    const result = await applyDesktopUpdate({
      onProgress: sendProgress,
      signal: abortController.signal,
    });

    if (result.ok && result.restarting) {
      await new Promise((r) => setTimeout(r, 550));
    }
    return result;
  } catch (err) {
    if (err && err.message === 'UPDATE_SKIPPED') {
      return { ok: false, skipped: true };
    }
    throw err;
  } finally {
    ipcMain.removeListener('updater:skip', onSkip);
    if (!updaterWin.isDestroyed()) {
      updaterWin.close();
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Electron Window + System Tray Lifecycle
// ---------------------------------------------------------------------------
let mainWindow = null;
let tray = null;
let isQuitting = false;

function createTrayIcon() {
  const iconPath = getAppIconPngPath();
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img.resize({ width: 32, height: 32 });
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5865F2"/><circle cx="16" cy="16" r="6" fill="#FFFFFF"/></svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Presence Studio — نشاط ديسكورد');
  const menu = Menu.buildFromTemplate([
    {
      label: 'فتح Presence Studio',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'إيقاف النشاط الحالي',
      click: () => ipcBridge.clear(),
    },
    { type: 'separator' },
    {
      label: 'إنهاء التطبيق',
      click: () => {
        isQuitting = true;
        ipcBridge.clear();
        ipcBridge.disconnect();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function exitForUpdate() {
  isQuitting = true;
  try {
    ipcBridge.clear();
    ipcBridge.disconnect();
  } catch {}
  try {
    if (tray && !tray.isDestroyed()) tray.destroy();
  } catch {}
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
  } catch {}
  app.exit(0);
}

function openMainWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0E1014',
    title: 'Presence Studio — استوديو نشاط ديسكورد',
    icon: getAppIconPngPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  createTray();
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.on('window-all-closed', (event) => {
  if (!isQuitting) {
    event.preventDefault();
  }
});

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // 1. Automatically create Windows Desktop shortcut on first run (or if .exe moved)
  ensureWindowsDesktopShortcut();

  const distDir = path.resolve(__dirname, '..', 'dist');
  const serverPromise = startEmbeddedServer(distDir);

  // 2. Check GitHub for updates on startup — if found, show green progress bar, download & auto-relaunch!
  if (process.platform === 'win32') {
    try {
      const updateInfo = await checkForDesktopUpdate(4500);
      if (updateInfo && updateInfo.updateAvailable) {
        const result = await runVisualUpdateFlow({
          label: updateInfo.latestLabel || 'تحديث جديد',
          allowSkip: true,
        });
        if (result && result.ok && result.restarting) {
          exitForUpdate();
          return;
        }
      }
    } catch {
      // Offline or update download failed — fall through and open app immediately
    }
  }

  // 3. No update (or skipped/offline) — open main window right away
  const port = await serverPromise;
  openMainWindow(port);
});

ipcMain.handle('desktop:get-auto-launch', () => {
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('desktop:set-auto-launch', (_e, enabled) => {
  const targetExe = getPortableExeTarget();
  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    ...(targetExe ? { path: targetExe } : {}),
  });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('desktop:minimize-to-tray', () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.handle('desktop:quit', () => {
  isQuitting = true;
  ipcBridge.clear();
  ipcBridge.disconnect();
  app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  ipcBridge.clear();
  ipcBridge.disconnect();
});
