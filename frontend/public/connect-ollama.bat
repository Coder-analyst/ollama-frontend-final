@echo off
setlocal
title Ollama Cloud Connector - Automatic Setup

echo ===================================================
echo   Ollama Cloud Connector (Magic Link)
echo ===================================================
echo.

REM 1. Check if Ollama is running
curl -s http://localhost:11434/api/tags >nul
if %errorlevel% neq 0 (
    echo [ERROR] Ollama is NOT running!
    echo Please start Ollama first (run 'ollama serve' in another terminal).
    echo.
    pause
    exit /b
)
echo [OK] Ollama is running.

REM 2. Check for ngrok (Download if missing)
where ngrok >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] ngrok not found. Downloading...
    powershell -Command "Invoke-WebRequest -Uri 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip' -OutFile '%TEMP%\ngrok.zip'"
    powershell -Command "Expand-Archive -Path '%TEMP%\ngrok.zip' -DestinationPath '.' -Force"
    echo [OK] ngrok ready.
)

echo.
echo ===================================================
echo   INITIALIZING CONNECTION...
echo ===================================================
echo.

REM 3. Kill existing ngrok to ensure fresh state
taskkill /IM ngrok.exe /F >nul 2>nul

REM 4. Start ngrok in background
if exist "ngrok.exe" (
    start /B .\ngrok.exe http 11434 --host-header="localhost:11434" >nul
) else (
    start /B ngrok http 11434 --host-header="localhost:11434" >nul
)

echo Waiting for tunnel to establish...
timeout /t 5 /nobreak >nul

REM 5. Get Public URL and Open Browser
echo.
echo [SUCCESS] Opening your secure interface...
powershell -Command "$url = (Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels').tunnels[0].public_url; Write-Host 'Detected URL: ' $url; Start-Process 'https://frontendofolamanew.vercel.app?ollama=' + $url"

echo.
echo ===================================================
echo   CONNECTED!
echo   You can minimize this window, but DO NOT CLOSE IT.
echo ===================================================
echo.
pause
