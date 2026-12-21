import { parseMobi } from '../public/mobi.js';
import { richBlock, noteIndex, noteResolver } from '../public/book-format.js';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import iconv from 'iconv-lite';
import { load } from 'cheerio';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const run = promisify(execFile);
const calibre = process.env.CALIBRE_CONVERT || (process.platform === 'win32' && existsSync('C:/Program Files/Calibre2/ebook-convert.exe') ? 'C:/Program Files/Calibre2/ebook-convert.exe' : 'ebook-convert');
const zipPath = (base, file) => path.posix.normalize(path.posix.join(path.posix.dirname(base), decodeURIComponent(file.split('#')[0])));
const imageType = file => ({'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif'})[path.extname(file).toLowerCase()];

function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return iconv.decode(bytes, 'utf16-le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return iconv.decode(bytes, 'utf16-be');
  const utf = bytes.toString('utf8');
  return utf.includes('\uFFFD') ? iconv.decode(bytes, 'gb18030') : utf.replace(/^\uFEFF/, '');
}

function plainChapters(input) {
  let chapter = { title: '正文', blocks: [] };
  const chapters = [chapter];
  for (const line of input.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
    if (/^(第[〇零一二三四五六七八九十百千万0-9]+[章回节卷]|chapter\s+\d+)/i.test(line) && line.length < 90) {
      chapter = { title: line, blocks: [] };
      chapters.push(chapter);
    } else chapter.blocks.push({ text: line });
  }
  return chapters.filter(item => item.blocks.length);
}

async function htmlBlocks(html, resolveImage, external) {
  const $ = load(html);
  $('script,style,noscript,iframe,form,head').remove();
  const lookup = noteResolver(() => noteIndex($('[id],a[name]').toArray()), external);
  const allowed = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,img';
  const nodes = $('body').find(allowed).filter((_, node) => !$(node).find(allowed).length).toArray();
  if (!nodes.length) return plainChapters($('body').text()).flatMap(item => item.blocks);
  const blocks = [];
  for (const node of nodes) {
    if (node.tagName === 'img') {
      const src = await resolveImage($(node).attr('src') || '');
      if (src) blocks.push({ image: src, alt: $(node).attr('alt') || '' });
    } else {
      const block = await richBlock(node, lookup);
      if (block.text) blocks.push(block);
    }
  }
  return blocks;
}

async function epub(bytes, saveImage) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = async name => load(await zip.file(name)?.async('string') || '', { xml: true });
  const container = await xml('META-INF/container.xml');
  const packagePath = container('rootfile').first().attr('full-path');
  if (!packagePath) throw Error('EPUB 缺少目录文件。');
  const $ = await xml(packagePath);
  const files = new Map($('manifest item').toArray().map(node => [$(node).attr('id'), node.attribs]));
  const img = async file => {
    const type = imageType(file);
    const entry = zip.file(file);
    return type && entry ? saveImage(await entry.async('nodebuffer'), type) : null;
  };
  const oldCover = $('meta[name="cover"]').attr('content');
  const cover = [...files.values()].find(item => /(^|\s)cover-image(\s|$)/.test(item.properties || '')) || files.get(oldCover);
  const chapters = [];
  for (const node of $('spine itemref').toArray()) {
    const item = files.get($(node).attr('idref'));
    if (!item?.href) continue;
    const file = zipPath(packagePath, item.href);
    const html = await zip.file(file)?.async('string');
    if (!html) continue;
    const blocks = await htmlBlocks(html, src => src ? img(zipPath(file, src)) : null, async path => {
      const body = zip.file(zipPath(file,path));
      if (body) return noteIndex(load(await body.async('string'))('[id],a[name]').toArray());
    });
    if (!blocks.length) continue;
    const title = blocks[0].heading ? blocks.shift().text : load(html)('title').text().trim();
    chapters.push({ title: title || `第 ${chapters.length + 1} 节`, blocks });
  }
  return {
    title: $('metadata').children().filter((_, n) => /(^|:)title$/.test(n.name)).first().text().trim(),
    author: $('metadata').children().filter((_, n) => /(^|:)creator$/.test(n.name)).first().text().trim(),
    cover: cover ? await img(zipPath(packagePath, cover.href)) : chapters.flatMap(c => c.blocks).find(b => b.image)?.image,
    chapters
  };
}

async function pdf(bytes, saveImage) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const packageUrl = new URL('../../', import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const task = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: fileURLToPath(new URL('standard_fonts/', packageUrl)).replaceAll(path.sep, "/"),
    cMapUrl: fileURLToPath(new URL('cmaps/', packageUrl)).replaceAll(path.sep, "/"), cMapPacked: true,
    wasmUrl: fileURLToPath(new URL('wasm/', packageUrl)).replaceAll(path.sep, "/")
  });
  const document = await task.promise;
  const chapters = [];
  try {
    const { info } = await document.getMetadata();
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const lines = [];
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) { lines.push(line); line = ''; }
      }
      if (line) lines.push(line);
      chapters.push({ title: `第 ${number} 页`, blocks: plainChapters(lines.join('\n')).flatMap(chapter => chapter.blocks) });
      page.cleanup();
    }
    let cover;
    try {
      const canvas = document.canvasFactory.create(280, 400);
      const page = await document.getPage(1);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(280 / original.width, 400 / original.height) });
      canvas.canvas.width = Math.ceil(viewport.width);
      canvas.canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas: canvas.canvas, canvasContext: canvas.context, viewport }).promise;
      cover = await saveImage(canvas.canvas.toBuffer('image/png'), 'image/png');
    } catch { /* The original PDF remains available if cover rendering fails. */ }
    return { title: info.Title, author: info.Author, cover, chapters, fixed: 'pdf' };
  } finally {
    await task.destroy();
  }
}

