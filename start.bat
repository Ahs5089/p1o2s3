@echo off
REM ── Retail POS & Distribution ERP — Windows launcher ──
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org ^(22.13 or newer^) and run this again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 22.13 or newer is required ^(it includes the built-in SQLite driver^). You have:
  node -v
  pause
  exit /b 1
)
REM Install or refresh packages whenever package-lock.json changes (first run, or after an update).
node -e "const f=require('fs'),h=require('crypto').createHash('sha1').update(f.readFileSync('package-lock.json')).digest('hex');let o='';try{o=f.readFileSync('node_modules/.pos-deps','utf8')}catch{}process.exit(o===h?0:1)"
if errorlevel 1 (
  echo Installing server packages...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 ( echo npm install failed & pause & exit /b 1 )
  node -e "const f=require('fs');f.writeFileSync('node_modules/.pos-deps',require('crypto').createHash('sha1').update(f.readFileSync('package-lock.json')).digest('hex'))"
)
if not exist dist\index.html (
  echo Building the app ^(first run only^)...
  call npm install --no-audit --no-fund && call npm run build
)
REM Already running (for example in another window)? Just open it instead of starting a second copy.
node -e "require('http').get('http://127.0.0.1:4000/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
if not errorlevel 1 (
  echo POS ^& ERP is already running. Opening http://localhost:4000 ...
  start "" http://localhost:4000
  timeout /t 3 /nobreak >nul
  exit /b 0
)
start "" http://localhost:4000
echo Starting POS ^& ERP on http://localhost:4000  ^(close this window to stop^)
node --disable-warning=ExperimentalWarning dist-server/index.js
pause
