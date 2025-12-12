import express from 'express';
import os from 'os';
import cors from 'cors';
import multer from 'multer';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import fetch from 'node-fetch';
import { extractText } from './extractors.js';
import Groq from 'groq-sdk';

const execAsync = promisify(exec);
const app = express();

// Maximum content size to send to LLM (in characters)
// Reduced to 8K to prevent Ollama timeouts on slower hardware
const MAX_CONTEXT_CHARS = 8000;
const MAX_URL_CONTENT = 4000;  // URL content limit
const MAX_FILE_CONTENT = 4000; // File content limit

// Helper function to truncate content if too large
function truncateContent(content, maxChars = MAX_CONTEXT_CHARS) {
  if (!content || content.length <= maxChars) return content;

  // Try to find a good break point (end of sentence)
  const truncated = content.substring(0, maxChars);
  const lastPeriod = truncated.lastIndexOf('.');
  const lastNewline = truncated.lastIndexOf('\n');
  const cutPoint = Math.max(lastPeriod, lastNewline) > maxChars * 0.7
    ? Math.max(lastPeriod, lastNewline) + 1
    : maxChars;

  console.warn(`Content truncated from ${content.length} to ${cutPoint} characters`);
  return truncated.substring(0, cutPoint) + '\n\n[... Content truncated for faster processing ...]';
}

// Extract key content from HTML/text (removes boilerplate)
function extractKeyContent(text, maxChars = MAX_URL_CONTENT) {
  // Remove common boilerplate patterns
  let cleaned = text
    .replace(/\[.*?\]\(http[^)]+\)/g, '') // Remove markdown links
    .replace(/https?:\/\/[^\s]+/g, '')    // Remove URLs
    .replace(/\n{3,}/g, '\n\n')           // Reduce excessive newlines
    .replace(/^\s*[-*]\s*/gm, '')         // Remove list markers
    .replace(/#{1,6}\s*/g, '')            // Remove markdown headers
    .trim();

  // If still too long, take first portion
  if (cleaned.length > maxChars) {
    cleaned = truncateContent(cleaned, maxChars);
  }

  return cleaned;
}

// Initialize Groq Client
// Access key from environment (Vercel) or local .env
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || '', // Fallback for local testing if env missing
});

async function queryGroq(messages, model = 'llama3-8b-8192', retryCount = 0) {
  const MAX_RETRIES = 2;
  try {
    console.log(`Groq API call (Attempt ${retryCount + 1})...`);
    const chatCompletion = await groq.chat.completions.create({
      messages: messages,
      model: model,
      temperature: 0.7,
      max_tokens: 4096,
      top_p: 1,
      stream: false,
      stop: null
    });

    const content = chatCompletion.choices[0]?.message?.content;

    // Validate response is not empty
    if (!content || content.trim().length === 0) {
      console.warn('Groq returned empty response');
      if (retryCount < MAX_RETRIES) {
        console.log('Retrying Groq request...');
        await new Promise(resolve => setTimeout(resolve, 500));
        return queryGroq(messages, model, retryCount + 1);
      }
      throw new Error('Groq returned empty response after retries');
    }

    console.log(`Groq response received: ${content.length} characters`);
    return content;
  } catch (error) {
    if (retryCount < MAX_RETRIES && !error.message.includes('API key')) {
      console.warn(`Groq error: ${error.message}, retrying...`);
      await new Promise(resolve => setTimeout(resolve, 1000));
      return queryGroq(messages, model, retryCount + 1);
    }
    throw new Error(`Groq API Error: ${error.message}`);
  }
}
// Use /tmp for serverless environments (Vercel), 'uploads/' for local
const uploadDir = process.env.NODE_ENV === 'production' ? '/tmp' : 'uploads/';
// Ensure upload dir exists locally
if (process.env.NODE_ENV !== 'production') {
  import('fs').then(fs => {
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
  });
}
const upload = multer({
  dest: uploadDir,
  limits: {
    fieldSize: 50 * 1024 * 1024, // 50MB for text fields (messages/prompts)
    fileSize: 50 * 1024 * 1024 // 50MB for uploaded files
  }
});

