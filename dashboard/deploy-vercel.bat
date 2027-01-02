@echo off
setlocal
cd /d "%~dp0"
title Indian Hub Dashboard - Vercel Deploy

echo ============================================
echo   Indian Hub Dashboard - Vercel Deploy
echo ============================================
echo.

echo [1/3] Checking Vercel login...
call npx.cmd --yes vercel@latest whoami >nul 2>nul
if errorlevel 1 (
  echo No Vercel session found. Your browser will open for one-time login.
  call npx.cmd --yes vercel@latest login
  if errorlevel 1 goto :failed
)

echo.
echo [2/3] Linking this folder to your Vercel project...
if not exist ".vercel\project.json" (
  call npx.cmd --yes vercel@latest link
  if errorlevel 1 goto :failed
) else (
  echo Already linked.
)

echo.
echo [3/3] Publishing production deployment...
call npx.cmd --yes vercel@latest --prod
if errorlevel 1 goto :failed

echo.
echo Deployment complete. Copy the production URL shown above.
echo Set the Discord OAuth redirect to:
echo   https://YOUR-DOMAIN/api/auth/callback/discord
echo.
pause
exit /b 0

:failed
echo.
echo Deployment stopped. Read the error above; no live files were changed.
pause
exit /b 1
