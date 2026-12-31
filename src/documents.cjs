const { open } = require('node:fs/promises');
const { extname, basename, dirname, join } = require('node:path');
const { Document, Paragraph, Packer, TextRun } = require('docx');
const { reflowPdfPage } = require('./pdf-text.cjs');

const MAX_TEXT = 250_000;
const MAX_FILE = 35 * 1024 * 1024;
const FORMATS = ['pdf', 'docx', 'txt'];

function validateText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Enter some text first.');
  if (text.length > MAX_TEXT) throw new Error('Use a document under 250,000 characters.');
  return text;
}

function decodeText(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

// PDF.js expects drawing classes that Node lacks. Reading text never draws.
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};

async function readPdf(data) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const resources = dirname(require.resolve('pdfjs-dist/package.json'));
  const loading = getDocument({
    data: new Uint8Array(data),
    isEvalSupported: false,
    useSystemFonts: true,
    // PDF.js opens these with fs, so they must be folder paths rather than file URLs.
    cMapUrl: join(resources, 'cmaps') + '/',
    cMapPacked: true,
    standardFontDataUrl: join(resources, 'standard_fonts') + '/'
  });
  try {
    const pdf = await loading.promise;
    const pages = [];
    let emptyPages = 0;
    let length = 0;
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      const [{ items }, structure] = await Promise.all([
        page.getTextContent({ includeMarkedContent: true }),
        page.getStructTree().catch(() => null)
      ]);
      const text = reflowPdfPage(items, structure);
      if (text) pages.push(text);
      else emptyPages += 1;
      length += text.length + 2;
      if (length > MAX_TEXT) throw new Error('Use a document under 250,000 characters.');
      page.cleanup();
    }
    if (!pages.length) throw new Error('This PDF has no selectable text. Run OCR on it before importing.');
    return {
      text: pages.join('\n\n'),
      warning: emptyPages ? `${emptyPages} PDF page(s) had no selectable text.` : ''
    };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Remove the PDF password before importing.');
    throw error;
  } finally {
    await loading.destroy();
  }
}

function docxText(element) {
  if (element.type === 'text') return element.value;
  if (element.type === 'tab') return '\t';
  if (element.type === 'break') return element.breakType === 'line' ? '\n' : '';
  return (element.children || []).map(docxText).join('') + (element.type === 'paragraph' ? '\n\n' : '');
}

async function readDocx(data) {
  const { convertToHtml } = require('mammoth');
  let text = '';
  // Mammoth's own raw text drops line breaks and glues the words around them.
  await convertToHtml({ buffer: data }, {
    transformDocument(document) {
      text = docxText(document);
      return { ...document, children: [] };
    }
  }).catch(error => {
    throw new Error('This DOCX file could not be read. Open it in Word, save a new copy, and try again.', { cause: error });
  });
  return { text };
}

async function importDocument(filePath) {
  const format = extname(filePath).slice(1).toLowerCase();
  if (!FORMATS.includes(format)) throw new Error('Choose a PDF, DOCX, or TXT file.');
  const file = await open(filePath, 'r');
  let data;
  try {
    const { size } = await file.stat();
    if (size > MAX_FILE) throw new Error('Choose a file smaller than 35 MB.');
    data = await file.readFile();
    if (data.length > MAX_FILE) throw new Error('Choose a file smaller than 35 MB.');
  } finally {
    await file.close();
  }
  let result;
  if (format === 'pdf') {
    result = await readPdf(data);
  } else if (format === 'docx') {
    result = await readDocx(data);
  } else {
    result = { text: decodeText(data) };
  }
  const text = result.text.replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('This file has no text to import.');
  return { ...result, text: validateText(text), name: basename(filePath), format };
}

async function createDocx(text) {
  const paragraphs = text.split(/\n(?:[ \t]*\n)+/).map((block) => {
    const children = block.split('\n').map((line, index) => new TextRun({ text: line, break: index ? 1 : 0 }));
    return new Paragraph({ children, spacing: { after: 160 } });
  });
  const document = new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children: paragraphs }]
  });
  return Packer.toBuffer(document);
}

function printHtml(text) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>@page { size: A4; margin: 22mm; } body { font: 11pt/1.5 "Segoe UI", sans-serif; color: #172032; }
    main { white-space: pre-wrap; overflow-wrap: anywhere; }</style><main>${escaped}</main></html>`;
}

module.exports = { FORMATS, MAX_TEXT, importDocument, createDocx, printHtml, validateText };
