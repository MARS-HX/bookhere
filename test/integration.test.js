import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readdir, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import iconv from 'iconv-lite';
import { narrationSegments } from '../lib/segments.js';

const run = promisify(execFile);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5m8AAAAASUVORK5CYII=', 'base64');

test('narration respects sentences and tracks covered paragraphs', () => {
  const blocks = [{ text: '这是第一句。这是第二句。' }, { image: '/cover.png' }, { text: '这是第三句。' }, { text:'甲'.repeat(400) }];
  const pieces = narrationSegments({ blocks }, 24);
  assert.deepEqual(pieces[0], { text:'这是第一句。 这是第二句。\n\n这是第三句。', block:0, endBlock:2, locations:[{block:0,offset:0,at:0,length:6},{block:0,offset:6,at:7,length:6},{block:2,offset:0,at:15,length:6}] });
  assert.ok(pieces.every(part => Array.from(part.text).length <= 24));
  assert.equal(pieces.slice(1).map(part => part.text).join('').replaceAll(' ',''), '甲'.repeat(400));
});

function pdfFixture() {
  const stream = 'BT /F1 18 Tf 72 720 Td (Reading test) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  ];
  let file = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(file.length);
    file += `${offsets.length - 1} 0 obj\n${object}\nendobj\n`;
  }
  const start = file.length;
  file += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  file += offsets.slice(1).map(offset => String(offset).padStart(10,'0') + ' 00000 n \n').join('');
  return Buffer.from(file + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}
async function epubFixture() {
  const zip = new JSZip();
  zip.file('META-INF/container.xml','<container><rootfiles><rootfile full-path="EPUB/book.opf"/></rootfiles></container>');
  zip.file('EPUB/book.opf','<package><metadata><dc:title>封面测试</dc:title><dc:creator>测试作者</dc:creator></metadata><manifest><item id="cover" href="cover.png" properties="cover-image"/><item id="chapter" href="pages/ch1.xhtml"/></manifest><spine><itemref idref="chapter"/></spine></package>');
  zip.file('EPUB/cover.png',png);
  zip.file('EPUB/pages/ch1.xhtml','<html><body><h1>第一章</h1><p>这是正文。</p><img src="../cover.png"/><script>throw 0</script></body></html>');
  return zip.generateAsync({ type:'nodebuffer' });
}

