// Read both Cheerio and browser DOM nodes. Never retain publisher HTML or URLs.
const tag = n => n?.tagName?.toLowerCase();
const attr = (n,k) => n.getAttribute?.(k) ?? n.attribs?.[k] ?? '';
const children = n => Array.from(n.childNodes || []);
const raw = n => n.nodeType === 3 ? n.data : /^(script|style|iframe|noscript|form)$/.test(tag(n)) ? '' :
  children(n).map(raw).join('') + (/^(br|p|li)$/.test(tag(n)) ? '\n' : '');
const types = new Map([['strong','bold'],['b','bold'],['em','italic'],['i','italic'],['sup','sup'],['sub','sub']]);

export function noteIndex(nodes) {
  const index = new Map();
  for (const node of nodes) {
    let target = node;
    if (['a','span','sup'].includes(tag(node)) && /^(p|li|aside|div)$/.test(tag(node.parentNode))) target = node.parentNode;
    const value = raw(target).trim().replace(/[ \t]+/g,' ').replace(/\n+/g,'\n').slice(0,8000);
    if (value) index.set(attr(node,'id') || attr(node,'name'), value);
  }
  return index;
}

export function noteResolver(local, external) {
  const cache = new Map();
  return async href => {
    if (!href || /^(?:[a-z]+:|\/\/)/i.test(href)) return '';
    const [file,id] = href.split('#');
    if (!id) return '';
    try {
      if (!cache.has(file)) cache.set(file, file ? external?.(file) : local());
      return (await cache.get(file))?.get(decodeURIComponent(id)) || '';
    } catch { return ''; }
  };
}

export async function richBlock(node, lookup) {
  let text = '';
  const spans = [];
  async function walk(n, raised = false) {
    if (n.nodeType === 3) {
      const part = n.data.replace(/\s+/g,' ');
      text += !text || text.endsWith(' ') ? part.trimStart() : part;
      return;
    }
    const name = tag(n);
    const start = text.length;
    if (name === 'br' && text && !text.endsWith(' ')) text += ' ';
    for (const child of children(n)) await walk(child, raised || name === 'sup');
    const kind = types.get(name);
    if (kind && text.length > start) spans.push({start,end:text.length,kind});
    if (name !== 'a') return;
    const label = text.slice(start).trim();
    const hint = [attr(n,'epub:type'),attr(n,'role'),attr(n,'class'),attr(n,'href').split('#')[1]].join(' ');
    if (/backlink|backref/i.test(hint) || !(raised || /note|foot|endref|#?fn\d|注/i.test(hint) ||
        /^[\[【(（〔]?\d{1,4}[\]】)）〕]?$|^[①-⑳*†‡]$/.test(label))) return;
    const note = await lookup(attr(n,'href')) || attr(n,'title');
    if (!note) return;
    if (!label) text += '注';
    spans.push({start,end:text.length,kind:'note',note});
  }
  await walk(node);
  text = text.trimEnd();
  return {text,heading:/^h[1-6]$/.test(tag(node)), ...(spans.length ? {spans} : {})};
}

// Reuse at most one legacy book in memory. Never rewrite saved blocks or progress.
let last;
export async function restoreFormatting(book, index, parse) {
  if (book.richText || !/^(epub|kepub|html?)$/i.test(book.format)) return;
  if (last?.id !== book.id) last = {id:book.id, data:Promise.resolve().then(parse).catch(()=>null)};
  const fresh = (await last.data)?.chapters?.[index];
  const chapter = book.chapters[index];
  if (!fresh || !chapter || fresh.blocks.length !== chapter.blocks.length) return;
  chapter.blocks.forEach((block,i)=>{
    const source = fresh.blocks[i];
    if (source.spans && source.text === block.text) block.spans = source.spans;
  });
}
