@echo off
echo ========================================
echo Ollama Network Access Setup
echo ========================================
echo.
echo This will configure Ollama to be accessible via your IP address
echo.

REM Set environment variable for current user (no admin needed)
setx OLLAMA_HOST "0.0.0.0:11434"

echo.
echo ✓ Environment variable set!
echo.
echo Now we need to restart Ollama...
echo.

REM Kill Ollama processes
taskkill /F /IM ollama.exe /T 2>nul
if %errorlevel% equ 0 (
    echo ✓ Ollama stopped
) else (
    echo ! Ollama was not running
)

echo.
echo Waiting 3 seconds...
timeout /t 3 /nobreak >nul

echo.
echo Starting Ollama...
start "" "C:\Users\%USERNAME%\AppData\Local\Programs\Ollama\ollama app.exe"

echo.
echo Waiting for Ollama to start...
timeout /t 5 /nobreak >nul

echo.
echo ========================================
echo Testing connection...
echo ========================================
curl http://localhost:11434/api/tags

echo.
echo.
echo ========================================
echo Setup Complete!
echo ========================================
echo.
echo Ollama should now be accessible at:
echo   - http://localhost:11434
echo   - http://10.50.20.112:11434
echo.
echo If you still can't connect from other devices,
echo you may need to configure Windows Firewall.
echo.
pause
