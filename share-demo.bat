@echo off
REM ── Share the demo on a temporary public HTTPS link (Cloudflare Quick Tunnel, free, no account) ──
cd /d "%~dp0"
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo cloudflared is not installed. Install it once with this command, then run this file again:
  echo.
  echo     winget install --id Cloudflare.cloudflared
  echo.
  echo Close and reopen this window after installing so Windows can find it.
  pause
  exit /b 1
)
REM The app sits behind Cloudflare, so it must trust the forwarded HTTPS and client-IP headers.
set TRUST_PROXY=1
set "HEALTH=require('http').get('http://127.0.0.1:4000/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
node -e "%HEALTH%"
if errorlevel 1 (
  start "POS ERP server" cmd /k start.bat
) else (
  echo The app is already running. If the shared link has trouble signing in, close the
  echo "POS ERP server" window and run share-demo.bat again so it starts in sharing mode.
)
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
echo.
echo ================================================================
echo  Your public link appears below as https://....trycloudflare.com
echo  Send that link to the client. It works while this window and
echo  the "POS ERP server" window stay open. Close both to stop sharing.
echo ================================================================
echo.
cloudflared tunnel --url http://localhost:4000
pause
