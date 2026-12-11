@echo off
setlocal
cd /d "%~dp0"
title Presence Studio - Windows EXE Builder

echo ========================================================
echo   Presence Studio - Build Windows Desktop App (.exe)
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please download and install Node.js LTS from: https://nodejs.org
  echo Then restart this file.
  echo.
  pause
  exit /b 1
)

REM Fix non-public typescript version if cloned directly from AI Studio GitHub repo
node -e "const fs=require('fs'); if(fs.existsSync('package.json')){ const p=JSON.parse(fs.readFileSync('package.json','utf8')); if(p.devDependencies && p.devDependencies.typescript && String(p.devDependencies.typescript).startsWith('^7')){ p.devDependencies.typescript='^5.8.3'; fs.writeFileSync('package.json', JSON.stringify(p,null,2)); } }"

echo [1/2] Installing dependencies (only needed once)...
call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo [ERROR] npm install failed. Check your internet connection and try again.
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo Installing Electron packager...
  call npm install -D --no-save --legacy-peer-deps --no-audit --no-fund electron@^33.2.1 electron-builder@^25.1.8
  if errorlevel 1 (
    echo [ERROR] Failed to install Electron.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Building Presence-Studio.exe ...
call npm run build:exe
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to build Presence-Studio.exe. See the error message above.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   SUCCESS! Presence-Studio.exe is inside the "release" folder.
echo ========================================================
if exist "release" explorer "release"
pause
