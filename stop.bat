@echo off
title Indian Hub Bot - STOP
cd /d "%~dp0"

echo ============================================
echo   Stopping Indian Hub Discord Bot...
echo ============================================
echo.

taskkill /F /IM node.exe >nul 2>nul
if errorlevel 1 (
  echo   No running bot found - already offline.
) else (
  echo   Bot stopped. It is now OFFLINE.
)

echo.
echo This window will NOT restart the bot.
echo To bring it back online, run start.bat (or restart.bat).
echo.
pause
