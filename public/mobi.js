export async function parseMobi(bytes, readBlocks, saveImage) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const invalid = () => new Error('MOBI 文件不完整或格式不正确，请检查原文件。');
  if (bytes.length < 94) throw invalid();
  const count = view.getUint16(76);
  const first = view.getUint32(78);
  if (count < 2 || first < 78+count*8 || first+40 > bytes.length ||
      view.getUint32(first+16) !== 0x4d4f4249) throw invalid();
  for (let i=1,previous=first;i<count;i++) {
    const start=view.getUint32(78+i*8);
    if (start<previous || start>bytes.length) throw invalid();
    previous=start;
  }
  if (view.getUint16(first+12)) throw new Error('这本 MOBI 有 DRM 保护，请使用无保护版本。');
  if (view.getUint16(first+8)>=count || view.getUint32(first+4)>100*1024*1024) throw invalid();
  const {initKf8File,initMobiFile}=await import('./vendor/mobi.js');
  let reader;
  const assets=new Map();
  async function image(url) {
    if (!url?.startsWith('blob:')) return null;
    if (!assets.has(url)) {
      const blob=await fetch(url).then(r=>r.blob()).catch(()=>null);
      assets.set(url,blob && /^image\/(jpeg|png|gif|webp)$/.test(blob.type) ? await saveImage(blob) : null);
    }
    return assets.get(url);
  }
  try {
    // Dual-format MOBI may include KF8 even when the first header says MOBI6.
    const data=new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    try { reader=await initKf8File(data); }
    catch { reader=await initMobiFile(data); }
    const meta=reader.getMetadata();
    const chapters=[];
    let cover;
    try { cover=await image(reader.getCoverImage()); } catch { /* optional cover */ }
    for (const section of reader.getSpine()) {
      const html=reader.loadChapter(section.id)?.html;
      if (!html) continue;
      const blocks=await readBlocks(html,image);
      if (!blocks.length) continue;
      const heading=blocks[0].heading || /^第.{1,12}[章回卷节]|^chapter\s+\d/i.test(blocks[0].text || '');
      const title=heading && blocks.length>1 ? blocks.shift().text : '第 '+(chapters.length+1)+' 节';
      chapters.push({title,blocks});
    }
    if (!chapters.length) throw invalid();
    return {title:meta.title,author:meta.author.join('、'),cover:cover || chapters.flatMap(c=>c.blocks).find(b=>b.image)?.image,chapters};
  } catch {
    throw new Error('无法解析这本 MOBI，请检查文件是否完整，或尝试导入 EPUB 版本。');
  } finally { reader?.destroy(); }
}
