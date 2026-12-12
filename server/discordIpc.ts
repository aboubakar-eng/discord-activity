import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { ActivityPreset, DiscordUserProfile, RpcStatusResponse } from '../src/types/presence.ts';
import { addPresetAccumulatedSeconds } from './presetStore.ts';

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

function getIpcPaths(): string[] {
  const paths: string[] = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 10; i++) {
      paths.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    }
    return paths;
  }
  const baseDirs = [
    process.env['XDG_RUNTIME_DIR'],
    process.env['TMPDIR'],
    process.env['TMP'],
    process.env['TEMP'],
    '/tmp',
  ].filter((d): d is string => Boolean(d));

  const uniqueDirs = Array.from(new Set(baseDirs));
  for (const dir of uniqueDirs) {
    for (let i = 0; i < 10; i++) {
      paths.push(path.join(dir, `discord-ipc-${i}`));
      paths.push(path.join(dir, 'app', 'com.discordapp.Discord', `discord-ipc-${i}`));
    }
  }
  return paths;
}

function encodeFrame(op: number, payload: unknown): Buffer {
  const json = JSON.stringify(payload);
  const data = Buffer.from(json, 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function isValidDiscordAsset(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('/')) return false;
  return /^https?:\/\//i.test(trimmed) || /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed);
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^https?:\/\/.+/i.test(trimmed) && trimmed.length <= 512;
}

function getLocalMidnightSec(nowMs: number): number {
  const d = new Date(nowMs);
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() / 1000);
}

function buildDiscordActivityPayload(
  preset: ActivityPreset,
  activatedAtMs: number,
  ipcConnectedAtMs: number | null,
  appStartedAtMs: number,
) {
  const activity: Record<string, unknown> = {
    type: preset.activityType,
    instance: false,
  };

  // CustomRP 1.19 Name override (Discord accepts name >= 2 chars in SET_ACTIVITY)
  const customName = preset.appName.trim();
  if (customName.length >= 2) {
    activity['name'] = customName.slice(0, 128);
  }

  const effectiveDetails = preset.details.trim();
  if (effectiveDetails) {
    activity['details'] = effectiveDetails.slice(0, 128);
    if (isSafeHttpUrl(preset.detailsUrl)) {
      activity['details_url'] = preset.detailsUrl!.trim();
    }
  }
  const rawState = preset.state.trim();
  const customEmoji = (preset.partyEmoji || '').trim().slice(0, 8);
  const shouldEmbedCounterInState =
    preset.partyEnabled &&
    preset.partyMax >= 1 &&
    (Boolean(customEmoji) || preset.activityType !== 0);

  if (shouldEmbedCounterInState) {
    const clampedMax = Math.max(1, Math.min(999, Math.floor(preset.partyMax)));
    const clampedSize = Math.max(1, Math.min(clampedMax, Math.floor(preset.partySize)));
    const badge = customEmoji ? `${customEmoji} (${clampedSize}/${clampedMax})` : `(${clampedSize}/${clampedMax})`;
    activity['state'] = (rawState ? `${rawState} ${badge}` : badge).slice(0, 128);
  } else if (rawState) {
    activity['state'] = rawState.slice(0, 128);
  }

  if (activity['state'] && isSafeHttpUrl(preset.stateUrl)) {
    activity['state_url'] = preset.stateUrl!.trim();
  }

  const displayType =
    preset.statusDisplayType === 0 || preset.statusDisplayType === 1 || preset.statusDisplayType === 2
      ? preset.statusDisplayType
      : 0;
  if (displayType === 2 && activity['details']) {
    activity['status_display_type'] = 2;
  } else if (displayType === 1 && activity['state']) {
    activity['status_display_type'] = 1;
  } else {
    activity['status_display_type'] = 0;
  }

  // Timestamps (All CustomRP 1.19 modes + our Cumulative timer)
  if (preset.timestampMode === 'now') {
    activity['timestamps'] = { start: Math.floor(activatedAtMs / 1000) };
  } else if (preset.timestampMode === 'cumulative') {
    const accumSec = Math.max(0, Math.floor(Number(preset.accumulatedSeconds) || 0));
    activity['timestamps'] = { start: Math.floor(activatedAtMs / 1000) - accumSec };
  } else if (preset.timestampMode === 'since_connection') {
    activity['timestamps'] = { start: Math.floor((ipcConnectedAtMs ?? activatedAtMs) / 1000) };
  } else if (preset.timestampMode === 'since_app_start') {
    activity['timestamps'] = { start: Math.floor(appStartedAtMs / 1000) };
  } else if (preset.timestampMode === 'local_time') {
    activity['timestamps'] = { start: getLocalMidnightSec(activatedAtMs) };
  } else if (preset.timestampMode === 'custom_start') {
    const ts: Record<string, number> = {};
    if (preset.customStartIso) {
      const startMs = Date.parse(preset.customStartIso);
      if (!Number.isNaN(startMs)) ts['start'] = Math.floor(startMs / 1000);
    }
    if (preset.customEndEnabled && preset.customEndIso) {
      const endMs = Date.parse(preset.customEndIso);
      if (!Number.isNaN(endMs)) ts['end'] = Math.floor(endMs / 1000);
    }
    if (Object.keys(ts).length > 0) {
      activity['timestamps'] = ts;
    }
  } else if (preset.timestampMode === 'countdown' && preset.customEndIso) {
    const endMs = Date.parse(preset.customEndIso);
    if (!Number.isNaN(endMs)) {
      activity['timestamps'] = {
        start: Math.floor(activatedAtMs / 1000),
        end: Math.floor(endMs / 1000),
      };
    }
  }

  // Assets (Discord ONLY accepts public https:// URLs or Developer Portal asset keys — never local / paths)
  const assets: Record<string, string> = {};
  if (isValidDiscordAsset(preset.largeImage)) {
    assets['large_image'] = preset.largeImage.trim().slice(0, 256);
    if (isSafeHttpUrl(preset.largeUrl)) {
      assets['large_url'] = preset.largeUrl!.trim();
    }
  }
  if (preset.largeText.trim()) {
    assets['large_text'] = preset.largeText.trim().slice(0, 128);
  }
  if (isValidDiscordAsset(preset.smallImage)) {
    assets['small_image'] = preset.smallImage.trim().slice(0, 256);
    if (isSafeHttpUrl(preset.smallUrl)) {
      assets['small_url'] = preset.smallUrl!.trim();
    }
  }
  if (preset.smallText.trim()) {
    assets['small_text'] = preset.smallText.trim().slice(0, 128);
  }
  if (Object.keys(assets).length > 0) {
    activity['assets'] = assets;
  }

  // Native Discord party only renders for Playing (type 0) when no custom emoji is chosen
  if (preset.partyEnabled && preset.partyMax >= 1 && !shouldEmbedCounterInState) {
    const clampedMax = Math.max(1, Math.min(999, Math.floor(preset.partyMax)));
    const clampedSize = Math.max(1, Math.min(clampedMax, Math.floor(preset.partySize)));
    activity['party'] = {
      id: `party_${preset.id.slice(0, 16)}`,
      size: [clampedSize, clampedMax],
    };
  }

  // Buttons (max 2 total: up to 1 user button + 1 fixed brand button)
  const DEFAULT_PROMO_BUTTON = {
    label: 'Click to have your own activity',
    url: 'https://presence-studio-gamma.vercel.app/',
  };
  const customButtons = preset.buttons
    .filter(
      (b) =>
        b.label.trim().length > 0 &&
        /^https?:\/\//i.test(b.url.trim()) &&
        b.url.trim().replace(/\/+$/, '').toLowerCase() !==
          DEFAULT_PROMO_BUTTON.url.replace(/\/+$/, '').toLowerCase(),
    )
    .slice(0, 1)
    .map((b) => ({
      label: b.label.trim().slice(0, 32),
      url: b.url.trim().slice(0, 512),
    }));

  activity['buttons'] = [...customButtons, DEFAULT_PROMO_BUTTON];

  return activity;
}

