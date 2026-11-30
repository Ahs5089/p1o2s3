@echo off
REM ── Share the demo on a FIXED public HTTPS link with Tailscale Funnel (free) ──
REM The link (https://<pc-name>.<tailnet>.ts.net) stays the same across restarts and network changes.
cd /d "%~dp0"
where tailscale >nul 2>nul
if errorlevel 1 (
  echo Tailscale is not installed. Install it once, sign in, then run this file again:
  echo.
  echo     winget install --id Tailscale.Tailscale
  echo.
  echo After installing, open Tailscale from the Start menu and sign in with Google, Microsoft or GitHub.
  pause
  exit /b 1
)
tailscale status >nul 2>nul
if errorlevel 1 (
  echo Tailscale is installed but not signed in. Signing in now - a browser window will open...
  tailscale up
)

REM Start the app (sharing mode) unless it is already running.
set TRUST_PROXY=1
set "HEALTH=require('http').get('http://127.0.0.1:4000/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
node -e "%HEALTH%"
if errorlevel 1 start "POS ERP server" cmd /k start.bat
echo Waiting for the app to answer on http://localhost:4000 ...
set /a TRIES=0
:wait
node -e "%HEALTH%"
if not errorlevel 1 goto ready
set /a TRIES+=1
if %TRIES% geq 120 (
  echo The app did not start within 2 minutes. Check the "POS ERP server" window for errors.
  pause
  exit /b 1
)
timeout /t 1 /nobreak >nul
goto wait
:ready

REM Publish port 4000 on the internet. --bg keeps it on in the background, even after a restart.
REM The first time, Tailscale may print a link to approve Funnel for your account: open it and click Enable.
tailscale funnel --bg 4000
echo.
echo ================================================================
echo  Your fixed public link is the https://....ts.net address above.
echo  It stays the same every time. Keep the "POS ERP server" window open.
echo  To stop sharing:   tailscale funnel --https=443 off
echo ================================================================
tailscale funnel status
pause
