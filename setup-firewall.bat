@echo off
echo ========================================
echo Windows Firewall Configuration
echo ========================================
echo.
echo This will allow Ollama port 11434 through Windows Firewall
echo.
echo NOTE: This requires Administrator privileges
echo       Right-click this file and select "Run as administrator"
echo.
pause

REM Check for admin rights
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo.
    echo ERROR: This script must be run as Administrator!
    echo.
    echo Right-click this file and select "Run as administrator"
    echo.
    pause
    exit /b 1
)

echo.
echo Adding firewall rule for Ollama...
netsh advfirewall firewall add rule name="Ollama Network Access" dir=in action=allow protocol=TCP localport=11434

if %errorlevel% equ 0 (
    echo.
    echo ✓ Firewall rule added successfully!
    echo.
    echo Ollama port 11434 is now open for network access
) else (
    echo.
    echo ! Failed to add firewall rule
    echo.
)

echo.
echo ========================================
echo Done!
echo ========================================
pause