// CORS configuration - allow all origins for development
app.use(cors({
  origin: true,
  credentials: true
}));

// Request logger for debugging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url} from ${req.headers.origin || 'unknown'}`);
  next();
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Ollama URL - can be localhost or ngrok URL
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

// Fetch content from URL
// Fetch content from URL
async function fetchUrlContent(url) {
  // Helper to fetch with timeout
  const fetchWithTimeout = async (url, options = {}) => {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(id);
      return response;
    } catch (error) {
      clearTimeout(id);
      throw error;
    }
  };

  try {
    console.log(`Fetching URL: ${url}`);

    // 1. Try Direct Fetch with Browser Headers
    const response = await fetchWithTimeout(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    if (response.ok) {
      const contentType = response.headers.get('content-type');
      if (contentType && (contentType.includes('text') || contentType.includes('json') || contentType.includes('xml'))) {
        const text = await response.text();
        console.log(`Fetched ${text.length} chars directly`);
        return text;
      }
    }

    throw new Error(`Direct fetch failed: ${response.status}`);

  } catch (error) {
    console.warn(`Direct fetch failed (${error.message}), trying Jina Reader fallback...`);

    // 2. Fallback: Jina AI Reader (Optimized for LLMs)
    // This service handles JS rendering and bot protection often better than raw fetch
    try {
      const jinaUrl = `https://r.jina.ai/${url}`;
      const response = await fetchWithTimeout(jinaUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; OllamaBot/1.0)'
        }
      });

      if (response.ok) {
        const text = await response.text();
        console.log(`Fetched ${text.length} chars via Jina Reader`);
        return `[Source: ${url} (via Jina Reader)]\n\n${text}`;
      }
    } catch (jinaError) {
      console.error(`Jina fallback failed:`, jinaError);
    }

    // 3. Final Fallback: Public Proxy (AllOrigins)
    try {
      console.warn('Jina failed, trying AllOrigins proxy...');
      const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
      const response = await fetchWithTimeout(proxyUrl);
      if (response.ok) {
        const text = await response.text();
        return `[Source: ${url} (via Public Proxy)]\n\n${text}`;
      }
    } catch (proxyError) {
      console.error('All proxy methods failed');
    }

    throw new Error(`Could not fetch URL content. The site " ${url} " may be blocking access. Try copying the text manually.`);
  }
}

// Query Ollama using Chat API with custom URL
async function queryOllamaWithUrl(messages, model = 'llama3:latest', ollamaUrl = OLLAMA_URL) {
  const cleanUrl = ollamaUrl.replace(/\/$/, ''); // Remove trailing slash
  const modelName = model.includes(':') ? model : `${model}:latest`;

  // Prevent Cloud -> Localhost connection attempts here too
  if ((cleanUrl.includes('localhost') || cleanUrl.includes('127.0.0.1')) && process.env.VERCEL) {
    throw new Error('Vercel cannot connect to localhost directly. Use ngrok.');
  }

  const payload = {
    model: modelName,
    messages: messages,
    stream: false,
    options: {
      temperature: 0.7,
      num_ctx: 4096 // Reduced context for faster processing
    }
  };

  const attemptQuery = async (retryCount = 0) => {
    // Create AbortController for timeout (2 minutes - reduced for better UX)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000); // 2 min timeout

    try {
      console.log(`Connecting to Ollama at ${cleanUrl}/api/chat (Attempt ${retryCount + 1})...`);
      const response = await fetch(`${cleanUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API error: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const data = await response.json();
      const content = data?.message?.content;

      // Validate response is not empty
      if (!content || content.trim().length === 0) {
        console.warn('Ollama returned empty response');
        if (retryCount < 2) {
          console.log('Retrying due to empty response...');
          await new Promise(resolve => setTimeout(resolve, 500));
          return attemptQuery(retryCount + 1);
        }
        throw new Error('Ollama returned empty response after retries');
      }

      console.log(`Ollama response received: ${content.length} characters`);
      return content;
    } catch (error) {
      clearTimeout(timeoutId);

      // Handle timeout/abort
      if (error.name === 'AbortError') {
        console.error('Ollama request timed out after 5 minutes');
        throw new Error('Request timed out. The content may be too large or Ollama is overloaded. Try with shorter content.');
      }

      if ((error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT' || error.type === 'system') && retryCount < 3) {
        console.warn(`Ollama connection failed (${error.code || error.message}), retrying in 1s...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return attemptQuery(retryCount + 1);
      }
      throw error;
    }
  };

  try {
    return await attemptQuery();
  } catch (error) {
    console.error('Final Ollama Query Error details:', error);
    if (error.code === 'ECONNREFUSED') {
      throw new Error(`Connection Failed: Could not reach Ollama at ${cleanUrl}. Ensure Ollama is running (ollama serve) and port 11434 is accessible.`);
    }
    throw new Error(`Ollama error: ${error.message}`);
  }
}

