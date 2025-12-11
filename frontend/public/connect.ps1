# Connect Local Ollama to Cloud Frontend
# This script creates a secure tunnel from your local Ollama instance to the cloud interface.

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "   Ollama Cloud Connector (Standard Mode)" -ForegroundColor Cyan
Write-Host "==================================================="
Write-Host ""

# 1. Check for Ollama
Write-Host "Checking for Ollama..." -NoNewline
try {
    $ollamaStatus = Invoke-RestMethod -Uri "http://localhost:11434/api/tags" -ErrorAction Stop
    Write-Host " [OK]" -ForegroundColor Green
} catch {
    Write-Host " [FAILED]" -ForegroundColor Red
    Write-Host "Error: Ollama is not running on port 11434." -ForegroundColor Yellow
    Write-Host "Please start Ollama first (run 'ollama serve' in another terminal)."
    Read-Host "Press Enter to exit..."
    exit
}

# 2. Check/Install ngrok
$ngrokPath = "$env:USERPROFILE\ngrok.exe"
if (-not (Test-Path $ngrokPath)) {
    # Check if in PATH
    $ngrokInPath = Get-Command "ngrok" -ErrorAction SilentlyContinue
    if ($ngrokInPath) {
        $ngrokPath = $ngrokInPath.Source
    } else {
        Write-Host "ngrok not found. Downloading..." -ForegroundColor Yellow
        $zipPath = "$env:TEMP\ngrok.zip"
        Invoke-WebRequest -Uri "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip" -OutFile $zipPath
        Expand-Archive -Path $zipPath -DestinationPath "$env:USERPROFILE" -Force
        $ngrokPath = "$env:USERPROFILE\ngrok.exe"
        Write-Host "ngrok installed to $ngrokPath" -ForegroundColor Green
    }
}

# 3. Start Tunnel
Write-Host "Starting Secure Tunnel..." -ForegroundColor Yellow
try {
    # Kill existing
    Stop-Process -Name "ngrok" -ErrorAction SilentlyContinue
    
    # Start new process in background
    $p = Start-Process -FilePath $ngrokPath -ArgumentList "http 11434 --host-header=localhost:11434" -PassThru -NoNewWindow
    
    # Wait for tunnel (increased to 5s to ensure stability)
    Start-Sleep -Seconds 5
    
    # Get URL
    $tunnels = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels"
    $publicUrl = $tunnels.tunnels[0].public_url
    
    if (-not $publicUrl) { throw "No URL found" }
    
    Write-Host "Tunnel Established: $publicUrl" -ForegroundColor Green
    
    # 4. Launch Browser
    # IMPORTANT: If your Vercel URL changes, update the $VercelUrl variable below.
    $VercelUrl = "https://frontendofolamanew.vercel.app" 
    
    $params = "?ollama=" + $publicUrl
    $finalUrl = $VercelUrl + $params
    
    Write-Host "Opening interface at $VercelUrl..." -ForegroundColor Cyan
    Start-Process $finalUrl
    
    Write-Host ""
    Write-Host "SUCCESS! You can minimize this window, but DO NOT CLOSE IT." -ForegroundColor Green
    Write-Host "Your local Ollama is now connected to the cloud interface."
    
    # Keep script running
    while ($true) { Start-Sleep -Seconds 60 }
    
} catch {
    Write-Host "Failed to start tunnel: $_" -ForegroundColor Red
    Write-Host "Make sure port 4040 is not in use."
    exit
}
