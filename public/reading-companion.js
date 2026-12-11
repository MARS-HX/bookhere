export function createReadingCompanion(request, context) {
  const cache = new Map();
  let timer;
  let target;
  let pending;

  function display(panel, text, retry = false) {
    panel.querySelector('[role="status"]').textContent = text;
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
      pending?.abort();
      return;
    }
    if (!target) return display(panel, '当前阅读位置没有可解读的文字。');
    if (cache.has(key)) return display(panel, cache.get(key) || '这段暂时没有需要补充的背景。');
    display(panel, '停留片刻即可查看当前段落的解读。');
    timer = setTimeout(generate, delay);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && target && !cache.has(target.key)) schedule(0);
  });
  return schedule;
}
