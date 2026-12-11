import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

export interface ValidatedImage {
  ext: '.png' | '.jpg' | '.webp' | '.gif';
  mime: string;
}

export function detectImageType(buf: Buffer): ValidatedImage | null {
  if (buf.length < 12 || buf.length > MAX_IMAGE_BYTES) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }

  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: '.gif', mime: 'image/gif' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }

  return null;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tryUploadCatbox(buf: Buffer, filename: string, mime: string): Promise<string | null> {
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', new Blob([new Uint8Array(buf)], { type: mime }), filename);
  const resp = await fetchWithTimeout('https://catbox.moe/user/api.php', { method: 'POST', body: form });
  if (!resp.ok) return null;
  const text = (await resp.text()).trim();
  return /^https:\/\/files\.catbox\.moe\/[a-zA-Z0-9._-]+$/.test(text) ? text : null;
}

async function tryUploadUguu(buf: Buffer, filename: string, mime: string): Promise<string | null> {
  const form = new FormData();
  form.append('files[]', new Blob([new Uint8Array(buf)], { type: mime }), filename);
  const resp = await fetchWithTimeout('https://uguu.se/upload', { method: 'POST', body: form });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { files?: { url?: string }[] };
  const url = String(data?.files?.[0]?.url || '').trim();
  return /^https:\/\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._/-]+$/.test(url) ? url : null;
}

async function tryUpload0x0(buf: Buffer, filename: string, mime: string): Promise<string | null> {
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
}

async function tryUploadLitterbox(buf: Buffer, filename: string, mime: string): Promise<string | null> {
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
}

async function uploadToPublicCdn(
  buf: Buffer,
  filename: string,
  mime: string,
): Promise<string | null> {
  const providers = [tryUploadCatbox, tryUploadUguu, tryUpload0x0, tryUploadLitterbox];
  for (const upload of providers) {
    try {
      const url = await upload(buf, filename, mime);
      if (url) return url;
    } catch {
      // Try next public CDN provider
    }
  }
  return null;
}

export async function saveUploadedImage(buf: Buffer): Promise<{
  url: string;
  localUrl: string;
  hostedPublicly: boolean;
}> {
  const detected = detectImageType(buf);
  if (!detected) {
    throw new Error('صيغة الصورة غير مدعومة أو الحجم يتجاوز 5 ميغابايت (PNG, JPG, GIF, WebP فقط).');
  }

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `${crypto.randomBytes(12).toString('hex')}${detected.ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Unsafe upload path');
  }

  fs.writeFileSync(targetPath, buf);
  const localUrl = `/api/uploads/${filename}`;

  const publicUrl = await uploadToPublicCdn(buf, filename, detected.mime);
  if (publicUrl) {
    return { url: publicUrl, localUrl, hostedPublicly: true };
  }
  return { url: localUrl, localUrl, hostedPublicly: false };
}

export function resolveUploadedImagePath(filename: string): { filePath: string; mime: string } | null {
  if (!/^[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(filename)) return null;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
    return null;
  }
  const ext = path.extname(filename);
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.jpg'
        ? 'image/jpeg'
        : ext === '.gif'
          ? 'image/gif'
          : 'image/webp';
  return { filePath: targetPath, mime };
}