// --- Ollama API Proxies (Bypass CORS) ---

// Proxy /api/tags (List Models)
app.get('/api/tags', async (req, res) => {
  try {
    // Check for custom Ollama URL (e.g. from ngrok) passed from frontend
    const targetUrl = req.headers['x-ollama-url'] || OLLAMA_URL;
    console.log(`Proxying tags request to: ${targetUrl}`);

    // Add special header to bypass ngrok browser warning
    const response = await fetch(`${targetUrl}/api/tags`, {
      headers: {
        'ngrok-skip-browser-warning': 'true'
      }
    });
    if (!response.ok) throw new Error('Failed to fetch from Ollama');
    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error('Proxy Tags Error:', error);
    // Return empty model list instead of crashing, allows UI to handle graceful failure
    res.json({ models: [] });
  }
});

// Proxy /api/chat (Chat Request)
app.post('/api/chat', async (req, res) => {
  try {
    const targetUrl = req.headers['x-ollama-url'] || OLLAMA_URL;
    console.log(`Proxying chat request to: ${targetUrl}`);

    // Prevent Cloud -> Localhost connection attempts (they always fail)
    if ((targetUrl.includes('localhost') || targetUrl.includes('127.0.0.1')) && process.env.VERCEL) {
      return res.status(400).json({
        error: 'Configuration Error: Vercel (Cloud) cannot connect to Localhost directly. Please use ngrok to expose your local Ollama, and update the URL in Settings.'
      });
    }

    // Forward the request to Ollama
    const response = await fetch(`${targetUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true'
      },
      body: JSON.stringify(req.body)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama Error: ${errText}`);
    }

    if (req.body.stream) {
      response.body.pipe(res);
    } else {
      const data = await response.json();
      res.json(data);
    }
  } catch (error) {
    console.error('Proxy Chat Error:', error);
    if (error.code === 'ECONNREFUSED') {
      return res.status(502).json({
        error: `Connection Failed: Could not reach Ollama at the provided URL. Ensure ngrok is running and the URL is correct.`
      });
    }
    res.status(500).json({ error: error.message });
  }
});