test('books, original PDF, progress and audio cache work through HTTP', { timeout:30000 }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(),'.bookhere-'));
  const executable = process.env.FFMPEG || 'ffmpeg';
  const generated = await run(executable, ['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=420:duration=0.2','-f','mp3','pipe:1'], { encoding:'buffer', windowsHide:true }).catch(() => null);
  let requests = 0;
  let requestBody;
  const mock = createServer(async (req, res) => {
    requests++;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requestBody = JSON.parse(Buffer.concat(chunks));
    res.writeHead(200, { 'Content-Type':'audio/mpeg' });
    res.end(generated?.stdout);
  });
  await new Promise(resolve => mock.listen(0,'127.0.0.1',resolve));
  const child = spawn(process.execPath,['server.js'],{ env:{ ...process.env, PORT:'0', BOOKHERE_HOST:'127.0.0.1', BOOKHERE_DATA:directory,
    OPENAI_TTS_URL:`http://127.0.0.1:${mock.address().port}`, OPENAI_TTS_MODEL:'gpt-4o-mini-tts' }, stdio:['ignore','pipe','pipe'] });
  let base, output = '';
  child.stdout.on('data', data => {
    output += data;
    base = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  });
  child.stderr.on('data', data => { output += data; });
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit',resolve));
      child.kill();
      await exited;
    }
    await new Promise(resolve => mock.close(resolve));
    await rm(directory,{recursive:true,force:true});
  });
  for (let retry = 0; !base && retry < 100; retry++) await wait(50);
  assert.ok(base,output);
  async function upload(name, content) {
    const form = new FormData();
    form.append('book',new Blob([content]),name);
    const result = await fetch(base + '/api/books',{ method:'POST',body:form });
    assert.ok(result.ok,await (result.ok ? Promise.resolve('') : result.text()));
    return result.json();
  }
  const txt = await upload('中文测试.txt',iconv.encode('第一章 启程\n书间阅读器。','gb18030'));
  assert.equal(txt.title,'中文测试');
  const ep = await upload('sample.epub',await epubFixture());
  assert.equal(ep.title,'封面测试');
  assert.ok((await fetch(base + ep.cover)).ok);
  const chapter = await (await fetch(base + `/api/books/${ep.id}/chapters/0`)).json();
  assert.equal(chapter.blocks[0].text,'这是正文。');
  assert.equal(chapter.blocks[1].image,ep.cover);
  const fb = await upload('sample.fb2', Buffer.from(`<FictionBook xmlns:l="http://www.w3.org/1999/xlink">
    <description><title-info><author><first-name>作者</first-name></author><book-title>俄式电子书</book-title>
    <coverpage><image l:href="#cover"/></coverpage></title-info></description>
    <body><section><title><p>第一节</p></title><p>这是 FB2 正文。</p></section></body>
    <binary id="cover" content-type="image/png">${png.toString('base64')}</binary>
    </FictionBook>`));
  assert.equal(fb.title,'俄式电子书');
  assert.equal(fb.chapters[0].title,'第一节');
  assert.ok(fb.cover);
  const pdf = await upload('sample.pdf',pdfFixture());
  assert.equal(pdf.fixed,'pdf');
  assert.ok(pdf.cover,'PDF cover missing');
  const pdfText = await (await fetch(base + `/api/books/${pdf.id}/chapters/0`)).json();
  assert.match(pdfText.blocks[0].text,/Reading test/);
  assert.equal((await fetch(base + `/api/books/${pdf.id}/source`)).headers.get('content-type'),'application/pdf');
  const cbz = new JSZip();
  cbz.file('page-01.png',png);
  const comic = await upload('sample.cbz',await cbz.generateAsync({type:'nodebuffer'}));
  assert.ok(comic.cover);
  const write = (method,body) => ({ method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body) });
  assert.equal((await fetch(base + `/api/books/${txt.id}/progress`,write('PUT',{chapter:0,block:0,offset:2}))).status,200);
  const metadata = await (await fetch(base + `/api/books/${txt.id}`)).json();
  assert.equal(metadata.progress.block,0);
  assert.equal(metadata.progress.offset,2);
  const edited = await fetch(base + `/api/books/${txt.id}`,write('PATCH',{ title:'更新书名', category:' 小说 ' }));
  assert.equal(edited.status,200);
  const editedBook = await edited.json();
  assert.equal(editedBook.category,'小说');
  assert.equal(editedBook.progress.offset,2);
  assert.equal((await fetch(base + '/api/books/sample-sea',{ method:'DELETE' })).status,204);
  assert.equal((await fetch(base + '/api/books/sample-sea')).status,404);
  assert.ok(!(await (await fetch(base + '/api/books')).json()).some(book=>book.id === 'sample-sea'));
  if (generated) {
    const endpoint = base + `/api/books/${ep.id}/tts`;
    const options = write('POST',{provider:'openai',chapter:0,segment:0,rate:1.2,emotion:'cheerful',pitch:2});
    const results = await Promise.all([fetch(endpoint,options),fetch(endpoint,options)]);
    for (const result of results) { assert.equal(result.status,200); assert.ok((await result.arrayBuffer()).byteLength > 0); }
    assert.equal(requests,1);
    assert.equal(requestBody.input,'这是正文。');
    assert.equal(requestBody.speed,1.2);
    assert.match(requestBody.instructions,/cheerful/);
    const folder = path.join(directory,'audio',ep.id);
    const files = await readdir(folder);
    assert.equal(files.length,1);
    const stored = await readFile(path.join(folder,files[0]));
    assert.ok(stored.length > 0);
    const other = path.join(directory,'audio',txt.id);
    await mkdir(other);
    await writeFile(path.join(other,files[0]),stored);
    const cache = base + '/api/tts/cache';
    const stats = async id => (await fetch(cache + (id ? '/' + id : ''))).json();
    assert.deepEqual(await stats(ep.id), {
      book:{ count:1, bytes:stored.length }, total:{ count:2, bytes:stored.length * 2 }
    });
    assert.equal((await fetch(cache + '/' + ep.id,{ method:'DELETE' })).status,204);
    assert.deepEqual((await stats(ep.id)).book,{ count:0, bytes:0 });
    assert.equal((await stats()).total.count,1);
    assert.equal((await fetch(base + `/api/books/${ep.id}`)).status,200);
    assert.equal((await fetch(cache,{ method:'DELETE' })).status,204);
    assert.deepEqual((await stats()).total,{ count:0, bytes:0 });
    assert.equal((await (await fetch(base + `/api/books/${txt.id}`)).json()).progress.offset,2);
  } else t.diagnostic('FFmpeg unavailable, skipped encoded-audio assertions');
  assert.equal((await fetch(base + `/api/books/${ep.id}`,{ method:'DELETE' })).status,204);
  assert.equal((await fetch(base + `/api/books/${ep.id}`)).status,404);
  assert.ok(!(await readdir(path.join(directory,'books'))).includes(ep.id));
  if (generated) assert.ok(!(await readdir(path.join(directory,'audio'))).includes(ep.id));
});


