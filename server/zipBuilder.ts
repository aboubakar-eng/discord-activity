import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, endRecord]);
}

function toWindowsCrlf(text: string): Buffer {
  return Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'utf8');
}

function collectDirFiles(rootDir: string, relDir: string, out: ZipEntry[]): void {
  const fullDir = path.resolve(rootDir, relDir);
  if (!fullDir.startsWith(rootDir + path.sep) || !fs.existsSync(fullDir)) return;

  for (const item of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (item.name.startsWith('.env')) continue;
    const itemRel = path.posix.join(relDir.replace(/\\/g, '/'), item.name);
    const itemFull = path.resolve(rootDir, itemRel);
    if (!itemFull.startsWith(rootDir + path.sep)) continue;

    if (item.isDirectory()) {
      collectDirFiles(rootDir, itemRel, out);
    } else if (item.isFile()) {
      out.push({
        name: `Presence-Studio/${itemRel}`,
        data: fs.readFileSync(itemFull),
      });
    }
  }
}

export function buildDesktopProjectZip(): Buffer {
  const rootDir = process.cwd();
  const entries: ZipEntry[] = [];

  // Include pre-built dist/ + electron/ so Windows needs ZERO Vite/TypeScript build steps
  collectDirFiles(rootDir, 'dist', entries);
  collectDirFiles(rootDir, 'electron', entries);

  // Include electron-builder.json
  const builderConfigPath = path.resolve(rootDir, 'electron-builder.json');
  if (fs.existsSync(builderConfigPath)) {
    entries.push({
      name: 'Presence-Studio/electron-builder.json',
      data: fs.readFileSync(builderConfigPath),
    });
  }

  // Ultra-clean desktop package.json (ONLY electron + electron-builder on public npm!)
  const desktopPkg = {
    name: 'presence-studio',
    version: '1.0.0',
    private: true,
    description: 'Presence Studio - Discord Rich Presence Desktop App',
    main: 'electron/main.cjs',
    scripts: {
      start: 'electron .',
      'build:exe': 'electron-builder --config electron-builder.json --win portable',
    },
    devDependencies: {
      electron: '^33.2.1',
      'electron-builder': '^25.1.8',
    },
  };

  entries.push({
    name: 'Presence-Studio/package.json',
    data: Buffer.from(JSON.stringify(desktopPkg, null, 2), 'utf8'),
  });

  // 1-click Windows .exe builder with strict CRLF line endings
  const buildBatPath = path.resolve(rootDir, 'build-exe.bat');
  if (fs.existsSync(buildBatPath)) {
    entries.push({
      name: 'Presence-Studio/build-exe.bat',
      data: toWindowsCrlf(fs.readFileSync(buildBatPath, 'utf8')),
    });
  }

  // 1-click GitHub auto-updater with strict CRLF line endings
  const updateBatPath = path.resolve(rootDir, 'update.bat');
  if (fs.existsSync(updateBatPath)) {
    entries.push({
      name: 'Presence-Studio/update.bat',
      data: toWindowsCrlf(fs.readFileSync(updateBatPath, 'utf8')),
    });
  }

  // 1-click instant Desktop launcher (runs Presence Studio directly without waiting for packaging)
  const runDesktopBat = `@echo off
setlocal
cd /d "%~dp0"
title Presence Studio

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Download LTS from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules\\electron" (
  echo Installing Electron runtime (first time only)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Starting Presence Studio...
call npm start
if errorlevel 1 pause
`;

  entries.push({
    name: 'Presence-Studio/run-desktop.bat',
    data: toWindowsCrlf(runDesktopBat),
  });

  return buildZipBuffer(entries);
}

export function getUpdateBatBuffer(): Buffer {
  const updateBatPath = path.resolve(process.cwd(), 'update.bat');
  return toWindowsCrlf(fs.readFileSync(updateBatPath, 'utf8'));
}