// Main chat endpoint
app.post('/api/query', upload.single('file'), async (req, res) => {
  try {
    let prompt = req.body.prompt || '';
    const model = req.body.model || 'llama3:latest';
    const clientOllamaUrl = req.body.ollamaUrl;
    const urlToFetch = req.body.url;
    const disableFormatting = req.body.disableFormatting === 'true';
    let messages = [];

    try {
      if (req.body.messages) {
        if (typeof req.body.messages === 'string') {
          messages = JSON.parse(req.body.messages);
        } else if (Array.isArray(req.body.messages)) {
          messages = req.body.messages;
        }
      }
    } catch (e) {
      console.error('Failed to parse messages:', e);
    }

    // If no context history provided, start fresh
    if (messages.length === 0) {
      messages = [{ role: 'user', content: prompt }];
    }

    let metadata = { type: 'text' };
    let fullContext = prompt;

    // Handle URL fetching
    if (urlToFetch && urlToFetch.trim()) {
      try {
        console.log(`Fetching content from URL: ${urlToFetch}`);
        const urlContent = await fetchUrlContent(urlToFetch);
        // Extract key content and truncate for faster processing
        const cleanedUrlContent = extractKeyContent(urlContent, MAX_URL_CONTENT);
        console.log(`URL content cleaned: ${urlContent.length} -> ${cleanedUrlContent.length} chars`);

        const lastMsgIndex = messages.length - 1;
        if (lastMsgIndex >= 0 && messages[lastMsgIndex].role === 'user') {
          messages[lastMsgIndex].content += `\n\n[Content from URL: ${urlToFetch}]\n${cleanedUrlContent}`;
          fullContext += `\n\n[Content from URL: ${urlToFetch}]\n${cleanedUrlContent}`;
        } else {
          messages.push({ role: 'user', content: `\n\n[Content from URL: ${urlToFetch}]\n${cleanedUrlContent}` });
          fullContext += `\n\n[Content from URL: ${urlToFetch}]\n${cleanedUrlContent}`;
        }

        metadata.url = urlToFetch;
      } catch (error) {
        return res.status(400).json({ error: `Failed to fetch URL: ${error.message}` });
      }
    }

    // Handle file upload
    if (req.file) {
      const filePath = req.file.path;
      const originalName = req.file.originalname;

      try {
        console.log(`Processing file: ${originalName}`);
        const fileContent = await extractText(filePath, req.file.mimetype);
        // Truncate file content for faster processing
        const truncatedFileContent = truncateContent(fileContent, MAX_FILE_CONTENT);
        console.log(`File content: ${fileContent.length} -> ${truncatedFileContent.length} chars`);

        // Append file content to the last user message
        const lastMsgIndex = messages.length - 1;
        if (lastMsgIndex >= 0 && messages[lastMsgIndex].role === 'user') {
          messages[lastMsgIndex].content += `\n\n[Attached File: ${originalName}]\n${truncatedFileContent}`;
          fullContext += `\n\n[Attached File: ${originalName}]\n${truncatedFileContent}`;
        } else {
          messages.push({ role: 'user', content: `\n\n[Attached File: ${originalName}]\n${truncatedFileContent}` });
          fullContext += `\n\n[Attached File: ${originalName}]\n${truncatedFileContent}`;
        }

        metadata.type = 'file';
        metadata.filename = originalName;
      } catch (error) {
        return res.status(400).json({ error: `Failed to process file: ${error.message}` });
      } finally {
        // Cleanup uploaded file
        await fs.unlink(filePath).catch(() => { });
      }
    }

    if (messages.length === 0 || !messages[messages.length - 1].content.trim()) {
      return res.status(400).json({ error: 'Message content is required' });
    }

    // Query Logic: Hybrid (Groq Cloud vs Local Ollama)
    // Priority:
    // 1. Groq Cloud (if API Key exists) -> Fast, Free, No PC setup
    // 2. Local Ollama (if no Groq Key) -> Private, Offline, requires setup

    const isGroqEnabled = !!process.env.GROQ_API_KEY;

    // Store the raw prompt that will be sent to LLM
    const rawPrompt = messages.length > 0 ? messages[messages.length - 1].content : '';

    // Log the full context for debugging
    console.log('Full context being sent to LLM:');
    console.log('='.repeat(80));
    console.log(rawPrompt);
    console.log('='.repeat(80));

    let responseText = '';
    let usedSource = '';

    if (isGroqEnabled) {
      try {
        console.log('🚀 Using Groq Cloud API...');
        // Map common Ollama model names to Groq equivalents if needed
        let groqModel = model;
        if (model.includes('llama3') || model.includes('latest')) groqModel = 'llama3-8b-8192';

        responseText = await queryGroq(messages, groqModel);
        usedSource = 'Groq Cloud';
      } catch (groqError) {
        console.error('Groq failed:', groqError.message);
        // Fallback or Error?
        // If they provided a key and it failed, maybe we should error out or try local?
        // Let's try local as fallback if configured, otherwise error.
        if (clientOllamaUrl || OLLAMA_URL) {
          console.log('⚠️ Falling back to Local Ollama...');
          const targetOllamaUrl = req.headers['x-ollama-url'] || clientOllamaUrl || OLLAMA_URL;
          responseText = await queryOllamaWithUrl(messages, model, targetOllamaUrl);
          usedSource = 'Local Ollama (Fallback)';
        } else {
          throw new Error(`Groq API Error: ${groqError.message}`);
        }
      }
    } else {
      // Local Ollama Only
      console.log('💻 Using Local Ollama...');
      const targetOllamaUrl = req.headers['x-ollama-url'] || clientOllamaUrl || OLLAMA_URL;
      responseText = await queryOllamaWithUrl(messages, model, targetOllamaUrl);
      usedSource = 'Local Ollama';
    }

    // Final validation - ensure we have a valid response
    if (!responseText || responseText.trim().length === 0) {
      console.error('WARNING: Final response is empty!');
      return res.status(500).json({
        error: 'The AI returned an empty response. Please try again or rephrase your question.',
        source: usedSource
      });
    }

    console.log(`✅ Sending response (${responseText.length} chars) from ${usedSource}`);

    res.json({
      response: responseText,
      metadata,
      timestamp: new Date().toISOString(),
      rawPrompt: rawPrompt,
      fullContext: fullContext,
      disableFormatting: disableFormatting,
      source: usedSource
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

// Get available models (Hybrid: Groq or Ollama)
app.get('/api/models', async (req, res) => {
  try {
    if (process.env.GROQ_API_KEY) {
      // proper Groq models
      return res.json({
        models: ['llama3-8b-8192', 'llama3-70b-8192', 'mixtral-8x7b-32768', 'gemma-7b-it'],
        source: 'Cloud (Groq)'
      });
    }

    const ollamaUrl = req.query.ollamaUrl || OLLAMA_URL;
    const response = await fetch(`${ollamaUrl}/api/tags`);
    const data = await response.json();
    const models = data.models.map(m => m.name);
    res.json({ models, source: 'Local Ollama' });
  } catch (error) {
    // If local fails but we have hardcoded support
    res.json({ models: ['llama3:latest (Local)'], source: 'Offline' });
  }
});

// Dedicated URL fetch endpoint to proxy requests from frontend
app.get('/api/fetch-url', async (req, res) => {
  const url = req.query.url;
  try {
    if (!url) {
      throw new Error('No URL provided');
    }
    const content = await fetchUrlContent(url);
    res.send(content);
  } catch (error) {
    res.status(400).send(`Failed to fetch URL: ${error.message}`);
  }
});

const PORT = process.env.PORT || 5001;

// Only listen if run directly (not imported as a module/Vercel)
if (process.env.NODE_ENV !== 'production' || import.meta.url === `file://${process.argv[1]}`) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Backend running on:`);
    console.log(`  - Local:   http://localhost:${PORT}`);

    const interfaces = os.networkInterfaces();
    Object.keys(interfaces).forEach((ifname) => {
      interfaces[ifname].forEach((iface) => {
        if (iface.family === 'IPv4' && !iface.internal) {
          console.log(`  - Network: http://${iface.address}:${PORT}`);
        }
      });
    });

    console.log(`Using Ollama at: ${OLLAMA_URL}`);
    console.log(`\n🔒 Security Testing Mode Enabled`);
    console.log(`Features: URL Fetch, Raw Prompt Logging, No Auto-Formatting`);
  });

  // Increase Server Timeout to 10 minutes to handle large LLM requests
  server.setTimeout(600000);
}

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('------- GLOBAL SERVER ERROR -------');
  console.error(err.stack);
  console.error('-----------------------------------');
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

export default app;
