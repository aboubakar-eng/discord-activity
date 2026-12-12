import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getSession,
  isAllowedRequestOrigin,
  isHttpsAppUrl,
  renderOAuthCallbackHtml,
  saveSession,
} from './server/oauthHelpers.ts';
import {
  createUserPreset,
  deleteUserPreset,
  importUserPresets,
  listUserPresets,
  sanitizePresetInput,
  updateUserPreset,
} from './server/presetStore.ts';
import { discordIpc } from './server/discordIpc.ts';
import { buildDesktopProjectZip, getUpdateBatBuffer } from './server/zipBuilder.ts';
import {
  MAX_IMAGE_BYTES,
  resolveUploadedImagePath,
  saveUploadedImage,
} from './server/imageUpload.ts';
import type { DiscordUserProfile } from './src/types/presence.ts';

const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_USER_URL = 'https://discord.com/api/users/@me';
const DISCORD_SCOPE = 'identify';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());

function getCookieOptions(cookiePath: string) {
  const secureMode = isHttpsAppUrl();
  return {
    httpOnly: true,
    secure: secureMode,
    sameSite: (secureMode ? 'none' : 'lax') as 'none' | 'lax',
    path: cookiePath,
  };
}

function getOwnerKey(req: express.Request): string {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  return session ? `discord:${session.user.id}` : 'local-workspace';
}

function requireAllowedOrigin(req: express.Request, res: express.Response): boolean {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'مصدر الطلب غير مصرح به (Origin mismatch).' });
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Discord OAuth 2.0 Routes
// ---------------------------------------------------------------------------

app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['DISCORD_CLIENT_ID']?.trim();
  const clientSecret = process.env['DISCORD_CLIENT_SECRET']?.trim();

  if (!clientId || !clientSecret) {
    res.status(400).json({
      code: 'DISCORD_OAUTH_UNCONFIGURED',
      error:
        'لم يتم إعداد مفاتيح DISCORD_CLIENT_ID و DISCORD_CLIENT_SECRET بعد. أضفها في الإعدادات (Secrets) أو في ملف .env محلياً.',
      redirectUri: getRedirectUri('/auth/callback'),
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...getCookieOptions('/auth/callback'),
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: DISCORD_SCOPE,
    state,
    prompt: 'consent',
  });

  const queryStr = params.toString();
  res.json({
    url: `${DISCORD_AUTHORIZE_URL}?${queryStr}`,
    desktopUrl: `discord://-/oauth2/authorize?${queryStr}`,
  });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, getCookieOptions('/auth/callback'));

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'حالة التحقق من OAuth غير صالحة'));
    return;
  }

  try {
    const tokenResp = await fetch(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env['DISCORD_CLIENT_ID'] || '',
        client_secret: process.env['DISCORD_CLIENT_SECRET'] || '',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const userResp = await fetch(DISCORD_USER_URL, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
      },
    });

    const discordUser = (await userResp.json()) as {
      id?: string;
      username?: string;
      global_name?: string | null;
      avatar?: string | null;
      banner_color?: string | null;
    };

    if (!userResp.ok || !discordUser.id || !discordUser.username) {
      throw new Error('Failed to fetch Discord user profile');
    }

    const avatarUrl = discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.${
          discordUser.avatar.startsWith('a_') ? 'gif' : 'png'
        }?size=256`
      : null;

    const profile: DiscordUserProfile = {
      id: discordUser.id,
      username: discordUser.username,
      globalName: discordUser.global_name || discordUser.username,
      avatarUrl,
      bannerColor:
        discordUser.banner_color && /^#[0-9a-fA-F]{6}$/.test(discordUser.banner_color)
          ? discordUser.banner_color
          : '#5865F2',
      authenticated: true,
    };

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSession(sessionId, tokenData.access_token, profile);

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...getCookieOptions('/'),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'فشل تبادل رمز التحقق مع خوادم ديسكورد'));
  }
});

app.get('/api/auth/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  const ipcStatus = discordIpc.getStatus();
  const activeUser = session?.user ?? ipcStatus.ipcUser ?? null;
  const configured = Boolean(
    process.env['DISCORD_CLIENT_ID']?.trim() && process.env['DISCORD_CLIENT_SECRET']?.trim(),
  );

  res.json({
    connected: Boolean(activeUser),
    oauthConfigured: configured,
    defaultApplicationId: process.env['DISCORD_CLIENT_ID']?.trim() || '',
    redirectUri: getRedirectUri('/auth/callback'),
    user: activeUser,
  });
});

app.post('/api/auth/desktop-authorize', async (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const code = typeof body['code'] === 'string' ? body['code'].trim() : '';
  const clientId = typeof body['clientId'] === 'string' ? body['clientId'].trim() : '';

  const envClientId = process.env['DISCORD_CLIENT_ID']?.trim();
  const envClientSecret = process.env['DISCORD_CLIENT_SECRET']?.trim();

  if (!code || !envClientId || !envClientSecret || clientId !== envClientId) {
    // Secrets aren't configured or clientId differs; client can still proceed with local IPC/desktop state
    res.json({ sessionCreated: false });
    return;
  }

  try {
    const tokenResp = await fetch(DISCORD_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: envClientId,
        client_secret: envClientSecret,
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as { access_token?: string };
    if (!tokenResp.ok || !tokenData.access_token) {
      res.json({ sessionCreated: false });
      return;
    }

    const userResp = await fetch(DISCORD_USER_URL, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
      },
    });
    const discordUser = (await userResp.json()) as {
      id?: string;
      username?: string;
      global_name?: string | null;
      avatar?: string | null;
      banner_color?: string | null;
    };

    if (!userResp.ok || !discordUser.id || !discordUser.username) {
      res.json({ sessionCreated: false });
      return;
    }

    const avatarUrl = discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.${
          discordUser.avatar.startsWith('a_') ? 'gif' : 'png'
        }?size=256`
      : null;

    const profile: DiscordUserProfile = {
      id: discordUser.id,
      username: discordUser.username,
      globalName: discordUser.global_name || discordUser.username,
      avatarUrl,
      bannerColor:
        discordUser.banner_color && /^#[0-9a-fA-F]{6}$/.test(discordUser.banner_color)
          ? discordUser.banner_color
          : '#5865F2',
      authenticated: true,
      source: 'oauth',
    };

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSession(sessionId, tokenData.access_token, profile);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...getCookieOptions('/'),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.json({ sessionCreated: true, user: profile });
  } catch {
    res.json({ sessionCreated: false });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  discordIpc.disconnect();
  res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions('/'));
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Presets CRUD Routes (persisted locally on server in data/presets.json)
// ---------------------------------------------------------------------------

