const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, readdir, readFile, rm, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { Document, Packer, Paragraph, TextRun } = require('docx');
const { copyedit } = require('../src/copyedit.cjs');
const { createDocx, importDocument } = require('../src/documents.cjs');
const { MODELS, LocalEngine, downloadModel, findModel } = require('../src/rewrite.cjs');

const signal = new AbortController().signal;
const body = Buffer.from(Array.from({ length: 5000 }, (_, index) => index % 251));
const model = { repo: 'test/model', file: 'model.gguf', revision: 'abc', size: body.length,
  sha256: createHash('sha256').update(body).digest('hex') };

async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), 'parasoft-test-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

// Serves the file from the requested offset and can drop the connection part way.
function host({ dropAfter = [], ignoreRange = false } = {}) {
  const starts = [];
  async function fetchModel(_url, { headers } = {}) {
    const start = ignoreRange ? 0 : Number(headers?.Range?.match(/bytes=(\d+)-/)?.[1] || 0);
    const drop = dropAfter[starts.length];
    starts.push(start);
    let sent = false;
    return new Response(new ReadableStream({
      async pull(controller) {
        // Let the first bytes reach the disk, as they would on a real connection.
        if (sent && drop) await new Promise(resolve => setTimeout(resolve, 50));
        if (sent) return drop ? controller.error(new Error('connection lost')) : controller.close();
        sent = true;
        controller.enqueue(new Uint8Array(body.subarray(start, drop ? start + drop : undefined)));
      }
    }), { status: start ? 206 : 200 });
  }
  return { fetchModel, starts };
}

test('a dropped model download continues where it stopped', async t => {
  const directory = await folder(t);
  const { fetchModel, starts } = host({ dropAfter: [2000, 1000] });
  const path = await downloadModel(directory, model, fetchModel, () => {}, signal, { wait: 1 });
  assert.deepEqual(await readFile(path), body);
  assert.equal(starts[0], 0);
  assert.ok(starts.at(-1) > 0, 'the last request should resume');
  assert.deepEqual(await readdir(directory), ['model.gguf']);
});

test('a paused download keeps its progress for next time', async t => {
  const directory = await folder(t);
  const controller = new AbortController();
  await writeFile(join(directory, 'model.gguf.partial'), body.subarray(0, 3000));
  controller.abort();
  await assert.rejects(downloadModel(directory, model, async () => { throw new Error('aborted'); }, () => {}, controller.signal));
  const { fetchModel, starts } = host();
  assert.deepEqual(await readFile(await downloadModel(directory, model, fetchModel, () => {}, signal)), body);
  assert.deepEqual(starts, [3000]);
});

test('starts over when the server ignores the resume request', async t => {
  const directory = await folder(t);
  await writeFile(join(directory, 'model.gguf.partial'), body.subarray(0, 3000));
  const { fetchModel } = host({ ignoreRange: true });
  assert.deepEqual(await readFile(await downloadModel(directory, model, fetchModel, () => {}, signal)), body);
});

test('a sign-in page cannot replace a partial download', async t => {
  const directory = await folder(t);
  await writeFile(join(directory, 'model.gguf.partial'), body.subarray(0, 3000));
  const page = async () => new Response('<html>Sign in</html>', { headers: { 'content-length': '20' } });
  await assert.rejects(downloadModel(directory, model, page, () => {}, signal, { wait: 1 }), /continue where it left off/);
  assert.equal((await readFile(join(directory, 'model.gguf.partial'))).length, 3000);
});

test('a damaged download is discarded and never used', async t => {
  const directory = await folder(t);
  await writeFile(join(directory, 'model.gguf.partial'), Buffer.alloc(3000, 1));
  await assert.rejects(downloadModel(directory, model, host().fetchModel, () => {}, signal), /failed verification/);
  assert.deepEqual(await readdir(directory), []);
});

test('no model is reported until a complete one is present', async t => {
  const directory = await folder(t);
  assert.equal(await findModel(directory, 'standard'), null);
  await writeFile(join(directory, MODELS.standard.file), 'incomplete');
  assert.equal(await findModel(directory, 'standard'), null);
  assert.equal(await findModel(directory, 'constructor'), null);
});

