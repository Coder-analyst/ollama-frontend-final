@echo off
echo ========================================================
echo   SETTING UP NETWORK ACCESS FOR OLLAMA APP
echo ========================================================

echo.
echo [1/3] Setting OLLAMA_HOST to 0.0.0.0...
setx OLLAMA_HOST "0.0.0.0:11434"
echo   (You will need to restart Ollama for this to take effect)

echo.
echo [2/3] Adding Firewall Rules...
echo   (This might trigger a User Account Control prompt)

:: Open Port 3000 (Frontend)
netsh advfirewall firewall add rule name="OllamaChat Frontend" dir=in action=allow protocol=TCP localport=3000 profile=private,public

:: Open Port 5001 (Backend)
netsh advfirewall firewall add rule name="OllamaChat Backend" dir=in action=allow protocol=TCP localport=5001 profile=private,public

:: Open Port 11434 (Ollama Direct Access)
netsh advfirewall firewall add rule name="Ollama Direct" dir=in action=allow protocol=TCP localport=11434 profile=private,public

echo.
echo [3/3] Configuration Complete!
echo ========================================================
echo.
echo IMPORTANT STEPS TO FINISH:
echo 1. Close the Ollama app from the taskbar (bottom right).
echo 2. Open Ollama again.
echo 3. Restart your terminal and run 'npm run dev' again.
echo.
pause