app.get('/api/presets', (req, res) => {
  const ownerKey = getOwnerKey(req);
  const presets = listUserPresets(ownerKey);
  res.json({ presets });
});

app.post('/api/presets', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const ownerKey = getOwnerKey(req);
  const created = createUserPreset(ownerKey, req.body);
  res.status(201).json({ preset: created });
});

app.post('/api/presets/import', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const ownerKey = getOwnerKey(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const rawList = Array.isArray(body['presets']) ? body['presets'] : [];
  if (rawList.length === 0) {
    res.status(400).json({ error: 'الملف لا يحتوي على قوالب صالحة للاستيراد.' });
    return;
  }
  const mode = body['mode'] === 'replace' ? 'replace' : 'merge';
  const result = importUserPresets(ownerKey, rawList, mode);
  if (result.importedCount === 0) {
    res.status(400).json({ error: 'لم يتم العثور على قوالب صالحة داخل الملف.' });
    return;
  }
  res.json(result);
});

app.put('/api/presets/:id', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const ownerKey = getOwnerKey(req);
  const presetId = String(req.params['id'] || '').slice(0, 64);
  const updated = updateUserPreset(ownerKey, presetId, req.body);
  if (!updated) {
    res.status(404).json({ error: 'القالب غير موجود.' });
    return;
  }
  res.json({ preset: updated });
});

