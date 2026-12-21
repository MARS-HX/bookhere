import { restoreFormatting } from './public/book-format.js';
import { providerVoices } from './lib/tts-voices.js';
import { checkMimoConnection } from './lib/tts-chinese.js';
import { loadTtsConfig } from './lib/tts-config.js';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { parseBook } from './lib/books.js';
import { narrationSegments } from './lib/segments.js';
import { availableProviders, sampleLocalVoice, synthesize } from './lib/tts.js';
import { editClonedVoice } from './lib/tts-providers.js';
import { samples } from './lib/samples.js';
import { loadReadingCompanion } from './lib/reading-companion.js';
import { bookChanges } from './public/book-management.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.resolve(process.env.BOOKHERE_DATA || path.join(root, 'data'));
const library = path.join(data, 'books');
const removedSamples = path.join(data, 'removed-samples');
await mkdir(library, { recursive: true });
const ttsConfig = await loadTtsConfig(data);
const app = express();
const upload = multer({ limits: { fileSize: 100 * 1024 * 1024, files: 1 } });
const bookWrites = new Map();
const deletingBooks = new Set();
const activeSpeech = new Map();
const audioDirectory = path.join(data, 'audio');
let clearingAudio = false;
const imageExtensions = { 'image/jpeg':'jpg', 'image/png':'png', 'image/gif':'gif', 'image/webp':'webp' };
const missing = message => Object.assign(Error(message), { status: 404 });
const validId = id => /^[a-f0-9]{32}$/.test(id) || samples.some(book => book.id === id);
const bookDir = id => {
  if (!validId(id)) throw missing('找不到这本书。');
  return path.join(library, id);
};
const loadJSON = async filename => JSON.parse(await readFile(filename, 'utf8'));
function withBook(id, action) {
  const job = (bookWrites.get(id) || Promise.resolve()).catch(() => {}).then(action);
  bookWrites.set(id, job);
  job.finally(() => { if (bookWrites.get(id) === job) bookWrites.delete(id); }).catch(() => {});
  return job;
}
async function loadBook(id) {
  const sample = samples.find(book => book.id === id);
  if (sample) {
    const removed = await readFile(path.join(removedSamples,id)).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    if (removed) throw missing('找不到这本书。');
  }
  return loadJSON(path.join(bookDir(id), 'book.json')).catch(error => {
    if (error.code === 'ENOENT' && sample) return { ...sample, format:'示例', addedAt:'2026-01-01' };
    if (error.code === 'ENOENT') throw missing('找不到这本书。');
    throw error;
  });
}
async function progressFor(id) {
  return loadJSON(path.join(bookDir(id), 'progress.json')).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}
async function metadata(book) {
  const { chapters, ...properties } = book;
  return { ...properties, chapters: chapters.map(chapter => ({ title: chapter.title, blocks: chapter.blocks.length })), progress: await progressFor(book.id) };
}