async function comic(bytes, saveImage) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter(name => !zip.files[name].dir && !name.startsWith('__MACOSX/') && imageType(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const chapters = [];
  for (const [index, name] of names.entries()) {
    const image = await saveImage(await zip.file(name).async('nodebuffer'), imageType(name));
    chapters.push({ title: `第 ${index + 1} 页`, blocks: [{ image }] });
  }
  return { cover: chapters[0]?.blocks[0].image, chapters };
}

async function fictionBook(bytes, saveImage) {
  const $ = load(decode(bytes), { xml: true });
  const info = $('title-info').first();
  const assets = new Map($('binary').toArray().map(node => [$(node).attr('id'), node]));
  const images = new Map();
  const image = async node => {
    const ref = ($(node).attr('l:href') || $(node).attr('xlink:href') || $(node).attr('href') || '').replace(/^#/, '');
    const asset = assets.get(ref);
    if (!asset) return null;
    if (!images.has(ref)) images.set(ref, await saveImage(Buffer.from($(asset).text(), 'base64'), $(asset).attr('content-type')));
    return images.get(ref);
  };
  const chapters = [];
  async function section(node) {
    const children = $(node).children().toArray();
    const title = $(node).children('title').first().text().trim() || `第 ${chapters.length + 1} 节`;
    let blocks = [];
    for (const child of children) {
      if (child.name === 'title') continue;
      if (child.name === 'section') {
        if (blocks.length) chapters.push({ title, blocks });
        blocks = [];
        await section(child);
      } else if (child.name === 'image') {
        const src = await image(child);
        if (src) blocks.push({ image: src });
      } else {
        const text = $(child).text().replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ text, heading: child.name === 'subtitle' });
      }
    }
    if (blocks.length) chapters.push({ title, blocks });
  }
  for (const body of $('FictionBook > body').toArray()) await section(body);
  const author = info.children('author').toArray().map(node =>
    $(node).children('first-name,middle-name,last-name,nickname').toArray().map(part => $(part).text().trim()).filter(Boolean).join(' ')
  ).filter(Boolean).join(' / ');
  return { title: info.children('book-title').text().trim(), author, cover: await image(info.find('coverpage image').first()), chapters };
}

export async function parseBook(bytes, filename, directory, saveImage) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.epub' || ext === '.kepub') return epub(bytes, saveImage);
  if (ext === '.pdf') return pdf(bytes, saveImage);
  if (ext === '.cbz') return comic(bytes, saveImage);
  if (ext === '.fb2') return fictionBook(bytes, saveImage);
  if (ext === '.fbz') {
    const archive = await JSZip.loadAsync(bytes);
    const entry = archive.file(/\.fb2$/i)[0];
    if (!entry) throw Error('FBZ 中找不到 FB2 文件。');
    return fictionBook(await entry.async('nodebuffer'), saveImage);
  }
  if (ext === '.docx') {
    const { value } = await mammoth.convertToHtml({ buffer: bytes }, {
      convertImage: mammoth.images.imgElement(async image => ({ src: await saveImage(await image.readAsBuffer(), image.contentType) || '' }))
    });
    return { chapters: [{ title: '正文', blocks: await htmlBlocks(value, async src => src || null) }] };
  }
  if (ext === '.htm' || ext === '.html') return { chapters: [{ title: '正文', blocks: await htmlBlocks(decode(bytes), async () => null) }] };
  if (ext === '.txt' || ext === '.md') return { chapters: plainChapters(decode(bytes)) };
  let mobiFailure;
  if (['.mobi','.azw','.azw3'].includes(ext)) {
    try {
      return await parseMobi(bytes,htmlBlocks,async blob=>saveImage(Buffer.from(await blob.arrayBuffer()),blob.type));
    } catch (error) {
      if (!directory || error.message.includes('DRM')) throw error;
      mobiFailure=error;
    }
  }
  if (mobiFailure || ['.rtf','.odt','.prc','.lit','.pdb','.lrf','.cbr','.chm'].includes(ext)) {
    const input = path.join(directory, 'original' + ext);
    const output = path.join(directory, 'converted.epub');
    try {
      await run(calibre, [input, output], { timeout: 180000, windowsHide: true });
    } catch (error) {
      if (mobiFailure) throw mobiFailure;
      throw Error(error.code === 'ENOENT' ? '此格式需要安装 Calibre 并配置 ebook-convert。' : 'Calibre 转换失败，请检查文件格式或 DRM 保护。');
    }
    return epub(await readFile(output), saveImage);
  }
  throw Error('暂不支持此文件格式。');
}





