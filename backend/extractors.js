import fs from 'fs/promises';
import { createReadStream } from 'fs';
import { createRequire } from 'module';
import { createWorker } from 'tesseract.js';

// Create require for CommonJS modules in ESM environment
const require = createRequire(import.meta.url);
const mammoth = require('mammoth');
const csvParser = require('csv-parser');

// Custom PDF text extraction using pdf-parse with robust error handling
async function extractPdfText(buffer) {
  const pdfParse = require('pdf-parse');

  // Custom page renderer to handle malformed PDFs more gracefully
  const options = {
    // Increase max pages for large documents
    max: 0, // 0 = no limit
    // Custom pagerender function that handles errors per-page
    pagerender: async function (pageData) {
      try {
        const textContent = await pageData.getTextContent();
        let text = '';
        let lastY = null;

        for (const item of textContent.items) {
          // Add newline when Y position changes significantly (new line in PDF)
          if (lastY !== null && Math.abs(lastY - item.transform[5]) > 5) {
            text += '\n';
          }
          text += item.str;
          lastY = item.transform[5];
        }
        return text;
      } catch (pageError) {
        console.warn(`Warning: Could not extract text from a page: ${pageError.message}`);
        return ''; // Return empty string for failed pages instead of crashing
      }
    }
  };

  try {
    const data = await pdfParse(buffer, options);

    if (data && data.text && data.text.trim().length > 0) {
      console.log(`PDF extracted successfully: ${data.numpages} pages, ${data.text.length} characters`);
      return data.text;
    }

    // If pdf-parse returns empty text, the PDF might be image-based
    throw new Error('PDF appears to be image-based or empty. OCR may be required.');

  } catch (error) {
    // Handle specific pdf-parse errors
    if (error.message.includes('XRef') || error.message.includes('Invalid')) {
      console.error('PDF structure error, attempting recovery...');

      // Try with more lenient settings
      try {
        const lenientOptions = {
          max: 0,
          // Skip problematic page rendering entirely, just get raw text
          pagerender: () => ''
        };

        const data = await pdfParse(buffer, lenientOptions);
        if (data && data.text && data.text.trim().length > 0) {
          return data.text;
        }
      } catch (retryError) {
        console.error('Recovery attempt failed:', retryError.message);
      }
    }

    throw new Error(`PDF extraction failed: ${error.message}. The PDF may be corrupted, password-protected, or image-based.`);
  }
}

export async function extractText(filePath, mimeType) {
  console.log(`Extracting text from: ${filePath} (type: ${mimeType})`);

  const buffer = await fs.readFile(filePath);

  // PDF
  if (mimeType === 'application/pdf') {
    return await extractPdfText(buffer);
  }

  // DOCX
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    try {
      const result = await mammoth.extractRawText({ buffer });
      return result.value;
    } catch (error) {
      throw new Error(`DOCX extraction failed: ${error.message}`);
    }
  }

  // CSV
  if (mimeType === 'text/csv') {
    return new Promise((resolve, reject) => {
      const rows = [];
      createReadStream(filePath)
        .pipe(csvParser())
        .on('data', (row) => rows.push(row))
        .on('end', () => resolve(JSON.stringify(rows, null, 2)))
        .on('error', (error) => reject(new Error(`CSV parsing failed: ${error.message}`)));
    });
  }

  // Images (OCR)
  if (mimeType.startsWith('image/')) {
    try {
      console.log('Starting OCR processing...');
      const worker = await createWorker('eng');
      const { data: { text } } = await worker.recognize(buffer);
      await worker.terminate();
      console.log(`OCR completed: ${text.length} characters extracted`);
      return text;
    } catch (error) {
      throw new Error(`Image OCR failed: ${error.message}`);
    }
  }

  // Plain text and other text-based formats
  if (mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/xml') {
    return buffer.toString('utf-8');
  }

  throw new Error(`Unsupported file type: ${mimeType}. Supported types: PDF, DOCX, CSV, Images (JPG/PNG), and plain text files.`);
}
