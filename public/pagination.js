function characterRect(element, offset) {
  let node = element.firstChild;
  if (element.childElementCount) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    node = walker.nextNode();
    while (node && offset >= node.length) {
      const next = walker.nextNode();
      if (!next) break;
      offset -= node.length;
      node = next;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.length) return element.getClientRects()[0];
  const start = Math.max(0, Math.min(offset, node.length - 1));
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + 1);
  return range.getClientRects()[0];
}

export function speechLocation(segment, index = 0) {
  const part = segment.locations?.findLast(item => item.at <= index);
  if (!part) return { block:segment.block, offset:0 };
  return { block:part.block, offset:part.offset + Math.min(part.length - 1, index - part.at) };
}

export function createPager(reader, hasPreviousChapter, hasNextChapter) {
  const viewport = reader.querySelector('.page-viewport');
  const strip = viewport.querySelector('.page-strip');
  const controls = reader.querySelector('.page-controls');
  let columnCount = 0;
  let visible = 1;
  let spread = 0;
  let stride = 0;
  let stripWidth = 0;
  let mode = 'scroll';

  const blocks = () => strip.querySelectorAll('[data-block]');
  function column(rect) {
    if (!rect || !stride) return 0;
    // Text within a column starts at different x positions, particularly with indentation.
    const bounds = strip.getBoundingClientRect();
    if (!bounds.width) return 0;
    // Map visual coordinates back to layout pixels during the viewport scale animation.
    const x = (rect.left - bounds.left) * stripWidth / bounds.width;
    return Math.max(0, Math.floor((x + 1) / stride));
  }
  function columnAt(block, offset = 0) {
    return block ? column(characterRect(block, offset)) : 0;
  }
  function paint() {
    strip.style.setProperty('--page-shift', `${-spread * visible * stride}px`);
    const first = spread * visible + 1;
    const last = Math.min(columnCount, first + visible - 1);
    controls.querySelector('output').textContent = `${first === last ? first : first + '–' + last} / ${columnCount} 页`;
    controls.querySelector('[data-action="page-back"]').disabled = spread === 0 && !hasPreviousChapter;
    controls.querySelector('[data-action="page-forward"]').disabled = last === columnCount && !hasNextChapter;
  }
  function show(location) {
    const block = strip.querySelector(`[data-block="${location.block}"]`);
    const next = Math.min(Math.floor((columnCount - 1) / visible), Math.floor(columnAt(block, location.offset) / visible));
    if (next === spread) return false;
    spread = next;
    paint();
    return true;
  }
  function currentLocation() {
    if (spread === 0) return { block:0, offset:0 };
    const firstColumn = spread * visible;
    for (const block of blocks()) {
      const last = (block.textContent.length || 1) - 1;
      if (columnAt(block,last) < firstColumn) continue;
      let low = 0;
      let high = Math.max(0,last);
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (columnAt(block,middle) < firstColumn) low = middle + 1;
        else high = middle;
      }
      return { block:Number(block.dataset.block), offset:low };
    }
    return { block:0, offset:0 };
  }
  function reflow(requested, location = { block:0, offset:0 }) {
    mode = requested === 'spread' && reader.clientWidth >= 780 ? 'spread' :
      requested === 'scroll' ? 'scroll' : 'page';
    reader.dataset.mode = mode;
    if (mode === 'scroll') {
      strip.style.removeProperty('--page-shift');
      spread = 0;
      return;
    }
    visible = mode === 'spread' ? 2 : 1;
    const style = getComputedStyle(strip);
    const gap = Number.parseFloat(style.columnGap) || 0;
    stripWidth = Number.parseFloat(style.width);
    stride = (stripWidth + gap) / visible;
    const last = strip.lastElementChild;
    const textEnd = (last?.textContent.length || 1) - 1;
    columnCount = Math.max(1, columnAt(last,textEnd) + 1);
    spread = Math.min(spread, Math.floor((columnCount - 1) / visible));
    show(location);
    paint();
  }
  function turn(direction) {
    const next = spread + direction;
    if (next < 0 || next * visible >= columnCount) return false;
    spread = next;
    paint();
    return true;
  }
  function finish() {
    spread = Math.floor((columnCount - 1) / visible);
    paint();
  }
  function go(page) {
    if (!Number.isInteger(page) || page < 1 || page > columnCount) return false;
    spread = Math.floor((page - 1) / visible);
    paint();
    return true;
  }
  return {
    reflow, show, turn, finish, go, currentLocation,
    get pageCount() { return columnCount; },
    get currentPage() { return spread * visible + 1; },
    get paged() { return mode !== 'scroll'; }
  };
}
