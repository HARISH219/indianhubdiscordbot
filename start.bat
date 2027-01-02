@echo off
title Indian Hub Discord Bot
cd /d "%~dp0"

echo ============================================
echo   Indian Hub Discord Bot - starting...
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [error] Node.js was not found on this PC.
  echo         Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "package.json" (
  echo [error] package.json missing. Make sure this .bat stays in the bot folder.
  pause
  exit /b 1
)

if not exist "node_modules\discord.js" (
  echo First run: installing dependencies, this can take a minute...
  call npm install --no-fund --no-audit
  if errorlevel 1 (
    echo.
    echo [error] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

:run
node bot.js
if errorlevel 1 (
  echo.
  echo [info] Bot stopped with an error. Restarting in 10 seconds...
  timeout /t 10 /nobreak >nul
  goto run
)

echo.
echo [info] Bot shut down cleanly.
pause