app.disable('x-powered-by');
if (process.env.BOOKHERE_DESKTOP_SECRET) {
  app.use((req, res, next) => {
    if (req.headers['x-bookhere-desktop'] !== process.env.BOOKHERE_DESKTOP_SECRET) return res.sendStatus(403);
    next();
  });
}
app.use('/api', (req, res, next) => {
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
    return res.status(403).json({ error: '请求来源与服务地址不一致。' });
  }
  next();
});
app.use('/api/tts/config/hojo/voices', express.json({ limit:'3mb' }));
app.use(express.json({ limit: '32kb' }));
if (process.env.BOOKHERE_DESKTOP_SECRET) {
  const companion = await loadReadingCompanion(data);
  app.use('/api/reading-companion', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/reading-companion', (req, res) => res.json(companion.describe()));
  app.put('/api/reading-companion', async (req, res) => {
    res.json(await companion.update(req.body ?? {}));
  });
  app.post('/api/reading-companion/test', async (req, res) => {
    await companion.generate({ title:'连接测试', chapter:'示例', excerpt:'灯塔用规律的闪光帮助船只识别海岸。' }, { test:true });
    res.json({ ok:true });
  });
  app.post('/api/reading-companion', async (req, res) => {
    const cancel = new AbortController();
    res.once('close', () => cancel.abort());
    try {
      const reply = await companion.generate(req.body, { signal:cancel.signal });
      if (!cancel.signal.aborted) res.json(reply);
    } catch (error) {
      if (!cancel.signal.aborted) throw error;
    }
  });
}
app.get('/api/books', async (req, res) => {
  const entries = await readdir(library, { withFileTypes: true });
  const ids = entries.filter(entry => entry.isDirectory() && /^[a-f0-9]{32}$/.test(entry.name)).map(entry => entry.name);
  const books = (await Promise.all([...samples.map(book => book.id), ...ids].map(id => loadBook(id).then(metadata).catch(error => {
    if (error.status === 404) return null;
    throw error;
  })))).filter(Boolean);
  res.json(books.sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt)));
});
app.post('/api/books', upload.single('book'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择书籍文件。' });
  const filename = path.basename(Buffer.from(req.file.originalname, 'latin1').toString('utf8'));
  const id = createHash('sha256').update(req.file.buffer).digest('hex').slice(0, 32);
  const result = await withBook(id, async () => {
      const existing = await loadBook(id).catch(error => { if (error.status !== 404) throw error; });
      if (existing) return { status:200, book:await metadata(existing) };
      const staging = path.join(library, '.' + randomUUID());
      await mkdir(staging);
      try {
        const ext = path.extname(filename).toLowerCase();
        await writeFile(path.join(staging, 'original' + ext), req.file.buffer);
        const saveImage = async (bytes, type) => {
          if (!imageExtensions[type] || !bytes.length) return null;
          const tag = createHash('sha256').update(bytes).digest('hex').slice(0, 24) + '.' + imageExtensions[type];
          await writeFile(path.join(staging, tag), bytes);
          return `/api/books/${id}/assets/${tag}`;
        };
        let parsed;
        try { parsed = await parseBook(req.file.buffer, filename, staging, saveImage); }
        catch (error) { throw Object.assign(error, { status: 422 }); }
        if (!parsed.chapters.some(chapter => chapter.blocks.length) && !parsed.fixed) {
          throw Object.assign(Error('文件中没有可读内容。'), { status: 422 });
        }
        const book = { ...parsed, richText:true, id, filename, title: parsed.title || path.basename(filename, ext), author: parsed.author || '未知作者',
          format: ext.slice(1).toUpperCase(), addedAt: new Date().toISOString() };
        await writeFile(path.join(staging, 'book.json'), JSON.stringify(book));
        await rename(staging, bookDir(id));
        return { status:201, book:await metadata(book) };
      } finally { await rm(staging, { recursive: true, force: true }); }
  });
  res.status(result.status).json(result.book);
});
app.get('/api/books/:id', async (req, res) => res.json(await metadata(await loadBook(req.params.id))));
app.patch('/api/books/:id', async (req, res) => {
  const id = req.params.id;
  bookDir(id);
  const changes = bookChanges(req.body);
  const updated = await withBook(id, async () => {
    const book = { ...await loadBook(id), ...changes };
    const directory = bookDir(id);
    if (book.format === '示例') await mkdir(directory, { recursive:true });
    const temporary = path.join(directory, randomUUID() + '.tmp');
    try {
      await writeFile(temporary, JSON.stringify(book));
      await rename(temporary, path.join(directory, 'book.json'));
    } finally { await rm(temporary, { force:true }); }
    return metadata(book);
  });
  res.json(updated);
});
app.delete('/api/books/:id', async (req, res) => {
  const id = req.params.id;
  bookDir(id);
  await withBook(id, async () => {
    deletingBooks.add(id);
    try {
      const book = await loadBook(id);
      await Promise.allSettled(activeSpeech.get(id) || []);
      await rm(path.join(data, 'audio', id), { recursive:true, force:true });
      if (book.format === '示例') {
        await mkdir(removedSamples, { recursive:true });
        await writeFile(path.join(removedSamples,id), '');
        await rm(bookDir(id), { recursive:true, force:true });
      } else {
        const retired = path.join(library, '.' + randomUUID());
        await rename(bookDir(id), retired);
        await rm(retired, { recursive:true, force:true });
      }
    } finally { deletingBooks.delete(id); }
  });
  res.sendStatus(204);
});
app.get('/api/books/:id/chapters/:chapter', async (req, res) => {
  const book = await loadBook(req.params.id);
  const chapter = book.chapters[Number(req.params.chapter)];
  if (!chapter) throw missing('找不到章节。');
  await restoreFormatting(book, Number(req.params.chapter), async () => {
    const ext=path.extname(book.filename);
    if (!/^\.(epub|kepub|html?)$/i.test(ext)) return null;
    const bytes=await readFile(path.join(bookDir(book.id),'original'+ext));
    return parseBook(bytes,book.filename,bookDir(book.id),async ()=>'image');
  });
  res.json({ ...chapter, segments: narrationSegments(chapter) });
});
app.get('/api/books/:id/assets/:asset', (req, res) => {
  if (!/^[a-f0-9]{24}\.(jpg|png|gif|webp)$/.test(req.params.asset)) throw missing('找不到图片。');
  res.sendFile(req.params.asset, { root:bookDir(req.params.id) });
});
app.get('/api/books/:id/source', async (req, res) => {
  const book = await loadBook(req.params.id);
  if (book.fixed !== 'pdf') throw missing('此书没有 PDF 原版。');
  res.sendFile('original.pdf', { root:bookDir(book.id) });
});
app.put('/api/books/:id/progress', (req, res) => withBook(req.params.id, async () => {
  const book = await loadBook(req.params.id);
  const chapter = Number(req.body.chapter);
  const block = Number(req.body.block);
  if (!Number.isInteger(chapter) || !book.chapters[chapter] || !Number.isInteger(block) || block < 0 ||
      block >= Math.max(1, book.chapters[chapter].blocks.length)) return res.status(400).json({ error: '阅读位置无效。' });
  const offset = Number(req.body.offset ?? 0);
  const text = book.chapters[chapter].blocks[block]?.text || '';
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) {
    return res.status(400).json({ error: '阅读位置无效。' });
  }
  const progress = { chapter, block, offset, updatedAt: new Date().toISOString() };
  const directory = bookDir(book.id);
  const temporary = path.join(directory, randomUUID() + '.tmp');
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporary, JSON.stringify(progress));
    await rename(temporary, path.join(directory, 'progress.json'));
  } finally { await rm(temporary, { force: true }); }
  res.json(progress);
}));
app.get('/api/tts/providers', (req, res) => res.json(availableProviders(ttsConfig.env())));
app.use('/api/tts/config', (req, res, next) => {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || '');
  if (!process.env.BOOKHERE_DESKTOP_SECRET && !local) return res.sendStatus(403);
  res.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/tts/config/:id/voices', async (req, res) => {
  const env = ttsConfig.env();
  const provider = availableProviders(env).find(item => item.id === req.params.id && item.editable);
  if (!provider) throw missing('找不到音色服务。');
  res.json(await providerVoices(provider, env));
});
app.post('/api/tts/config/hojo/voices', async (req, res) => {
  res.json(await editClonedVoice(ttsConfig.env(), req.body));
});
app.post('/api/tts/config/:id/preview', async (req, res) => {
  const clip = await sampleLocalVoice(ttsConfig.env(), req.params.id, req.body?.voice);
  res.type(clip.type).send(Buffer.from(await clip.arrayBuffer()));
});
let lastMimoCheck;
app.post('/api/tts/config/mimo/check', async (req, res) => {
  const env = ttsConfig.env();
  const key = createHash('sha256').update(JSON.stringify([env.MIMO_API_KEY, env.MIMO_TTS_URL])).digest('hex');
  if (lastMimoCheck?.key !== key || Date.now() - lastMimoCheck.started >= 10000) {
    lastMimoCheck = { key, started:Date.now(), result:checkMimoConnection(env) };
  }
  res.json(await lastMimoCheck.result);
});
app.get('/api/tts/config/:id', (req, res) => {
  const fields = ttsConfig.describe(req.params.id);
  if (!fields) throw missing('找不到可配置的语音服务。');
  res.json({ fields });
});
app.put('/api/tts/config/:id', async (req, res) => {
  await ttsConfig.update(req.params.id, req.body);
  res.json({ fields:ttsConfig.describe(req.params.id), providers:availableProviders(ttsConfig.env()) });
});
async function cacheEntries(directory) {
  return readdir(directory, { withFileTypes:true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
}
async function audioCacheStats(directory) {
  const files = (await cacheEntries(directory)).filter(entry => entry.isFile() && /^[a-f0-9]{64}\.mp3$/.test(entry.name));
  const sizes = await Promise.all(files.map(entry => stat(path.join(directory, entry.name)).then(file => file.size, error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  })));
  const remaining = sizes.filter(size => size !== null);
  return { count:remaining.length, bytes:remaining.reduce((sum, size) => sum + size, 0) };
}
async function cacheBookIds() {
  return (await cacheEntries(audioDirectory)).filter(entry => entry.isDirectory() && validId(entry.name)).map(entry => entry.name);
}
app.get(['/api/tts/cache','/api/tts/cache/:id'], async (req, res) => {
  const { id } = req.params;
  if (id) bookDir(id);
  const ids = new Set(await cacheBookIds());
  if (id) ids.add(id);
  const result = { total:{ count:0, bytes:0 }, book:id ? { count:0, bytes:0 } : null };
  for (const key of ids) {
    const stats = await audioCacheStats(path.join(audioDirectory, key));
    result.total.count += stats.count;
    result.total.bytes += stats.bytes;
    if (key === id) result.book = stats;
  }
  res.json(result);
});
app.delete(['/api/tts/cache','/api/tts/cache/:id'], async (req, res) => {
  const { id } = req.params;
  if (id) bookDir(id);
  if (clearingAudio) throw Object.assign(Error('正在清理语音缓存。'), { status:409 });
  clearingAudio = true;
  try {
    const pending = id ? [...(activeSpeech.get(id) || [])] : [...activeSpeech.values()].flatMap(jobs => [...jobs]);
    await Promise.allSettled(pending);
    for (const key of id ? [id] : await cacheBookIds()) {
      await rm(path.join(audioDirectory, key), { recursive:true, force:true });
    }
  } finally { clearingAudio = false; }
  res.sendStatus(204);
});
app.post('/api/books/:id/tts', async (req, res) => {
  const id = req.params.id;
  if (clearingAudio) throw Object.assign(Error('正在清理语音缓存，请稍后重试。'), { status:409 });
  if (deletingBooks.has(id)) throw missing('找不到这本书。');
  if (!activeSpeech.has(id)) activeSpeech.set(id, new Set());
  const jobs = activeSpeech.get(id);
  const job = (async () => {
    const book = await loadBook(id);
    const chapter = book.chapters[Number(req.body.chapter)];
    const segment = chapter && narrationSegments(chapter)[Number(req.body.segment)];
    if (!segment) throw missing('当前段落没有可朗读的文字。');
    const filename = await synthesize(path.join(audioDirectory, book.id), segment.text, req.body, ttsConfig.env());
    await new Promise((resolve, reject) => {
      res.sendFile(path.basename(filename), { root:path.dirname(filename) }, error => error ? reject(error) : resolve());
    });
  })();
  jobs.add(job);
  try { await job; }
  finally {
    jobs.delete(job);
    if (!jobs.size) activeSpeech.delete(id);
  }
});
if (process.env.BOOKHERE_SOCKET) {
  const pdfRoot = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));
  for (const directory of ['build', 'cmaps', 'standard_fonts', 'wasm']) {
    app.use('/pdfjs/' + directory, express.static(path.join(pdfRoot, directory)));
  }
}
app.use(express.static(path.join(root, 'public')));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: '单本书籍上限为 100 MB。' });
  if (!error.expected && (!error.status || error.status >= 500)) console.error(error);
  res.status(error.status || 500).json({ error: error.status && error.status < 500 || [502,504].includes(error.status) ? error.message : '服务处理失败，请查看启动窗口。' });
});
const host = process.env.BOOKHERE_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4317);
const socket = process.env.BOOKHERE_SOCKET;
export const listener = await new Promise((resolve, reject) => {
  const server = socket ? app.listen(socket) : app.listen(port, host);
  server.once('error', reject);
  server.once('listening', () => resolve(server));
});
if (!socket) console.log(`此书已启动  http://${host}:${listener.address().port}`);




