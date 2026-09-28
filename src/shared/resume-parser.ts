import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';

// The worker must be a packaged asset, not a remote script: MV3 extension pages
// run under `script-src 'self'`, which blocks loading a worker from a CDN.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Extract clean plain text from a File or ArrayBuffer (PDF or DOCX).
 */
export async function extractTextFromFile(file: File): Promise<{ text: string; fileName: string; mimeType: string; base64: string }> {
  const arrayBuffer = await file.arrayBuffer();
  const base64 = await arrayBufferToBase64(arrayBuffer);
  let text = '';

  const fileName = file.name;
  const mimeType = file.type || getMimeTypeFromExtension(file.name);

  if (mimeType === 'application/pdf' || file.name.endsWith('.pdf')) {
    text = await extractPdfText(arrayBuffer);
  } else if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    file.name.endsWith('.docx')
  ) {
    text = await extractDocxText(arrayBuffer);
  } else if (mimeType.startsWith('text/') || file.name.endsWith('.txt')) {
    text = new TextDecoder('utf-8').decode(arrayBuffer);
  } else {
    throw new Error(`Unsupported file type: ${file.name}. Please upload a PDF, DOCX, or TXT file.`);
  }

  return {
    text: text.trim(),
    fileName,
    mimeType,
    base64,
  };
}

/**
 * Extract text from PDF ArrayBuffer using pdfjs-dist.
 */
export async function extractPdfText(arrayBuffer: ArrayBuffer): Promise<string> {
  try {
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    const pdfDoc = await loadingTask.promise;
    const textPieces: string[] = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item: any) => ('str' in item ? item.str : ''))
        .join(' ');
      textPieces.push(pageText);
    }

    return textPieces.join('\n\n');
  } catch (err) {
    console.error('PDF extraction error:', err);
    throw new Error(`Failed to parse PDF file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Extract text from DOCX ArrayBuffer using mammoth.
 */
export async function extractDocxText(arrayBuffer: ArrayBuffer): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value;
  } catch (err) {
    console.error('DOCX extraction error:', err);
    throw new Error(`Failed to parse DOCX file: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer]);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function getMimeTypeFromExtension(filename: string): string {
  if (filename.endsWith('.pdf')) return 'application/pdf';
  if (filename.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (filename.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}