app.delete('/api/presets/:id', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const ownerKey = getOwnerKey(req);
  const presetId = String(req.params['id'] || '').slice(0, 64);
  const deleted = deleteUserPreset(ownerKey, presetId);
  if (!deleted) {
    res.status(404).json({ error: 'القالب غير موجود.' });
    return;
  }
  const rpcStatus = discordIpc.getStatus();
  if (rpcStatus.activePresetId === presetId) {
    discordIpc.clearActivity();
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Local Discord Desktop IPC RPC Bridge Routes
// ---------------------------------------------------------------------------

app.get('/api/rpc/status', (_req, res) => {
  res.json(discordIpc.getStatus());
});

app.post('/api/rpc/connect', async (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const clientId =
    typeof body['applicationId'] === 'string' && body['applicationId'].trim()
      ? body['applicationId'].trim()
      : process.env['DISCORD_CLIENT_ID']?.trim() || '';
  const status = await discordIpc.connect(clientId);
  res.json(status);
});

app.post('/api/rpc/activity', async (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const ownerKey = getOwnerKey(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const existingId = typeof body['id'] === 'string' ? body['id'].slice(0, 64) : undefined;
  const preset = sanitizePresetInput(body, existingId);
  const status = await discordIpc.activatePreset(preset, ownerKey);
  res.json(status);
});

app.post('/api/rpc/clear', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  const status = discordIpc.clearActivity();
  res.json(status);
});

app.get('/api/rpc/app-info/:appId', async (req, res) => {
  const appId = String(req.params['appId'] || '').trim();
  if (!/^\d{17,20}$/.test(appId)) {
    res.status(400).json({ error: 'معرّف التطبيق غير صالح.' });
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`https://discord.com/api/v10/applications/${appId}/rpc`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      res.status(404).json({ error: 'لم يتم العثور على تطبيق بهذا المعرّف.' });
      return;
    }
    const info = (await resp.json()) as { name?: string };
    res.json({
      id: appId,
      name: typeof info.name === 'string' ? info.name : '',
    });
  } catch {
    res.status(502).json({ error: 'تعذّر جلب اسم التطبيق من ديسكورد.' });
  } finally {
    clearTimeout(timer);
  }
});

app.get('/api/rpc/app-assets/:appId', async (req, res) => {
  const appId = String(req.params['appId'] || '').trim();
  if (!/^\d{17,20}$/.test(appId)) {
    res.status(400).json({ assets: [] });
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`https://discord.com/api/v10/oauth2/applications/${appId}/assets`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      res.json({ assets: [] });
      return;
    }
    const list = (await resp.json()) as Array<{ id?: string; name?: string }>;
    const assets = Array.isArray(list)
      ? list
          .filter((a) => a && typeof a.name === 'string')
          .map((a) => ({ id: String(a.id || ''), name: String(a.name) }))
      : [];
    res.json({ assets });
  } catch {
    res.json({ assets: [] });
  } finally {
    clearTimeout(timer);
  }
});

app.post(
  '/api/upload-image',
  express.raw({
    type: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/octet-stream'],
    limit: MAX_IMAGE_BYTES,
  }),
  async (req, res) => {
    if (!requireAllowedOrigin(req, res)) return;
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'لم يتم استلام ملف صورة صالح.' });
      return;
    }
    try {
      const result = await saveUploadedImage(req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذّر رفع الصورة.',
      });
    }
  },
);

app.get('/api/uploads/:filename', (req, res) => {
  const filename = String(req.params['filename'] || '');
  const resolved = resolveUploadedImagePath(filename);
  if (!resolved) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', resolved.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved.filePath);
});

// ---------------------------------------------------------------------------
// Windows Desktop (.exe) Package Download
// ---------------------------------------------------------------------------

app.get('/api/desktop/bundle.zip', (_req, res) => {
  try {
    const zipBuffer = buildDesktopProjectZip();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Presence-Studio-Windows.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    console.error('Desktop bundle generation failed:', err);
    res.status(500).json({ error: 'تعذّر تجهيز حزمة سطح المكتب.' });
  }
});

app.get('/api/desktop/update.bat', (_req, res) => {
  try {
    const batBuffer = getUpdateBatBuffer();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="update.bat"');
    res.setHeader('Content-Length', String(batBuffer.length));
    res.send(batBuffer);
  } catch (err) {
    console.error('Update script download failed:', err);
    res.status(500).json({ error: 'تعذّر تجهيز ملف التحديث.' });
  }
});

app.get('/api/app/update-check', (_req, res) => {
  res.json({
    updateAvailable: false,
    canSelfUpdate: false,
    isDesktopApp: false,
    currentCommit: '',
    latestCommit: '',
    latestLabel: '',
    publishedAt: '',
    assetId: null,
    releaseUrl: 'https://github.com/aboubakar-eng/discord-activity/releases/latest',
  });
});

app.post('/api/app/apply-update', (req, res) => {
  if (!requireAllowedOrigin(req, res)) return;
  res.status(400).json({
    ok: false,
    error: 'التحديث التلقائي بضغطة زر يعمل من داخل تطبيق Windows (.exe).',
  });
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Serving
// ---------------------------------------------------------------------------

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Presence Studio server listening on http://localhost:${port}`);
  });
}

startServer();
