# Ollama Chat UI (Vercel + Local Ollama)

A premium, secure chat interface for your local Ollama models, accessible from anywhere via Vercel.

## 🚀 Features
- **Cloud-Accessible**: Host the UI on Vercel, connect to your home PC's Ollama.
- **Secure Tunneling**: Uses `ngrok` to securely bridge Vercel to localhost.
- **Multi-Modal**: Supports Text, Files (.pdf, .docx, .txt), and URLs.
- **Voice Input**: Speech-to-text supported.
- **Audit Logs**: Track every prompt and response.

## 🛠️ Setup Guide

### 1. Deploy to Vercel
1. Fork/Clone this repository.
2. Import it into Vercel.
3. Keep all default settings (Root directory is project root).
   - Build Command: `cd frontend && npm install && npm run build`
   - Output Directory: `frontend/dist`

### 2. Connect Your Local Ollama
Since Vercel is on the cloud, it cannot see your `localhost` directly. You need to bridge them.

1. **Install Ollama**: Make sure Ollama is running on your computer (`ollama serve`).
2. **Open Your Vercel Site**: Go to `https://your-project.vercel.app`.
3. **Copy the Connect Command**:
   - In the app, you'll see a "Setup Needed" or "Disconnected" status.
   - Click the **Settings** (gear icon) or the **Copy** button in the banner.
   - It will look like: `irm https://your-project.vercel.app/connect.ps1 | iex`
4. **Run in PowerShell**:
   - Open PowerShell on your computer.
   - Paste the command and hit Enter.
   - **What happens?**
     - It downloads `ngrok` (if missing).
     - It starts a secure tunnel to your Ollama port (11434).
     - It **re-opens** your Vercel site with a special "magic link".
5. **Success!** The app should now say "Connected".

## 🐛 Troubleshooting

### "Vercel cannot connect to localhost"
This is normal. You haven't run the connection script yet. The cloud server cannot reach your private `localhost` without the tunnel created by the script.

### "Mixed Content" or "Network Error"
This means you are trying to connect `https://` (Vercel) to `http://` (Localhost) directly. This is blocked by browsers. Use the Connect Script to create an `https` tunnel.

### "Ollama connection failed"
- Ensure Ollama is running (`ollama serve`).
- Ensure no firewall is blocking port 11434.
- If the script fails, try manually running ngrok: `ngrok http 11434 --host-header=localhost:11434`. Then copy the `https` URL into the App's settings manually.

## 📦 Project Structure
- `frontend/`: React + Vite + TailwindCSS application.
- `backend/`: Express server (runs as Serverless Function on Vercel) to handle proxying and file processing.
- `api/`: Vercel entry point for the backend.