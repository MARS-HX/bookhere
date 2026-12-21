import { parseMobi } from '../mobi.js';
import { richBlock, noteIndex, noteResolver } from '../book-format.js';
import './vendor/jszip.min.js';

const parser = new DOMParser();
const xml = text => {
  const doc = parser.parseFromString(text,'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('书籍的 XML 结构无效。');
  return doc;
};
const elements = (node, tag) => [...node.getElementsByTagNameNS('*',tag)];
const value = (node, tag) => elements(node,tag)[0]?.textContent.trim();
const mime = name => ({ jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif' })[name.split('.').pop().toLowerCase()];
const textBlock = text => ({ text: text.trim() });
const archivePath = (document, relative) => {
  const url = new URL(relative, 'https://archive.local/' + document);
  return url.hostname === 'archive.local' ? decodeURIComponent(url.pathname.slice(1)) : '';
};

function decode(bytes) {
  try { return new TextDecoder('utf-8',{ fatal:true }).decode(bytes); } catch {
    if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder('gb18030').decode(bytes);
  }
}

function plain(text) {
  const chapters = [{ title:'正文', blocks:[] }];
  for (const line of text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)) {
    if (line.length < 90 && /^(第[〇零一二三四五六七八九十百千万0-9]+[章回节卷]|chapter\s+\d+|#{1,6}\s)/i.test(line)) {
      chapters.push({ title:line.replace(/^#+\s*/,''), blocks:[] });
    } else chapters.at(-1).blocks.push(textBlock(line));
  }
  return chapters.filter(chapter=>chapter.blocks.length);
}

async function htmlBlocks(source, image, external) {
  const doc = parser.parseFromString(source,'text/html');
  doc.querySelectorAll('script,style,iframe,noscript,form').forEach(node=>node.remove());
  const blocks = [];
  const lookup = noteResolver(() => noteIndex(doc.querySelectorAll('[id],a[name]')), external);
  const tags = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,img';
  for (const node of doc.body.querySelectorAll(tags)) {
    if (node.tagName === 'IMG') {
      const src = await image(node.getAttribute('src') || '');
      if (src) blocks.push({ image:src, alt:node.alt });
    } else if (!node.querySelector('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td')) {
      const block = await richBlock(node, lookup);
      if (block.text) blocks.push(block);
    }
  }
  if (!blocks.length && doc.body.textContent.trim()) blocks.push(...plain(doc.body.textContent).flatMap(part=>part.blocks));
  return { title:doc.title.trim(), blocks };
}

async function epub(zip, saveImage) {
  const container = xml(await zip.file('META-INF/container.xml').async('string'));
  const packageName = elements(container,'rootfile')[0]?.getAttribute('full-path');
  if (!packageName || !zip.file(packageName)) throw Error('EPUB 缺少目录文件。');
  const doc = xml(await zip.file(packageName).async('string'));
  const manifest = new Map(elements(doc,'item').map(item=>[item.getAttribute('id'),item]));
  const picture = async name => {
    const entry = zip.file(name);
    const type = mime(name);
    if (entry && type) return saveImage(new Blob([await entry.async('uint8array')],{ type }));
  };
  const coverId = elements(doc,'meta').find(node=>node.getAttribute('name') === 'cover')?.getAttribute('content');
  const coverItem = [...manifest.values()].find(node=>(node.getAttribute('properties') || '').split(/\s+/).includes('cover-image')) || manifest.get(coverId);
  const chapters = [];
  for (const item of elements(doc,'itemref')) {
    const href = manifest.get(item.getAttribute('idref'))?.getAttribute('href');
    const filename = href && archivePath(packageName,href);
    const entry = filename && zip.file(filename);
    if (!entry) continue;
    const { title, blocks } = await htmlBlocks(await entry.async('string'), src=>src ? picture(archivePath(filename,src)) : null,
      async path => {
        const body = zip.file(archivePath(filename,path));
        if (body) return noteIndex(parser.parseFromString(await body.async('string'),'text/html').querySelectorAll('[id],a[name]'));
      });
    const heading = blocks[0]?.heading && blocks.length > 1 ? blocks.shift().text : '';
    if (blocks.length) chapters.push({ title:heading || title || `第 ${chapters.length + 1} 节`, blocks });
  }
  const metadata = elements(doc,'metadata')[0] || doc;
  const cover = coverItem && coverItem.getAttribute('href') ? await picture(archivePath(packageName,coverItem.getAttribute('href'))) : null;
  return { title:value(metadata,'title'), author:value(metadata,'creator'), cover:cover || chapters.flatMap(item=>item.blocks).find(block=>block.image)?.image, chapters };
}

async function fictionBook(source, saveImage) {
  const doc = xml(source);
  const assets = new Map(elements(doc,'binary').map(item=>[item.getAttribute('id'),item]));
  const images = new Map();
  async function image(node) {
    const ref = (node?.getAttributeNS('http://www.w3.org/1999/xlink','href') || '').replace(/^#/,'');
    const asset = assets.get(ref);
    if (!asset || !['image/jpeg','image/png','image/gif','image/webp'].includes(asset.getAttribute('content-type'))) return null;
    if (!images.has(ref)) {
      const bytes = Uint8Array.from(atob(asset.textContent), c=>c.charCodeAt(0));
      images.set(ref,await saveImage(new Blob([bytes],{ type:asset.getAttribute('content-type') })));
    }
    return images.get(ref);
  }
  const chapters = [];
  async function section(node) {
    const title = [...node.children].find(child=>child.localName === 'title')?.textContent.trim() || `第 ${chapters.length + 1} 节`;
    let blocks = [];
    for (const child of node.children) {
      if (child.localName === 'title') continue;
      if (child.localName === 'section') {
        if (blocks.length) chapters.push({ title, blocks });
        blocks = [];
        await section(child);
      } else if (child.localName === 'image') {
        const src = await image(child);
        if (src) blocks.push({ image:src });
      } else if (child.textContent.trim()) blocks.push(textBlock(child.textContent));
    }
    if (blocks.length) chapters.push({ title, blocks });
  }
  for (const body of elements(doc,'body')) await section(body);
  const info = elements(doc,'title-info')[0] || doc;
  const cover = elements(info,'coverpage')[0];
  return { title:value(info,'book-title'),author:value(info,'author')?.replace(/\s+/g,' '),
    cover:cover && await image(elements(cover,'image')[0]),chapters };
}

export async function pdfDocument(data) {
  const { getDocument, GlobalWorkerOptions } = await import('/pdfjs/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.mjs';
  return getDocument({ data:new Uint8Array(data), cMapUrl:'/pdfjs/cmaps/', cMapPacked:true,
    standardFontDataUrl:'/pdfjs/standard_fonts/', wasmUrl:'/pdfjs/wasm/' });
}
async function pdf(bytes, saveImage) {
  const task = await pdfDocument(bytes);
  const chapters = [];
  let cover;
  try {
    const doc = await task.promise;
    const { info } = await doc.getMetadata();
    for (let number=1; number<=doc.numPages; number++) {
      const page = await doc.getPage(number);
      const { items } = await page.getTextContent();
      const text = items.map(item => (item.str || '') + (item.hasEOL ? '\n' : '')).join('');
      chapters.push({ title:`第 ${number} 页`,blocks:plain(text).flatMap(item=>item.blocks) });
      if (number === 1) {
        try {
          const canvas = document.createElement('canvas');
          const pageWidth = page.getViewport({ scale:1 }).width;
          const viewport = page.getViewport({ scale:240 / pageWidth });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
          if (blob) cover = await saveImage(blob);
        } catch { /* The PDF remains readable without its generated cover. */ }
      }
      page.cleanup();
    }
    return { title:info.Title,author:info.Author,cover,chapters,fixed:'pdf' };
  } finally { await task.destroy(); }
}

export const formats = '.mobi,.azw,.azw3,.epub,.kepub,.pdf,.txt,.md,.html,.htm,.docx,.cbz,.fb2,.fbz';

export async function parseLocalBook(file, bytes, saveImage) {
  const ext = file.name.toLowerCase().split('.').pop();
  const format = ext.toUpperCase();
  let parsed;
  if (['mobi','azw','azw3'].includes(ext)) {
    parsed=await parseMobi(bytes,async (html,image)=>(await htmlBlocks(html,image)).blocks,saveImage);
  } else if (['txt','md'].includes(ext)) parsed = { chapters:plain(decode(bytes)) };
  else if (['htm','html'].includes(ext)) {
    const result = await htmlBlocks(decode(bytes), async()=>null);
    parsed = { title:result.title,chapters:[{ title:'正文',blocks:result.blocks }] };
  } else if (ext === 'fb2') parsed = await fictionBook(decode(bytes),saveImage);
  else if (ext === 'pdf') parsed = await pdf(bytes,saveImage);
  else if (['epub','kepub','docx','cbz','fbz'].includes(ext)) {
    const zip = await globalThis.JSZip.loadAsync(bytes);
    if (['epub','kepub'].includes(ext)) parsed = await epub(zip,saveImage);
    else if (ext === 'fbz') {
      const body = zip.file(/\.fb2$/i)[0];
      if (!body) throw Error('FBZ 中找不到 FB2 文件。');
      parsed = await fictionBook(decode(await body.async('uint8array')),saveImage);
    } else if (ext === 'docx') {
      const body = zip.file('word/document.xml');
      if (!body) throw Error('DOCX 缺少正文。');
      const blocks = elements(xml(await body.async('string')),'p')
        .map(node=>textBlock(elements(node,'t').map(item=>item.textContent).join(''))).filter(block=>block.text);
      parsed = { chapters:[{ title:'正文',blocks }] };
    } else {
      const chapters = [];
      const names = Object.keys(zip.files).filter(name=>!zip.files[name].dir && !name.startsWith('__MACOSX/') && mime(name))
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      for (const name of names) {
        const data = await zip.file(name).async('uint8array');
        const image = await saveImage(new Blob([data],{ type:mime(name) }));
        chapters.push({ title:`第 ${chapters.length+1} 页`,blocks:[{ image }] });
      }
      parsed = { cover:chapters[0]?.blocks[0].image,chapters };
    }
  } else throw Error('Android 测试版暂不支持该格式。');
  if (!parsed.fixed && !parsed.chapters.some(item=>item.blocks.length)) throw Error('文件中没有可读内容。');
  return { ...parsed, title:parsed.title || file.name.replace(/\.[^.]+$/,''), author:parsed.author || '未知作者', format };
}

