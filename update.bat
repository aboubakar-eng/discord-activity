@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Presence Studio - GitHub Auto Updater

echo ========================================================
echo   Presence Studio - Update from GitHub
echo ========================================================
echo.

REM --------------------------------------------------------
REM 1. Load or detect GitHub repository URL
REM --------------------------------------------------------
set "REPO_URL="
if exist "github-repo.txt" (
  set /p REPO_URL=<"github-repo.txt"
)

if not defined REPO_URL if exist ".git" (
  where git >nul 2>&1
  if not errorlevel 1 (
    for /f "delims=" %%i in ('git remote get-url origin 2^>nul') do set "REPO_URL=%%i"
  )
)

if not defined REPO_URL (
  echo Paste your GitHub repository URL once and it will be saved.
  echo Example: https://github.com/username/presence-studio
  echo.
  set /p "REPO_URL=GitHub Repo URL: "
)

if not defined REPO_URL (
  echo [ERROR] No GitHub repository URL was provided.
  pause
  exit /b 1
)

REM Normalize and validate URL safely via PowerShell
for /f "delims=" %%u in ('powershell -NoProfile -Command "$u = $env:REPO_URL.Trim(); $u = $u -replace '\.git$',''; $u = $u.TrimEnd('/'); if ($u -match '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { Write-Output $u }"') do set "CLEAN_URL=%%u"

if not defined CLEAN_URL (
  echo [ERROR] Invalid GitHub URL: "%REPO_URL%"
  echo Expected format: https://github.com/OWNER/REPO
  echo Delete "github-repo.txt" if you want to enter a different URL.
  pause
  exit /b 1
)

> "github-repo.txt" echo %CLEAN_URL%
echo Repository: %CLEAN_URL%
echo.

REM --------------------------------------------------------
REM 2. Gracefully close running app so saved timer flushes
REM --------------------------------------------------------
echo [1/4] Closing running Presence Studio (saving timer)...
taskkill /IM "Presence Studio.exe" >nul 2>&1
taskkill /IM "Presence-Studio.exe" >nul 2>&1
timeout /t 2 /nobreak >nul
taskkill /F /IM "Presence Studio.exe" >nul 2>&1
taskkill /F /IM "Presence-Studio.exe" >nul 2>&1

REM --------------------------------------------------------
REM 3A. If inside a Git clone, pull latest commits directly
REM --------------------------------------------------------
if exist ".git" (
  where git >nul 2>&1
  if not errorlevel 1 (
    echo [2/4] Pulling latest updates via git...
    git checkout -- package.json >nul 2>&1
    git pull
    if errorlevel 1 (
      echo.
      echo [ERROR] git pull failed. Check your connection or GitHub login.
      pause
      exit /b 1
    )
    goto :BUILD_LOCAL
  )
)

REM --------------------------------------------------------
REM 3B. Try instant prebuilt Release download from GitHub
REM --------------------------------------------------------
echo [2/4] Checking GitHub Releases for latest Presence-Studio.exe...
if not exist "release" mkdir "release"

powershell -NoProfile -Command "$ProgressPreference = 'SilentlyContinue'; $url = $env:CLEAN_URL + '/releases/latest/download/Presence-Studio.exe'; try { Invoke-WebRequest -Uri $url -OutFile 'release\Presence-Studio.new.exe' -UseBasicParsing -ErrorAction Stop; exit 0 } catch { exit 1 }"

if not errorlevel 1 (
  move /y "release\Presence-Studio.new.exe" "release\Presence-Studio.exe" >nul
  echo [3/4] Downloaded prebuilt Presence-Studio.exe from GitHub Release!

  REM Also refresh dist/ and electron/ if the update zip is published
  powershell -NoProfile -Command "$ProgressPreference = 'SilentlyContinue'; $url = $env:CLEAN_URL + '/releases/latest/download/Presence-Studio-Update.zip'; try { Invoke-WebRequest -Uri $url -OutFile '_update_dist.zip' -UseBasicParsing -ErrorAction Stop; Expand-Archive -Path '_update_dist.zip' -DestinationPath '.' -Force; Remove-Item '_update_dist.zip' -Force } catch {}"
  goto :LAUNCH_APP
)

REM --------------------------------------------------------
REM 3C. Fallback: download latest source ZIP from main branch
REM --------------------------------------------------------
echo No prebuilt Release found yet. Downloading latest source from GitHub...
powershell -NoProfile -Command "$ProgressPreference = 'SilentlyContinue'; $ok = $false; foreach ($branch in @('main','master')) { try { $zipUrl = $env:CLEAN_URL + '/archive/refs/heads/' + $branch + '.zip'; Invoke-WebRequest -Uri $zipUrl -OutFile '_github_src.zip' -UseBasicParsing -ErrorAction Stop; $ok = $true; break } catch {} }; if (-not $ok) { exit 1 }; if (Test-Path '_github_extract') { Remove-Item '_github_extract' -Recurse -Force }; Expand-Archive -Path '_github_src.zip' -DestinationPath '_github_extract' -Force; $inner = Get-ChildItem '_github_extract' -Directory | Select-Object -First 1; if (-not $inner) { exit 1 }; $items = @('src','electron','public','index.html','vite.config.ts','tsconfig.json','electron-builder.json','package.json','build-exe.bat'); foreach ($item in $items) { $srcPath = Join-Path $inner.FullName $item; if (Test-Path $srcPath) { Copy-Item -Path $srcPath -Destination '.' -Recurse -Force } }; Remove-Item '_github_src.zip' -Force; Remove-Item '_github_extract' -Recurse -Force; exit 0"

if errorlevel 1 (
  echo.
  echo [ERROR] Could not download from %CLEAN_URL%.
  echo If your GitHub repository is PRIVATE, either:
  echo   1. Clone it once using: git clone %CLEAN_URL%.git
  echo      and run update.bat inside the cloned folder, OR
  echo   2. Make the repository Public and let GitHub Actions build the Release.
  echo.
  pause
  exit /b 1
)

:BUILD_LOCAL
echo [3/4] Installing dependencies and rebuilding Presence-Studio.exe...
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is required to rebuild from source: https://nodejs.org
  pause
  exit /b 1
)

REM Ensure package.json uses public npm TypeScript version if needed
node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); if(p.devDependencies && p.devDependencies.typescript && String(p.devDependencies.typescript).startsWith('^7')){ p.devDependencies.typescript='^5.8.3'; fs.writeFileSync('package.json', JSON.stringify(p,null,2)); }"

call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

call npm run build
if errorlevel 1 (
  echo [ERROR] Frontend build failed.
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

call npx electron-builder --config electron-builder.json --win portable
if errorlevel 1 (
  echo [ERROR] Failed to package Presence-Studio.exe.
  pause
  exit /b 1
)

:LAUNCH_APP
echo.
echo ========================================================
echo   [4/4] Update complete! Starting Presence Studio...
echo   (Your saved presets and timer are untouched!)
echo ========================================================
if exist "release\Presence-Studio.exe" (
  start "" "release\Presence-Studio.exe"
) else (
  call npm start
)
timeout /t 3 /nobreak >nul
exit /b 0
