import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {parseBook} from '../lib/books.js';

test('HTML keeps inline offsets, footnotes and plain text without executable markup', async ()=>{
  const html = '<p>A <b>bold</b> word<sup><a href="#n1">1</a></sup>.</p><aside id="n1"><p>Note <i>one</i></p><script>bad()</script></aside>';
  const book = await parseBook(Buffer.from(html),'sample.html');
  const block = book.chapters[0].blocks[0];
  assert.equal(block.text,'A bold word1.');
  assert.equal(block.spans.find(s=>s.kind==='note').note,'Note one');
  const bold = block.spans.find(s=>s.kind==='bold');
  assert.equal(block.text.slice(bold.start,bold.end),'bold');
  assert.ok(!JSON.stringify(book).includes('bad()'));
});

test('EPUB resolves cross-file notes outside the spine',async ()=>{
  const zip=new JSZip();
  zip.file('META-INF/container.xml','<container><rootfile full-path="O/book.opf"/></container>');
  zip.file('O/book.opf','<package><manifest><item id="c" href="text/ch.xhtml"/></manifest><spine><itemref idref="c"/></spine></package>');
  zip.file('O/text/ch.xhtml','<p>Example<a epub:type="noteref" href="../notes.xhtml#n">[a]</a></p>');
  zip.file('O/notes.xhtml','<aside id="n"><p>First</p><p>Second</p></aside>');
  const book=await parseBook(await zip.generateAsync({type:'nodebuffer'}),'sample.epub');
  assert.equal(book.chapters[0].blocks[0].spans[0].note,'First\nSecond');
});
import {restoreFormatting} from '../public/book-format.js';
test('legacy restoration preserves original text, offsets and progress',async()=>{
  const book={id:'legacy',format:'EPUB',progress:{offset:3},chapters:[{blocks:[{text:'Word'},{text:'Old'}]}]};
  const spans=[{kind:'bold',start:0,end:4}];
  await restoreFormatting(book,0,async()=>({chapters:[{blocks:[{text:'Word',spans},{text:'New',spans}]}]}));
  assert.deepEqual(book.chapters[0].blocks,[{text:'Word',spans},{text:'Old'}]);
  assert.equal(book.progress.offset,3);
});
