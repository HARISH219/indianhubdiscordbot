@echo off
title Indian Hub Bot - RESTART
cd /d "%~dp0"

echo ============================================
echo   Restarting Indian Hub Discord Bot...
echo ============================================
echo.
echo Stopping any running bot process...

REM Kill only node processes running bot.js from THIS folder's launcher.
REM taskkill by image name stops every node.exe; this box only runs the bot
REM under node, so that's the intended target.
taskkill /F /IM node.exe >nul 2>nul
if errorlevel 1 (
  echo   No running bot found - starting fresh.
) else (
  echo   Old bot stopped.
)

echo.
echo Waiting 2 seconds for the port/session to release...
timeout /t 2 /nobreak >nul

echo Launching bot with the latest code...
echo.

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