function editor(overrides) {
  return {
    rewrite: async (_paragraph, editable) => Object.fromEntries(Object.entries(editable)
      .map(([key, text]) => [key, text.replace('was clear', 'was easy to follow')])),
    review: async (_paragraph, pairs) => Object.fromEntries(Object.keys(pairs).map(key => [key, ''])),
    retry: async () => ({}),
    mergeRepeats: async () => ({}),
    ...overrides
  };
}

test('one failed section keeps its wording and the rest of the rewrite', async () => {
  const engine = editor();
  const { rewrite } = engine;
  let calls = 0;
  engine.rewrite = async (...args) => {
    calls += 1;
    if (calls === 2) throw new Error('The model did not finish a section.');
    return rewrite(...args);
  };
  const output = await copyedit('The plan was clear.\n\nThe data was clear.\n\nThe work was clear.', engine, signal, () => {});
  assert.equal(output.text, 'The plan was easy to follow.\n\nThe data was clear.\n\nThe work was easy to follow.');
  assert.equal(output.failed, 1);
  assert.deepEqual(output.notes.map(note => note.paragraph), [2]);
});

test('a rewrite that fails everywhere reports the reason', async () => {
  const engine = editor({ rewrite: async () => { throw new Error('The local model stopped unexpectedly.'); } });
  await assert.rejects(copyedit('The plan was clear.\n\nThe data was clear.', engine, signal, () => {}), /stopped unexpectedly/);
});

async function reply(t, content, finish = 'stop') {
  let request;
  const server = createServer((incoming, response) => {
    let text = '';
    incoming.on('data', chunk => { text += chunk; });
    incoming.on('end', () => {
      request = JSON.parse(text);
      response.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const engine = new LocalEngine('unused', 'model.gguf');
  engine.url = `http://127.0.0.1:${server.address().port}`;
  engine.headers = {};
  return { engine, sent: () => request };
}

test('engine replies are read, bounded, and explained in plain language', async t => {
  const good = await reply(t, '{"s1":"Größe 你好"}');
  assert.deepEqual(await good.engine.rewrite('A.', { s1: 'A short sentence.' }, [], signal), { s1: 'Größe 你好' });
  assert.ok(good.sent().max_tokens < 300, 'a short sentence should not allow a runaway answer');
  const broken = await reply(t, '{"s1": "abc');
  await assert.rejects(broken.engine.rewrite('A.', { s1: 'A.' }, [], signal), /could not read/);
});

test('an idle engine releases its memory', async () => {
  const engine = new LocalEngine('unused', 'model.gguf');
  let killed = false;
  engine.process = { kill() { killed = true; } };
  engine.rest(5);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(killed, true);
});

test('DOCX line breaks survive import and export', async t => {
  const directory = await folder(t);
  const text = 'Heading\n\nFirst line\nsecond line “quoted” é.\n\nLast paragraph.';
  const path = join(directory, 'draft.docx');
  await writeFile(path, await createDocx(text));
  assert.equal((await importDocument(path)).text, text);
  const tabbed = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun('A\tB')] })] }] });
  await writeFile(path, await Packer.toBuffer(tabbed));
  assert.equal((await importDocument(path)).text, 'A\tB');
  await writeFile(path, 'not a document');
  await assert.rejects(importDocument(path), /could not be read/);
});

// A small PDF whose text needs one of the character maps bundled with PDF.js.
function chinesePdf() {
  const stream = 'BT /F1 20 Tf 50 100 Td <4F60597D4E16754C> Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type0/BaseFont/STSong-Light/Encoding/UniGB-UCS2-H/DescendantFonts[6 0 R]>>',
    '<</Type/Font/Subtype/CIDFontType0/BaseFont/STSong-Light/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 4>>/FontDescriptor 7 0 R/DW 1000>>',
    '<</Type/FontDescriptor/FontName/STSong-Light/Flags 6/FontBBox[-25 -254 1000 880]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 880/StemV 93>>'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj${object}endobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const start = pdf.length;
  return Buffer.from(`${pdf}xref\n0 8\n0000000000 65535 f \n${offsets.join('')}trailer<</Size 8/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`, 'latin1');
}

test('PDFs that rely on a bundled character map can be read', async t => {
  const path = join(await folder(t), 'chinese.pdf');
  await writeFile(path, chinesePdf());
  assert.equal((await importDocument(path)).text, '你好世界');
});

test('Rewrite offers Qwen only', () => {
  assert.deepEqual(Object.keys(MODELS), ['standard']);
  assert.equal(MODELS.standard.name, 'Qwen3.5 4B');
});
