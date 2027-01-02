@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  echo Installing TagRole dependencies...
  call npm install
  if errorlevel 1 goto :error
)

if not exist .env (
  echo.
  echo No .env file found.
  copy /Y .env.example .env >nul
  echo Created .env from .env.example.
  echo Paste your Discord bot token and application ID, save the file, close Notepad, then run start.bat again.
  notepad .env
  goto :end
)

echo Starting TagRole...
call npm start
goto :end

:error
echo.
echo TagRole could not start. Check the error above.

:end
pause
endlocal
