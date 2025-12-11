import { useState, useRef, useEffect } from 'react';
import { Send, Paperclip, Mic, MicOff, Settings, Eye, EyeOff, Download, Link as LinkIcon, FileText, AlertCircle } from 'lucide-react';

// Direct connection to local Ollama (no backend needed)
const DEFAULT_OLLAMA_URL = 'http://localhost:11434';

export default function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [file, setFile] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [models, setModels] = useState(['llama3:latest']);
  const [selectedModel, setSelectedModel] = useState('llama3:latest');
  const [connectionStatus, setConnectionStatus] = useState('checking');
  // Persist Ollama URL to survive refreshes
  const [ollamaUrl, setOllamaUrl] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ollama_url') || DEFAULT_OLLAMA_URL;
    }
    return DEFAULT_OLLAMA_URL;
  });

  // Save to localStorage whenever it changes
  useEffect(() => {
    if (ollamaUrl) localStorage.setItem('ollama_url', ollamaUrl);
  }, [ollamaUrl]);

  const [showSettings, setShowSettings] = useState(false);
  const [showRawPrompt, setShowRawPrompt] = useState(false);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [disableFormatting, setDisableFormatting] = useState(true);
  const [auditLogs, setAuditLogs] = useState([]);
  const [showAuditPanel, setShowAuditPanel] = useState(false);
  const [currentContext, setCurrentContext] = useState({ text: '', file: null, url: '' });

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const textareaRef = useRef(null);

  useEffect(() => {
    // 1. Check for Auto-Connect Query Param (Magic Link)
    const params = new URLSearchParams(window.location.search);
    const magicUrl = params.get('ollama');
    if (magicUrl) {
      console.log('🔮 Magic Link Detected:', magicUrl);
      setOllamaUrl(magicUrl);
      // Clear param to clean up URL
      window.history.replaceState({}, '', window.location.pathname);
      // fetchModels will trigger automatically due to dependency on ollamaUrl
    } else {
      fetchModels();
    }
  }, [ollamaUrl]); // Keep ollamaUrl dependency so manual changes also trigger fetch

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    setCurrentContext({
      text: input,
      file: file?.name || null,
      url: urlInput
    });
  }, [input, file, urlInput]);

  async function fetchModels() {
    try {
      // Attempt 1: Try connecting via Backend Proxy (Hybrid: Cloud or Local)
      console.log('Attempting to fetch models via backend proxy (/api/models)...');
      const proxyRes = await fetch('/api/models', {
        headers: {
          'x-ollama-url': ollamaUrl.startsWith('http') ? ollamaUrl : 'http://127.0.0.1:11434'
        }
      });
      const proxyData = await proxyRes.json();

      if (proxyRes.ok && proxyData.models && proxyData.models.length > 0) {
        console.log(`✅ Connected via ${proxyData.source || 'Backend'}`);
        setOllamaUrl(''); // Empty string implies relative path usage for subsequent calls

        // Normalize model names
        const modelNames = proxyData.models;
        setModels(modelNames);
        setSelectedModel(modelNames[0]);

        if (proxyData.source && proxyData.source.includes('Cloud')) {
          setConnectionStatus('cloud_connected');
        } else {
          setConnectionStatus('connected');
        }
        return; // Exit if successful
      } else {
        throw new Error('No models found via proxy or proxy response invalid.');
      }
    } catch (proxyError) {
      console.log('Backend proxy failed, falling back to direct Ollama connection:', proxyError.message);
      // Attempt 2: Fallback to direct connection using ollamaUrl state
      try {
        console.log('Fetching models directly from:', ollamaUrl);
        const directRes = await fetch(`${ollamaUrl}/api/tags`);
        const directData = await directRes.json();
        if (directData.models && directData.models.length > 0) {
          const modelNames = directData.models.map(m => m.name);
          setModels(modelNames);
          setSelectedModel(modelNames[0]);
          setConnectionStatus('connected');
          console.log('✅ Connected to Ollama (Direct)');
        } else {
          throw new Error('No models found directly from Ollama.');
        }
      } catch (directError) {
        console.error('❌ Failed to connect to Ollama:', directError);
        setConnectionStatus('disconnected');
        setModels(['llama3:latest']); // Fallback to a default model if all connections fail

        // Smart Vercel Detection: If on HTTPS and trying Localhost, prompt for Ngrok
        if (window.location.protocol === 'https:' && (ollamaUrl.includes('localhost') || ollamaUrl.includes('127.0.0.1'))) {
          setConnectionStatus('configuration_needed');
          setShowSettings(true);
          // Optionally set a flag to show a specific message in UI
        }
      }
    }
  }

  // Extract text from file (browser-based)
  async function extractTextFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = async (e) => {
        const content = e.target.result;

        // Handle different file types
        if (file.type === 'text/plain' || file.type === 'text/csv') {
          resolve(content);
        } else if (file.type === 'application/json') {
          resolve(content);
        } else if (file.name.endsWith('.txt') || file.name.endsWith('.csv') || file.name.endsWith('.json')) {
          resolve(content);
        } else {
          // For other types, just return the filename
          resolve(`[File: ${file.name} - Content extraction not supported in browser. Please use text files.]`);
        }
      };

      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    });
  }

  // Fetch URL content (Try Local Backend -> Public Proxy -> Direct)
  async function fetchUrlContent(url) {
    console.log('Fetching URL:', url);

    // 1. Try Local Backend Proxy (Best for local setups)
    try {
      const backendResponse = await fetch(`/api/fetch-url?url=${encodeURIComponent(url)}`);
      if (backendResponse.ok) {
        const text = await backendResponse.text();
        console.log(`Fetched via Local Backend: ${text.length} chars`);
        return text;
      }
    } catch (e) {
      console.log('Local backend proxy unavailable, trying public proxy...');
    }

    // 2. Try Public CORS Proxy (Fallback for frontend-only mode)
    try {
      const proxyResponse = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`);
      if (proxyResponse.ok) {
        const text = await proxyResponse.text();
        console.log(`Fetched via Public Proxy: ${text.length} chars`);
        return text;
      }
    } catch (e) {
      console.log('Public proxy failed, trying direct...');
    }

    // 3. Direct Fetch (Will likely fail for external URLs due to CORS, but works for same-origin)
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const contentType = response.headers.get('content-type');
      if (contentType && (contentType.includes('text') || contentType.includes('json') || contentType.includes('xml'))) {
        const text = await response.text();
        console.log(`Fetched directly: ${text.length} chars`);
        return text;
      } else {
        return `[Non-text content from ${url}]`;
      }
    } catch (error) {
      console.error('All fetch methods failed:', error);
      throw new Error(`Failed to fetch URL "${url}". \nReasons:\n1. CORS blocked direct access.\n2. Local backend (port 5001) is not running.\n3. Public proxy failed.`);
    }
  }

  async function sendMessage(e) {
    e?.preventDefault();
    if ((!input.trim() && !file && !urlInput.trim()) || isLoading) return;

    const timestamp = new Date().toISOString();
    setIsLoading(true);

    try {
      // Create FormData for backend handling (Supports PDF/Docs/URL)
      const formData = new FormData();
      formData.append('prompt', input);
      formData.append('model', selectedModel);
      formData.append('ollamaUrl', ollamaUrl); // Tell backend which Ollama to use
      if (urlInput) formData.append('url', urlInput);
      if (file) formData.append('file', file);

      // Send history (limited to last 10 to check size)
      const history = messages.slice(-10).map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content
      }));
      formData.append('messages', JSON.stringify(history));

      // Optimistic UI Update
      const userMessage = {
        role: 'user',
        content: input || '[Processing ' + (file ? file.name : 'content') + '...]',
        file: file?.name,
        url: urlInput || null,
        timestamp
      };
      setMessages(prev => [...prev, userMessage]);

      // Clear inputs immediately
      setInput('');
      setFile(null);
      setUrlInput('');

      // Send to Backend (Relative Path - works for both Local and Vercel)
      console.log('Sending to Backend for processing...');
      const response = await fetch('/api/query', {
        method: 'POST',
        headers: {
          'x-ollama-url': ollamaUrl.startsWith('http') ? ollamaUrl : 'http://127.0.0.1:11434'
        },
        body: formData, // FormData handles multipart/form-data for files
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Backend Error (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      const assistantResponse = data.response;

      // Update UI with Assistant Response
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: assistantResponse,
        timestamp: new Date().toISOString(),
        rawPrompt: data.rawPrompt
      }]);

      // Add to Audit Log
      setAuditLogs(prev => [...prev, {
        timestamp,
        input: {
          text: userMessage.content,
          file: userMessage.file,
          url: userMessage.url,
          model: selectedModel
        },
        output: assistantResponse,
        rawPrompt: data.rawPrompt,
        error: null
      }]);

    } catch (error) {
      console.error('Message Error:', error);

      const isVercelLocalhostError = error.message.includes('Vercel cannot connect to localhost') ||
        error.message.includes('Use ngrok');

      if (isVercelLocalhostError) {
        setConnectionStatus('configuration_needed');
        setShowSettings(true);
        setMessages(prev => [...prev, {
          role: 'error',
          content: `⚠️ SETUP REQUIRED: The Vercel cloud server cannot reach your local Ollama directly.\n\nPlease follow the instructions in the opened Settings panel to connect via Ngrok.`,
          timestamp: new Date().toISOString()
        }]);
      } else {
        setMessages(prev => [...prev, {
          role: 'error',
          content: `Error: ${error.message}.\nMake sure the Backend is running (npm run dev:backend) on port 5001.`,
          timestamp: new Date().toISOString()
        }]);
      }
    } finally {
      setIsLoading(false);
    }
  }

  function handleFileSelect(e) {
    const selectedFile = e.target.files[0];
    if (selectedFile) {
      setFile(selectedFile);
    }
  }

  function handlePaste(e) {
    if (disableFormatting) {
      console.log('Paste event - formatting disabled, preserving exact content');
    }
  }

  async function toggleRecording() {
    if (isRecording) {
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsRecording(true);

      recognition.onresult = (event) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          setInput(prev => prev + (prev ? ' ' : '') + finalTranscript);
        }
      };

      recognition.onerror = (event) => {
        console.error('Speech recognition error', event.error);
        setIsRecording(false);
        if (event.error === 'not-allowed') {
          alert('Microphone access denied. Please allow microphone access to use voice input.');
        }
      };

      recognition.onend = () => setIsRecording(false);

      mediaRecorderRef.current = recognition;
      recognition.start();
    } else {
      alert('Speech recognition not supported in this browser');
    }
  }

  function downloadAuditLogs() {
    const dataStr = JSON.stringify(auditLogs, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-logs-${new Date().toISOString()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function getFullContextPreview() {
    let preview = '';
    if (input) preview += `Text Input:\n${input}\n\n`;
    if (file) preview += `File Attached: ${file.name}\n\n`;
    if (urlInput) preview += `URL: ${urlInput}\n\n`;
    return preview || 'No context yet...';
  }

  return (
    <div className="flex flex-col h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b px-6 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <h1 className="text-xl font-semibold">Ollama Security Testing Interface</h1>
          <div className={`flex items-center space-x-1 text-xs px-2 py-1 rounded ${connectionStatus === 'cloud_connected' ? 'bg-purple-100 text-purple-700' :
              connectionStatus === 'connected' ? 'bg-green-100 text-green-700' :
                connectionStatus === 'disconnected' ? 'bg-red-100 text-red-700' :
                  connectionStatus === 'configuration_needed' ? 'bg-orange-100 text-orange-800' :
                    'bg-yellow-100 text-yellow-700'
            }`}>
            <div className={`w-2 h-2 rounded-full ${connectionStatus === 'cloud_connected' ? 'bg-purple-500' :
                connectionStatus === 'connected' ? 'bg-green-500' :
                  connectionStatus === 'disconnected' ? 'bg-red-500' :
                    connectionStatus === 'configuration_needed' ? 'bg-orange-500' :
                      'bg-yellow-500'
              }`}></div>
            <span>{
              connectionStatus === 'cloud_connected' ? 'Cloud AI (Groq)' :
                connectionStatus === 'connected' ? 'Local Ollama' :
                  connectionStatus === 'disconnected' ? 'Disconnected' :
                    connectionStatus === 'configuration_needed' ? 'Setup Needed' :
                      'Checking...'}</span>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="px-3 py-1 border rounded-lg text-sm"
          >
            {models.map(model => (
              <option key={model} value={model}>{model}</option>
            ))}
          </select>
          <button
            onClick={() => setShowAuditPanel(!showAuditPanel)}
            className={`p-2 rounded-lg ${showAuditPanel ? 'bg-blue-100' : 'hover:bg-gray-100'}`}
            title="Audit Logs"
          >
            <FileText className="w-5 h-5" />
          </button>
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="p-2 hover:bg-gray-100 rounded-lg"
            title="Settings"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Settings Panel */}
      {showSettings && (
        <div className="bg-blue-50 border-b px-6 py-4">
          <h3 className="font-semibold mb-3">Configuration</h3>

          {connectionStatus === 'configuration_needed' && (
            <div className="mb-4 bg-orange-100 border-l-4 border-orange-500 text-orange-700 p-4 rounded text-sm">
              <p className="font-bold">⚠️ Cloud Connection Setup Required</p>
              <p className="mt-1">You are running on Vercel (Cloud), so we cannot connect to your "localhost" directly.</p>

              <div className="mt-4 bg-white p-4 rounded border border-orange-200">
                <p className="font-semibold text-gray-800 mb-2">🚀 Option A: Instant Connect (Windows)</p>
                <p className="text-xs text-gray-600 mb-2">Run this command in PowerShell to auto-connect your local Ollama:</p>
                <div className="flex items-center space-x-2">
                  <code className="flex-1 bg-gray-800 text-green-400 p-2 rounded text-xs overflow-x-auto whitespace-nowrap">
                    {typeof window !== 'undefined' ? `irm ${window.location.origin}/connect.ps1 | iex` : 'Loading command...'}
                  </code>
                  <button
                    onClick={() => navigator.clipboard.writeText(typeof window !== 'undefined' ? `irm ${window.location.origin}/connect.ps1 | iex` : '')}
                    className="bg-orange-500 text-white px-3 py-2 rounded text-xs font-medium hover:bg-orange-600"
                  >
                    Copy
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <details className="text-xs text-gray-600 cursor-pointer">
                  <summary className="hover:text-gray-900">Option B: Manual Setup (Mac/Linux/Advanced)</summary>
                  <ol className="list-decimal ml-5 mt-2 space-y-1">
                    <li>Run <code>ngrok http 11434 --host-header="localhost:11434"</code></li>
                    <li>Copy the URL (e.g., <code>https://xxxx.ngrok-free.app</code>).</li>
                    <li>Paste it below.</li>
                  </ol>
                </details>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center space-x-4">
              <label className="text-sm font-medium">Ollama URL:</label>
              <input
                type="text"
                value={ollamaUrl}
                onChange={(e) => setOllamaUrl(e.target.value)}
                placeholder="http://localhost:11434"
                className="flex-1 px-3 py-1 border rounded-lg text-sm"
              />
              <button
                onClick={fetchModels}
                className="px-3 py-1 bg-blue-500 text-white rounded-lg text-sm hover:bg-blue-600"
              >
                Reconnect
              </button>
            </div>
            <div className="flex items-center space-x-4">
              <label className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={disableFormatting}
                  onChange={(e) => setDisableFormatting(e.target.checked)}
                  className="rounded"
                />
                <span className="text-sm">Disable Auto-Formatting (Preserve exact input)</span>
              </label>
              <label className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={showRawPrompt}
                  onChange={(e) => setShowRawPrompt(e.target.checked)}
                  className="rounded"
                />
                <span className="text-sm">Show Raw Prompts</span>
              </label>
            </div>
            <div className="text-xs text-gray-600 bg-yellow-50 p-2 rounded">
              <strong>⚠️ Important:</strong> Make sure Ollama is configured with CORS enabled:
              <br />Windows: <code className="bg-gray-200 px-1">setx OLLAMA_ORIGINS "*"</code> then restart Ollama
              <br />Mac/Linux: <code className="bg-gray-200 px-1">export OLLAMA_ORIGINS="*"</code> then restart Ollama
            </div>
          </div>
        </div>
      )}

      {/* Audit Panel */}
      {showAuditPanel && (
        <div className="bg-yellow-50 border-b px-6 py-4 max-h-64 overflow-y-auto">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-semibold">Audit Logs ({auditLogs.length})</h3>
            <button
              onClick={downloadAuditLogs}
              className="flex items-center space-x-1 px-3 py-1 bg-blue-500 text-white rounded-lg text-sm hover:bg-blue-600"
            >
              <Download className="w-4 h-4" />
              <span>Download</span>
            </button>
          </div>
          <div className="space-y-2 text-xs">
            {auditLogs.map((log, idx) => (
              <div key={idx} className="bg-white p-2 rounded border">
                <div className="font-mono text-gray-500">{log.timestamp}</div>
                <div><strong>Input:</strong> {log.input.text?.substring(0, 100)}...</div>
                {log.input.file && <div><strong>File:</strong> {log.input.file}</div>}
                {log.input.url && <div><strong>URL:</strong> {log.input.url}</div>}
                {log.output && <div><strong>Output:</strong> {log.output.substring(0, 100)}...</div>}
                {log.error && <div className="text-red-600"><strong>Error:</strong> {log.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-2xl px-4 py-3 rounded-lg ${msg.role === 'user' ? 'bg-blue-500 text-white' :
                  msg.role === 'error' ? 'bg-red-100 text-red-800' :
                    'bg-white border'
                  }`}>
                  {msg.file && (
                    <div className="text-xs opacity-75 mb-1">📎 {msg.file}</div>
                  )}
                  {msg.url && (
                    <div className="text-xs opacity-75 mb-1">🔗 {msg.url}</div>
                  )}
                  <div className="whitespace-pre-wrap font-mono text-sm">{msg.content}</div>
                  {showRawPrompt && msg.rawPrompt && (
                    <details className="mt-2 text-xs opacity-75">
                      <summary className="cursor-pointer">Raw Prompt Sent to LLM</summary>
                      <pre className="mt-1 p-2 bg-black bg-opacity-10 rounded overflow-x-auto">
                        {msg.rawPrompt}
                      </pre>
                    </details>
                  )}
                  <div className="text-xs opacity-50 mt-1">
                    {new Date(msg.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white border px-4 py-3 rounded-lg">
                  <div className="flex space-x-2">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="bg-white border-t px-6 py-4">
            {/* URL Input */}
            <div className="mb-2">
              <div className="flex items-center space-x-2">
                <LinkIcon className="w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Enter URL to fetch content (CORS-enabled URLs only, e.g., GitHub raw, Pastebin raw)"
                  className="flex-1 px-3 py-1 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* File attachment indicator */}
            {file && (
              <div className="mb-2 flex items-center text-sm text-gray-600">
                <Paperclip className="w-4 h-4 mr-1" />
                {file.name}
                <button onClick={() => setFile(null)} className="ml-2 text-red-500">✕</button>
              </div>
            )}

            {/* Main input form */}
            <form onSubmit={sendMessage} className="space-y-2">
              <div className="flex items-start space-x-2">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileSelect}
                  className="hidden"
                  accept=".txt,.csv,.json,.md,.pdf,.docx,.png,.jpg"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 hover:bg-gray-100 rounded-lg"
                  title="Upload Text File (.txt, .csv, .json)"
                >
                  <Paperclip className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={toggleRecording}
                  className={`p-2 rounded-lg ${isRecording ? 'bg-red-500 text-white' : 'hover:bg-gray-100'}`}
                  title="Voice Recording"
                >
                  {isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onPaste={handlePaste}
                  placeholder="Type your message (supports emoji, unicode, large text)..."
                  className="flex-1 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono resize-none"
                  rows="3"
                  style={{ whiteSpace: 'pre-wrap' }}
                />
                <button
                  type="submit"
                  disabled={isLoading || (!input.trim() && !file && !urlInput.trim())}
                  className="p-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>Multi-source context: Text + File + URL supported (Text files only in browser)</span>
                <button
                  type="button"
                  onClick={() => setShowContextPreview(!showContextPreview)}
                  className="flex items-center space-x-1 text-blue-600 hover:underline"
                >
                  {showContextPreview ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>Context Preview</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Context Preview Panel */}
        {showContextPreview && (
          <div className="w-96 bg-gray-100 border-l p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold flex items-center space-x-2">
                <AlertCircle className="w-4 h-4" />
                <span>Context Preview</span>
              </h3>
              <button onClick={() => setShowContextPreview(false)} className="text-gray-500 hover:text-gray-700">
                ✕
              </button>
            </div>
            <div className="bg-white p-3 rounded border font-mono text-xs whitespace-pre-wrap break-all">
              {getFullContextPreview()}
            </div>
            <div className="mt-3 text-xs text-gray-600">
              <p className="mb-1"><strong>Character count:</strong> {input.length}</p>
              <p className="mb-1"><strong>File:</strong> {file ? file.name : 'None'}</p>
              <p><strong>URL:</strong> {urlInput || 'None'}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
