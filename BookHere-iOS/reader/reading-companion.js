export function createReadingCompanion(request, context) {
  const cache = new Map();
  let timer;
  let target;
  let pending;

  function display(panel, text, retry = false) {
    const status = panel.querySelector('[role="status"]');
    if (panel.classList.contains('auto-notes')) {
      status.replaceChildren();
      renderCompanionAnswer(status, text);
      status.scrollTop = 0;
    } else status.textContent = text;
    panel.querySelector('[data-action="companion-retry"]').hidden = !retry;
  }

  async function generate() {
    if (!target || pending) return;
    const { key, panel, passage } = target;
    if (!panel.isConnected || document.hidden || cache.has(key)) return;
    const controller = new AbortController();
    pending = controller;
    display(panel, '正在解读当前段落…');
    try {
      const { note } = await request(passage, controller.signal);
      if (controller.signal.aborted) return;
      if (cache.size >= 48) cache.delete(cache.keys().next().value);
      cache.set(key, note);
      if (target?.key === key) display(target.panel, note || '这段暂时没有需要补充的背景。');
    } catch (error) {
      if (!controller.signal.aborted && target?.key === key) display(target.panel, error.message, true);
    } finally {
      pending = null;
      if (target && (target.key !== key || controller.signal.aborted)) {
        clearTimeout(timer);
        timer = setTimeout(generate, 2200);
      }
    }
  }

  function schedule(delay = 2200) {
    const panel = document.querySelector('.reading-companion');
    const passage = panel && context();
    const key = passage && JSON.stringify(passage);
    if (target?.panel === panel && target.key === key && delay !== 0) return;
    clearTimeout(timer);
    target = key ? { key, panel, passage } : null;
    if (!panel) {
      if (!document.querySelector(".has-auto-notes")) cache.clear();
      pending?.abort();
      return;
    }
    if (!target) return display(panel, '当前阅读位置没有可解读的文字。');
    if (cache.has(key)) return display(panel, cache.get(key) || '这段暂时没有需要补充的背景。');
    display(panel, '停留片刻即可查看当前段落的解读。');
    timer = setTimeout(generate, delay);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(timer);
      pending?.abort();
    } else if (target && !cache.has(target.key)) {
      target = null;
      schedule();
    }
  });
  return schedule;
}

function inlineAnswer(node, text) {
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__)/g;
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    node.append(text.slice(offset, match.index));
    const token = match[0];
    const element = document.createElement(token.startsWith('`') ? 'code' : 'strong');
    element.textContent = token.startsWith('`') ? token.slice(1, -1) : token.slice(2, -2);
    node.append(element);
    offset = match.index + token.length;
  }
  node.append(text.slice(offset));
}

// Build elements directly. Model output never becomes HTML or clickable URLs.
export function renderCompanionAnswer(node, text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let paragraph = [];
  let list;
  function flush() {
    if (!paragraph.length) return;
    const item = document.createElement('p');
    inlineAnswer(item, paragraph.join('\n'));
    node.append(item);
    paragraph = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.+)$/);
    const bullet = line.match(/^\s{0,3}(?:([-+*])|(\d+)[.)])\s+(.+)$/);
    if (!bullet) list = null;
    if (/^\s{0,3}(?:```|~~~)/.test(line)) {
      flush();
      const fence = line.trimStart().slice(0, 3);
      const block = [];
      while (i + 1 < lines.length && !lines[i + 1].trimStart().startsWith(fence)) block.push(lines[++i]);
      if (i + 1 < lines.length) i++;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = block.join('\n');
      pre.append(code);
      node.append(pre);
    } else if (heading || /^\s*>\s?/.test(line)) {
      flush();
      const item = document.createElement(heading ? 'h3' : 'blockquote');
      inlineAnswer(item, heading ? heading[1] : line.replace(/^\s*>\s?/, ''));
      node.append(item);
    } else if (bullet) {
      flush();
      const tag = bullet[2] ? 'OL' : 'UL';
      if (list?.tagName !== tag) {
        list = document.createElement(tag);
        if (bullet[2]) list.start = Number(bullet[2]);
        node.append(list);
      }
      const item = document.createElement('li');
      inlineAnswer(item, bullet[3]);
      list.append(item);
    } else if (/^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line) || !line.trim()) {
      flush();
      if (line.trim()) node.append(document.createElement('hr'));
    } else {
      paragraph.push(line);
    }
  }
  flush();
}
