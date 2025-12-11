@echo off
echo ========================================
echo   ngrok Setup for Ollama
echo ========================================
echo.

REM Download ngrok
echo Downloading ngrok...
powershell -Command "Invoke-WebRequest -Uri 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip' -OutFile '%TEMP%\ngrok.zip'"

echo.
echo Extracting ngrok...
powershell -Command "Expand-Archive -Path '%TEMP%\ngrok.zip' -DestinationPath '%USERPROFILE%\ngrok' -Force"

echo.
echo Adding ngrok to PATH...
setx PATH "%PATH%;%USERPROFILE%\ngrok"

echo.
echo Cleaning up...
del "%TEMP%\ngrok.zip"

echo.
echo ========================================
echo   ngrok installed successfully!
echo ========================================
echo.
echo IMPORTANT: Close this terminal and open a NEW one
echo Then run: ngrok http 11434
echo.
pause