class LocalDiscordIpcBridge {
  private socket: net.Socket | null = null;
  private connected = false;
  private currentClientId: string | null = null;
  private ipcConnectedAt: number | null = null;
  private readonly appStartedAt = Date.now();
  private ipcUser: DiscordUserProfile | null = null;
  private activePresetId: string | null = null;
  private activePresetMode: string | null = null;
  private activeOwnerKey: string | null = null;
  private activeStartedAt: number | null = null;
  private lastFlushedAt: number | null = null;
  private checkpointTimer: ReturnType<typeof setInterval> | null = null;
  private lastError: string | null = null;
  private rxBuffer: Buffer = Buffer.alloc(0);

  private isLocalRuntime(): boolean {
    const rawAppUrl = process.env['APP_URL'];
    return !rawAppUrl || rawAppUrl === 'MY_APP_URL' || rawAppUrl.includes('localhost');
  }

  public getStatus(): RpcStatusResponse {
    return {
      ipcConnected: this.connected,
      ipcClientId: this.currentClientId,
      ipcConnectedAt: this.ipcConnectedAt,
      appStartedAt: this.appStartedAt,
      ipcUser: this.ipcUser,
      activePresetId: this.activePresetId,
      activeStartedAt: this.activeStartedAt,
      platform: os.platform(),
      lastError: this.lastError,
      isLocalhostRuntime: this.isLocalRuntime(),
    };
  }

  public disconnect(): void {
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // Ignore close errors
      }
      this.socket = null;
    }
    this.connected = false;
    this.currentClientId = null;
    this.ipcConnectedAt = null;
    this.ipcUser = null;
    this.rxBuffer = Buffer.alloc(0);
  }

  private tryConnectSocket(pipePath: string): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(pipePath);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('IPC connection timeout'));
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

  public async connect(clientId: string): Promise<RpcStatusResponse> {
    const trimmedId = clientId.trim();
    if (!/^\d{17,20}$/.test(trimmedId)) {
      this.lastError = 'معرّف التطبيق (Application ID) غير صالح؛ يجب أن يتكون من 17 إلى 20 رقماً.';
      return this.getStatus();
    }

    if (this.connected && this.currentClientId === trimmedId && this.socket) {
      this.lastError = null;
      return this.getStatus();
    }

    this.disconnect();
    const candidates = getIpcPaths();

    for (const candidate of candidates) {
      try {
        const sock = await this.tryConnectSocket(candidate);
        this.socket = sock;
        this.currentClientId = trimmedId;
        this.attachSocketListeners(sock);

        const ready = await this.performHandshake(sock, trimmedId);
        if (ready) {
          this.connected = true;
          this.ipcConnectedAt = Date.now();
          this.lastError = null;
          return this.getStatus();
        }
        this.disconnect();
      } catch {
        // Try next candidate pipe
      }
    }

    this.connected = false;
    this.currentClientId = null;
    this.lastError =
      'لم يتم العثور على تطبيق ديسكورد مفتوحاً على هذا الجهاز. شغّل تطبيق Discord Desktop محلياً ثم أعد المحاولة.';
    return this.getStatus();
  }

  private attachSocketListeners(sock: net.Socket): void {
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
  }

  private performHandshake(sock: net.Socket, clientId: string): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };

      const timer = setTimeout(() => finish(false), 1500);

      sock.on('data', (chunk: Buffer) => {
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
            } catch {
              // Ignore malformed ping
            }
          } else if (op === OP_CLOSE) {
            this.disconnect();
            finish(false);
          } else if (op === OP_FRAME && !settled) {
            try {
              const parsed = JSON.parse(body) as {
                evt?: string;
                data?: {
                  user?: {
                    id?: string;
                    username?: string;
                    global_name?: string | null;
                    avatar?: string | null;
                  };
                };
              };
              if (parsed.evt === 'READY') {
                const u = parsed.data?.user;
                if (u?.id && u?.username) {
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
            } catch {
              // Ignore non-JSON frame
            }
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

  private flushCumulativeProgress(): ActivityPreset | null {
    if (
      this.activePresetMode !== 'cumulative' ||
      !this.activePresetId ||
      !this.activeOwnerKey ||
      !this.lastFlushedAt
    ) {
      return null;
    }
    const now = Date.now();
    const deltaSec = Math.floor((now - this.lastFlushedAt) / 1000);
    if (deltaSec <= 0) return null;
    this.lastFlushedAt = this.lastFlushedAt + deltaSec * 1000;
    return addPresetAccumulatedSeconds(this.activeOwnerKey, this.activePresetId, deltaSec);
  }

  private stopCheckpointTimer(): void {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
  }

  public async activatePreset(
    preset: ActivityPreset,
    ownerKey = 'local-workspace',
  ): Promise<RpcStatusResponse> {
    // Save progress of any previously running cumulative preset before switching
    let savedPrev: ActivityPreset | null = null;
    if (this.activePresetId && this.activePresetId !== preset.id) {
      savedPrev = this.flushCumulativeProgress();
    }
    this.stopCheckpointTimer();

    const now = Date.now();
    this.activePresetId = preset.id;
    this.activePresetMode = preset.timestampMode;
    this.activeOwnerKey = ownerKey;
    this.activeStartedAt = now;
    this.lastFlushedAt = now;

    if (preset.timestampMode === 'cumulative') {
      this.checkpointTimer = setInterval(() => {
        this.flushCumulativeProgress();
      }, 30_000);
    }

    const appId =
      preset.applicationId.trim() ||
      this.currentClientId ||
      process.env['DISCORD_CLIENT_ID'] ||
      '';
    if (/^\d{17,20}$/.test(appId)) {
      if (!this.connected || this.currentClientId !== appId) {
        await this.connect(appId);
      }
    }

    if (this.connected && this.socket) {
      const activity = buildDiscordActivityPayload(
        preset,
        now,
        this.ipcConnectedAt,
        this.appStartedAt,
      );
      const frame = encodeFrame(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: {
          pid: process.pid,
          activity,
        },
        nonce: crypto.randomUUID(),
      });
      try {
        this.socket.write(frame);
        this.lastError = null;
      } catch {
        this.connected = false;
        this.lastError = 'انقطع الاتصال مع تطبيق ديسكورد المحلي أثناء إرسال النشاط.';
      }
    }

    return { ...this.getStatus(), savedPreset: savedPrev };
  }

  public clearActivity(): RpcStatusResponse {
    const savedPreset = this.flushCumulativeProgress();
    this.stopCheckpointTimer();
    this.activePresetId = null;
    this.activePresetMode = null;
    this.activeOwnerKey = null;
    this.activeStartedAt = null;
    this.lastFlushedAt = null;
    if (this.connected && this.socket) {
      const frame = encodeFrame(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: {
          pid: process.pid,
          activity: null,
        },
        nonce: crypto.randomUUID(),
      });
      try {
        this.socket.write(frame);
      } catch {
        this.connected = false;
      }
    }
    return { ...this.getStatus(), savedPreset };
  }
}

const globalIpc = globalThis as typeof globalThis & {
  __discordIpcBridge?: LocalDiscordIpcBridge;
};

export const discordIpc = (globalIpc.__discordIpcBridge ??= new LocalDiscordIpcBridge());
