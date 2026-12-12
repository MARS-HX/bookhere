import {hasIOSModels, iosModelPanel, iosModelRows, iosModelFlags, changeIOSModel, iosCompanionModel} from './mobile/ios-models.js';
import { clearPdf, showPdf, pdfPageImage } from './pdf-preview.js';
import { createPager, speechLocation } from './pagination.js';
import { createOnboarding } from './onboarding.js';
import { createReadingCompanion, renderCompanionAnswer } from './reading-companion.js';
import { interfaceLanguage, interfaceText, translateInterface } from './interface-language.js';
const app = document.querySelector('#app');
const file = document.querySelector('#file');
const toast = document.querySelector('#toast');
const manager = document.querySelector('#book-manager');
const pageJump = document.querySelector('#page-jump');
const reference = document.querySelector('#reading-reference');
const audioCache = document.querySelector('#audio-cache');
const androidSpeech = window.BookHereAndroid;
const iosVolume = window.webkit?.messageHandlers?.bookHereVolume;
const nativePlayback = Boolean(androidSpeech?.playAudio);
const mobile = location.hostname === '127.0.0.1' ? await import('/mobile/local-api.js') : null;
if (mobile) mobile.configureMobileFilePicker(file);
translateInterface(Boolean(mobile));
function systemVoices() {
  if (androidSpeech) {
    try { return JSON.parse(androidSpeech.voices()); } catch { return []; }
  }
  return window.speechSynthesis?.getVoices() || [];
}
const enc = value => String(value ?? '').replace(/[<>&"']/g, letter => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;' })[letter]);
const paths = {
  book:'<path d="M3 5h5a4 4 0 0 1 4 4v12a4 4 0 0 0-4-4H3zM21 5h-5a4 4 0 0 0-4 4v12a4 4 0 0 1 4-4h5z"/>',
  shelf:'<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="8" y="4" width="5" height="16" rx="1"/><path d="m14 5 5-1 3 15-5 1z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sound:'<path d="M3 14v-3a9 9 0 0 1 18 0v3M3 13h4v7H5a2 2 0 0 1-2-2zm18 0h-4v7h2a2 2 0 0 0 2-2z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  left:'<path d="m14 6-6 6 6 6"/>',
  right:'<path d="m10 6 6 6-6 6"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1"/>',
  type:'<path d="M3 18 9 5l6 13M5 14h8m3-2a3 3 0 0 1 5 2v4m0-3c-6-2-6 5 0 3"/>',
  play:'<path d="m8 5 12 7-12 7z" fill="currentColor"/>',
  pause:'<path d="M9 5v14m6-14v14" stroke-width="3"/>',
  stop:'<rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor"/>',
  back:'<path d="m12 5-7 7 7 7m-7-7h15"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  more:'<path d="M5 12h.1m6.9 0h.1m6.9 0h.1" stroke-width="3"/>',
  fullscreen:'<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  settings:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="var(--panel)"/><circle cx="16" cy="12" r="2" fill="var(--panel)"/><circle cx="9" cy="18" r="2" fill="var(--panel)"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const button = (action, text, glyph, classes = '') => `<button type="button" class="button ${classes}" data-action="${action}" title="${text}" aria-label="${text}">${glyph ? icon(glyph) : ''}${classes.includes('icon') ? '' : `<span>${text}</span>`}</button>`;
const stored = (key, fallback) => {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { return fallback; }
};
const defaultAppearance = { size:21, font:'serif', theme:'paper', line:1.95, paragraph:1,
  width:740, weight:'normal', align:'start', indent:false, interface:'light', mode:'scroll', volumePaging:false };
const appearance = stored('bookhere.appearance', { ...defaultAppearance });
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const speech = stored('bookhere.speech', { provider:'system', voice:'', rate:1, pitch:0, emotion:'neutral' });
let providers = [{ id:'system', name:'系统语音', configured:true, pitch:true }];
const preferredVoices = stored('bookhere.voices', {});
const voiceLists = new Map();
if (speech.voice) preferredVoices[speech.provider] ??= speech.voice;
let shelf = [], page = 'shelf', search = '', order = 'added', current, chapter, chapterIndex, drawer = '', segmentIndex = 0;
let categoryFilter = '';
let tutorial;
let tutorialSnapshot;
let immersive = false;
let selectedReferenceText = '';
let selectedPassage = '';
function currentExcerpt() {
  const { block, offset } = currentLocation();
  return chapter.blocks.slice(block, block + 4).map((item, index) =>
    (item.text || '').slice(index ? 0 : offset, (index ? 0 : offset) + 1200)
  ).filter(Boolean).join('\n').slice(0,1200).trim();
}
function manualExcerpt() {
  return selectedPassage || currentExcerpt();
}
function refreshExcerptPreview() {
  const preview = document.querySelector('[data-excerpt-preview]');
  if (!preview || !companionOpen || !chapter || !preview.parentElement.open) return;
  const image = document.querySelector('[name=includePage]')?.checked;
  preview.textContent = image ? interfaceText('仅附当前页图像') : manualExcerpt();
  preview.nextElementSibling.hidden = !selectedPassage || image;
}
document.addEventListener('toggle', event => {
  if (event.target.matches('.companion-disclosure')) refreshExcerptPreview();
}, true);

let navigation = 0, run, audioContext, toastTimer, scrollTimer, position, savePending = Promise.resolve();
let pdfOriginal = false;
let readerToolsExpanded = false;
let companionOpen = false;
let autoNotes = false;
let notesExpanded = false;

function showAutoNotes(enabled, expanded = false) {
  const dock = document.querySelector('.auto-notes');
  if (!dock) return;
  autoNotes = enabled;
  dock.hidden = !enabled;
  notesExpanded = enabled && expanded;
  dock.classList.toggle('reading-companion', notesExpanded);
  dock.closest('.reader').classList.toggle('notes-expanded', notesExpanded);
  const toggle = dock.querySelector('[data-action="notes-toggle"]');
  toggle.setAttribute('aria-expanded', String(notesExpanded));
  toggle.setAttribute('aria-label', notesExpanded ? '收起旁注' : '展开旁注');
  if (!enabled) dock.classList.remove('note-top');
  dock.closest('.reader').classList.toggle('has-auto-notes', enabled);
  updateCompanion();
}
const companionChats = new Map();

function mobileChat() {
  if (!companionChats.has(current.id)) {
    if (companionChats.size >= 16) companionChats.delete(companionChats.keys().next().value);
    companionChats.set(current.id, { turns:[], pending:false, status:'' });
  }
  return companionChats.get(current.id);
}

function paintMobileChat() {
  const form = document.querySelector('[data-companion-question]');
  if (!form || !current) return;
  const chat = mobileChat();
  const list = form.querySelector('.companion-messages');
  list.replaceChildren();
  for (const { question, answer } of chat.turns) {
    for (const [name, message] of [['你', question], ['阅读伴侣', answer]]) {
      if (!message) continue;
      const line = document.createElement(name === '你' ? 'p' : 'div');
      line.className = name === '你' ? 'chat-user' : 'chat-answer';
      if (name === '你') line.textContent = message;
      else renderCompanionAnswer(line, message);
      line.setAttribute('aria-label', name);
      list.append(line);
    }
  }
  list.scrollTop = list.scrollHeight;
  form.querySelector('[role="status"]').textContent = chat.status;
  form.querySelector('[type="submit"]').disabled = chat.pending;
}

function setMobileCompanion(open) {
  if (!mobile) return;
  companionOpen = open && readerToolsExpanded && !immersive;
  const panel = document.querySelector('#reader-companion');
  if (!panel) return;
  if (companionOpen && autoNotes) showAutoNotes(false);
  panel.hidden = !companionOpen;
  panel.closest('.reader').classList.toggle('mobile-companion-open', companionOpen);
  document.querySelector('.reader-top [data-action="companion"]')
    ?.setAttribute('aria-expanded', String(companionOpen));
  if (companionOpen) {
    paintMobileChat();
    refreshExcerptPreview();
  } else {
    panel.querySelector('textarea:focus, input:focus')?.blur();
  }
  syncVolumePaging();
}

// On iPhone the software keyboard shrinks the visual viewport independently of CSS dvh.
function fitCompanionAboveKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const style = document.documentElement.style;
  const inset = Math.max(0, innerHeight - viewport.offsetTop - viewport.height);
  style.setProperty('--keyboard-inset', inset + 'px');
  style.setProperty('--visible-height', viewport.height + 'px');
}
window.visualViewport?.addEventListener('resize', fitCompanionAboveKeyboard);
window.visualViewport?.addEventListener('scroll', fitCompanionAboveKeyboard);
fitCompanionAboveKeyboard();

function imageOnlyPdf() {
  return current?.fixed === 'pdf' && chapter && !chapter.blocks.some(block => block.text?.trim());
}
let turningPage = false;
const pendingVolumeTurns = [];
let pager;
let readingLocation = { block:0, offset:0 };

async function api(url, options) {
  const response = await (mobile ? mobile.mobileApi(url, options) : fetch(url, options));
  if (!response.ok) {
    let message = `请求失败（${response.status}）`;
    try { message = (await response.json()).error || message; } catch {}
    throw Object.assign(Error(message), { status:response.status });
  }
  return response;
}
const json = (url, options) => api(url, options).then(r => r.json());
const write = (method, body) => ({ method, headers: { 'Content-Type':'application/json' }, body:JSON.stringify(body) });
const companionEndpoint = '/api/reading-companion';
let companionSettings = mobile || location.protocol === 'bookhere:' ?
  await json(companionEndpoint).catch(() => null) : null;
const updateCompanion = createReadingCompanion(
  async (passage, signal) => {
    if (!mobile) return json(companionEndpoint, { ...write('POST', passage), signal });
    const question = interfaceLanguage() === 'en' ? 'Comment on this passage in English unless instructed otherwise.' : '请按旁注要求评论这段摘录。';
    const result = await json(companionEndpoint, { ...write('POST', { autoNote:true, question, excerpt:passage.excerpt }), signal });
    return { note:result.answer };
  },
  () => {
    if (!current || !chapter || tutorial?.running) return null;
    if (mobile && (!notesExpanded || !companionSettings?.enabled || imageOnlyPdf())) return null;
    const excerpt = currentExcerpt();
    if (mobile) return excerpt && { excerpt, book:current.id, chapterIndex };
    return excerpt && { title:current.title, chapter:chapter.title, excerpt, model:companionSettings.model,
      provider:companionSettings.provider, endpoint:companionSettings.endpoint, prompt:companionSettings.prompt };
  }
);

function notify(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function cover(book) {
  const theme = ['sea','hill','night'].includes(book.coverTheme) ? book.coverTheme : '';
  return `<div class="cover ${theme}">${book.cover ? `<img alt="" src="${enc(book.cover)}" loading="lazy">` :
    `<div class="cover-inner"><span>${enc(book.series || book.format)}</span><strong>${enc(book.title)}</strong><i>${theme ? ['Letters from the Tide','A Quiet Season','Night Atlas'][['sea','hill','night'].indexOf(theme)] : enc(book.author)}</i></div>`}</div>`;
}

function nav(id, text, glyph) {
  return `<button class="navlink ${page === id ? 'active' : ''}" data-action="${id}" aria-label="${text}" title="${text}">${icon(glyph)}<span>${text}</span></button>`;
}
function categories() {
  return [...new Set(shelf.map(book => book.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
}
function inCategory(book) {
  return !categoryFilter || categoryFilter === 'none' && !book.category || categoryFilter === `category:${book.category}`;
}
function renderShelf() {
  queueMicrotask(() => updateCompanion());
  stopVoicePreview();
  immersive = false;
  syncVolumePaging();
  pager = null;
  clearPdf();
  document.title = mobile && interfaceLanguage() === 'en' ? 'BookHere' : '此书 · 阅读器';
  const libraryPage = page === 'shelf' || page === 'recent';
  const names = categories();
  if (categoryFilter.startsWith('category:') && !names.includes(categoryFilter.slice(9))) categoryFilter = '';
  const latest = [...shelf].filter(book => book.progress).sort(compareProgress)[0] || shelf[0];
  app.innerHTML = `<div class="shell"><aside class="sidebar">
    <div class="brand"><div class="logo">${icon('book')}</div><div><strong>此书</strong><small>CISHU</small></div></div>
    <nav aria-label="主导航"><p class="nav-caption">阅读</p>${nav('shelf','我的书架','shelf')}${nav('recent','最近阅读','clock')}</nav>
    <div class="side-foot">${companionSettings ? nav('companion-settings','阅读伴侣','book') : ''}${nav('preferences','朗读设置','sound')}${nav('display','界面设置','settings')}</div>
    </aside><main class="workspace">
    <header class="pagehead"><div><h1>${({ shelf:'我的书架',recent:'最近阅读',preferences:'朗读设置',display:'界面设置','companion-settings':'阅读伴侣' })[page]}</h1>
    ${page === 'shelf' ? `<p>共 ${shelf.length} 本书</p>` : ''}</div>
    ${libraryPage ? `<div class="actions"><label class="search">${icon('search')}<input id="search" type="search" placeholder="搜索书籍" aria-label="搜索书籍" value="${enc(search)}"></label>${button('import','导入书籍','plus','primary')}</div>` : ''}
    </header>
    ${page === 'preferences' ? `<div class="settings-card"><h2>语音服务</h2>${speechFields()}</div>` : page === 'display' ? displaySettings() :
      page === 'companion-settings' ? companionFields() :
      `${latest && page === 'shelf' ? `<section class="hero"><div><div class="hero-kicker">${icon(latest.progress ? 'clock' : 'book')} ${latest.progress ? '继续阅读' : '开始阅读'}</div>
      <h2 class="hero-title">${enc(latest.title)}</h2><p>${enc(latest.author)} · ${enc(latest.chapters[latest.progress?.chapter || 0]?.title)}</p>
      <button class="button" data-book="${enc(latest.id)}">${latest.progress ? '回到书页' : '打开书籍'} ${icon('right')}</button></div>
      <div class="hero-art" aria-hidden="true">${cover(latest)}</div></section>` : ''}
      <div class="sectionhead"><h2>${page === 'recent' ? '阅读记录' : '全部书籍'}</h2><div class="actions shelf-filters">
      ${page === 'shelf' ? `<select id="category-filter" aria-label="按分类筛选">${options([
        ['', '全部分类'], ['none','未分类'], ...names.map(name=>['category:' + name,name])
      ],categoryFilter)}</select>` : ''}
      <select id="order" aria-label="书籍排序"><option value="added">最近添加</option><option value="read">最近阅读</option><option value="title">书名</option></select></div></div>
      <section id="books" class="books" aria-label="书籍"></section>`}
    </main></div>`;
  const sort = document.querySelector('#order');
  if (page === 'companion-settings') configureCompanionForm();
  if (sort) sort.value = page === 'recent' ? 'read' : order;
  renderBooks();
  applyAppearance();
  tutorial?.refresh();
  if (page === 'preferences') void loadVoiceChoices();
}
const compareProgress = (a,b) => (Date.parse(b.progress?.updatedAt) || 0) - (Date.parse(a.progress?.updatedAt) || 0);
function renderBooks() {
  const grid = document.querySelector('#books');
  if (!grid) return;
  const hero = document.querySelector('.hero');
  if (hero) hero.hidden = Boolean(categoryFilter);
  const needle = search.trim().toLocaleLowerCase();
  let books = shelf.filter(book => (page === 'recent' ? book.progress : inCategory(book)) &&
    `${book.title} ${book.author} ${book.format} ${book.category || ''}`.toLocaleLowerCase().includes(needle));
  const sort = document.querySelector('#order').value;
  if (sort === 'title') books.sort((a,b) => a.title.localeCompare(b.title,'zh-CN'));
  if (sort === 'read') books.sort(compareProgress);
  grid.innerHTML = books.map(book => `<article class="book-tile"><button class="bookcard" data-book="${enc(book.id)}">
    ${cover(book)}<h3>${enc(book.title)}</h3><p>${enc(book.author)}</p><footer><span>${enc(book.category || book.format)}</span><span>${book.progress ? enc(book.chapters[book.progress.chapter]?.title) : '未阅读'}</span></footer></button>
    <button type="button" class="button icon book-manage" data-manage="${enc(book.id)}" aria-label="管理《${enc(book.title)}》" title="管理书籍">${icon('more')}</button></article>`).join('') ||
    `<div class="empty">${needle ? '没有找到匹配的书籍。' : page === 'recent' ? '这里还没有阅读记录。' : '此分类还没有书籍。'}</div>`;
}

function manageBook(id) {
  const book = shelf.find(item => item.id === id);
  if (!book) return;
  manager.dataset.book = id;
  manager.innerHTML = `<header class="manager-heading"><h2 id="book-manager-title">管理书籍</h2>
    ${button('manager-close','关闭','close','icon')}</header>
    <form id="book-details">
      <label class="field">书名<input name="title" value="${enc(book.title)}" maxlength="160" required></label>
      <label class="field">作者<input name="author" value="${enc(book.author)}" maxlength="160"></label>
      <label class="field">分类<input name="category" list="book-categories" value="${enc(book.category)}" maxlength="40" placeholder="输入新分类，或选择已有分类"></label>
      <datalist id="book-categories">${options(categories().map(name=>[name,name]),'')}</datalist>
      <div class="manager-actions"><button type="button" class="button danger" data-action="manager-delete">删除书籍</button>
      <button type="submit" class="button primary">保存</button></div>
    </form>
    <section id="book-delete-confirm" hidden>
      <p>删除《${enc(book.title)}》？${book.format === '示例' ? '示例书会从书架移除，阅读进度和朗读缓存也会清除。' : '书架副本、阅读进度和已缓存的朗读音频会一起删除。导入前的原文件不受影响。'}</p>
      <div class="manager-actions"><button type="button" class="button" data-action="manager-delete-cancel">取消</button>
      <button type="button" class="button danger" data-action="manager-delete-confirm">确认删除</button></div>
    </section><p class="help" id="book-manager-status" role="status" hidden></p>`;
  manager.showModal();
}

function finishManagement(id, book) {
  manager.close();
  shelf = book ? shelf.map(item => item.id === id ? book : item) : shelf.filter(item => item.id !== id);
  renderShelf();
  (document.querySelector(`[data-manage="${id}"]`) || document.querySelector('[data-action="import"]'))?.focus({ preventScroll:true });
}

async function updateManagedBook(method, trigger, input) {
  if (manager.dataset.busy) return;
  const id = manager.dataset.book;
  const status = manager.querySelector('#book-manager-status');
  manager.dataset.busy = 'true';
  trigger.disabled = true;
  status.hidden = false;
  status.textContent = method === 'DELETE' ? '正在删除…' : '正在保存…';
  try {
    const url = `/api/books/${id}`;
    let book;
    if (method === 'DELETE') await api(url,{ method });
    else book = await json(url,write(method,input));
    finishManagement(id,book);
    notify(book ? '书籍信息已保存。' : '已从书架删除。');
  } catch (error) {
    status.textContent = error.message;
  } finally {
    delete manager.dataset.busy;
    trigger.disabled = false;
  }
}

manager.addEventListener('submit', event => {
  event.preventDefault();
  if (event.submitter?.disabled) return;
  const trigger = event.submitter || event.target.querySelector('[type="submit"]');
  void updateManagedBook('PATCH',trigger,Object.fromEntries(new FormData(event.target)));
});
manager.addEventListener('click', event => {
  const trigger = event.target.closest('button[data-action]');
  if (!trigger || trigger.disabled || manager.dataset.busy) return;
  const action = trigger.dataset.action;
  if (action === 'manager-close') manager.close();
  if (action === 'manager-delete' || action === 'manager-delete-cancel') {
    const deleting = action === 'manager-delete';
    manager.querySelector('#book-details').hidden = deleting;
    manager.querySelector('#book-delete-confirm').hidden = !deleting;
    manager.querySelector(deleting ? '[data-action="manager-delete-cancel"]' : '[data-action="manager-delete"]').focus();
  }
  if (action === 'manager-delete-confirm') void updateManagedBook('DELETE',trigger);
});
manager.addEventListener('cancel', event => { if (manager.dataset.busy) event.preventDefault(); });

const fonts = { serif:'Georgia,"Songti SC",SimSun,serif', sans:'Inter,"Microsoft YaHei",sans-serif',
  kai:'"Kaiti SC",KaiTi,STKaiti,serif', modern:'"Noto Serif CJK SC","Source Han Serif SC",SimSun,serif',
  mono:'Consolas,"Microsoft YaHei",monospace' };
const themes = [['paper','纸白'],['sepia','暖纸'],['eye','护眼'],['mist','雾蓝'],['night','夜间'],['ink','墨黑']];
const options = (values, chosen) => values.map(([value,label]) => `<option value="${enc(value)}" ${value === chosen ? 'selected' : ''}>${enc(label)}</option>`).join('');
function speechFields() {
  const provider = providers.find(item => item.id === speech.provider) || providers[0];
  const system = provider.id === 'system';
  const minRate = provider.minRate ?? .5;
  const maxRate = provider.maxRate ?? 2;
  const rate = Math.min(maxRate, Math.max(minRate, speech.rate));
  const voices = systemVoices();
  const deviceModels = providers.filter(item => item.offline);
  const cloning = ['hojo','device-zipvoice'].includes(provider.id);
  const emotions = [['neutral','自然'],['cheerful','轻快'],['sad','悲伤'],['gentle','温柔'],['serious','严肃'],
    ['excited','兴奋'],['calm','平静'],['narration-professional','专业旁白']];
  return `<label class="field">语音服务<select data-speech="provider">${options(providers.map(item => [item.id,item.name + (item.configured ? '' : item.offline ? '（未安装）' : '（未配置）')]),provider.id)}</select></label>
  ${hasIOSModels ? iosModelPanel(provider.id) : ''}
  ${system ? `<label class="field">系统音色<select data-speech="voice">${options([['','自动匹配语言'], ...voices.map(item => [item.voiceURI,item.name + ' · ' + item.lang])],speech.voice)}</select></label>` :
    `<label class="field">音色<select data-speech="voice" id="cloud-voices" aria-label="音色" disabled><option>正在准备音色…</option></select></label><p class="help" id="voice-status" role="status" hidden></p><button type="button" class="button" data-action="reload-voices" hidden>重试加载音色</button>`}
  ${provider.offline || ['hojo','kokoro'].includes(provider.id) ? `<div class="voice-preview">
    <button type="button" class="button" data-action="preview-voice" disabled>试听所选音色</button>
    <p class="help">同语言试听使用相同文本 · 自然 · 1×</p>
    <audio controls preload="none" aria-label="音色试听" hidden></audio>
    <p class="help" data-preview-status role="status"></p>
  </div>` : ''}
  ${cloning && provider.configured ? `<details class="clone-voice-settings">
    <summary>添加参考录音</summary>
    <form data-clone-voice>
      <p class="help">选择自己录制或已获授权的单人录音。建议 3–10 秒，少背景声。${provider.offline ? '参考音频和文字保存到手机本机。' : '服务保留音色特征和参考文字。'}</p>
      <label class="field">音色名称<input name="name" maxlength="40" required></label>
      <label class="field">参考录音<input name="audio" type="file" accept="audio/*,video/mp4" required></label>
      <label class="field">录音中说出的文字<textarea name="transcript" rows="3" maxlength="200" required></textarea></label>
      <button class="button primary" type="submit">生成音色</button>
      <p class="help" data-clone-status role="status"></p>
    </form>
  </details><button class="button danger" type="button" data-action="delete-cloned-voice" disabled>删除所选音色</button>` : ''}
  <label class="field">语速 <span><span data-output="rate">${rate}</span>×</span><input data-speech="rate" type="range" min="${minRate}" max="${maxRate}" step=".05" value="${rate}"></label>
  <label class="field">语调 <span><span data-output="pitch">${speech.pitch}</span> 半音</span><input data-speech="pitch" type="range" min="-6" max="6" step="1" value="${speech.pitch}" ${provider.pitch ? '' : 'disabled'}></label>
  <label class="field">情感<select data-speech="emotion" ${provider.emotion ? '' : 'disabled'}>${options(emotions,speech.emotion)}</select></label>
  ${provider.editable && !provider.offline ? `${button('api-config','配置 API','settings')}<section id="tts-config" hidden></section>` : ''}
  <p class="help">${system ? '使用设备提供的可用音色。系统朗读不会生成音频文件。' : provider.offline ? '模型在手机上运行，生成的音频可在语音缓存中管理。' : !provider.configured ? '请先配置所选服务。' : '按段提交文字给语音服务，生成的音频保存在本机。可用情感因模型或音色而异。'}</p>
  ${!hasIOSModels && deviceModels.length ? `<section class="offline-models" aria-label="手机离线模型">
    <h3>手机离线模型</h3>
    ${deviceModels.map(item => `<div class="cache-row"><div><strong>${enc(item.name.replace('手机离线 · ',''))}</strong>
      <small>${item.configured ? '已下载' : item.id === 'device-kokoro' ? '约 140 MiB · 中文和英文' : '约 156 MiB · ZipVoice INT8'}</small></div>
      <div class="actions"><button type="button" class="button" data-action="download-offline-model" data-model="${enc(item.id.slice(7))}" ${item.configured || offlineDownload ? 'disabled' : ''}>${item.configured ? '已安装' : '下载'}</button>
      ${item.configured ? '' : `<button type="button" class="button" data-action="download-offline-model" data-model="${enc(item.id.slice(7))}" data-import-model ${offlineDownload ? 'disabled' : ''}>导入</button>`}</div></div>`).join('')}
    <p class="help offline-model-status" role="status">${enc(offlineDownloadText)}</p>
  </section>` : ''}
  ${button('audio-cache','管理语音缓存',null)}`;
}
let offlineDownload = '';
let offlineDownloadText = '';
window.addEventListener('bookhereiosmodelstatus', () => {
  const model = iosCompanionModel();
  if (companionSettings && typeof model.installed === 'boolean') {
    companionSettings.localInstalled = model.installed;
    if (companionSettings.provider === 'local') {
      companionSettings.ready = model.installed;
      if (!model.installed) {
        companionSettings.enabled = false;
        companionChats.clear();
      }
      paintCompanionToggle();
    }
  }
  const settings = app.querySelector('[data-companion-settings]');
  if (settings?.elements.provider.value === 'local') paintCompanionActions(settings);
  const flags = iosModelFlags();
  let changed = false;
  for (const provider of providers.filter(p => p.offline)) {
    const ready = flags[provider.id.slice(7)];
    if (provider.configured === ready) continue;
    provider.configured = ready;
    voiceLists.delete(provider.id);
    changed = true;
    if (!ready && speech.provider === provider.id) {
      stopVoicePreview();
      stop();
      speech.provider = 'system';
      rememberVoice(preferredVoices.system || '');
    }
  }
  if (changed && current && drawer === 'speech') paintDrawer();
  else if (changed && !current && page === 'preferences') renderShelf();
  else {
    const list = document.querySelector('[data-ios-model-list]');
    if (list) list.innerHTML = iosModelRows(speech.provider);
  }
});
function paintOfflineProgress(message) {
  offlineDownloadText = message;
  const status = document.querySelector('.offline-model-status');
  if (status) status.textContent = message;
}
window.addEventListener('bookhereofflineprogress', event => {
  if (event.detail.model === offlineDownload) paintOfflineProgress(`下载并校验模型 · ${event.detail.percent}%`);
});
async function downloadOfflineModel(model, importing) {
  if (offlineDownload) return;
  offlineDownload = model;
  paintOfflineProgress(importing ? '请选择已下载的模型包…' : '正在下载模型…');
  document.querySelectorAll('[data-action="download-offline-model"]').forEach(button => { button.disabled = true; });
  try {
    const result = await json('/api/tts/models/' + encodeURIComponent(model), write('POST', { import:importing }));
    if (result.cancelled) { paintOfflineProgress(''); return; }
    providers = await json('/api/tts/providers');
    voiceLists.delete('device-' + model);
    paintOfflineProgress('模型已安装，可在语音服务中选择。');
  } catch (error) { paintOfflineProgress(error.message); }
  finally {
    offlineDownload = '';
    if (current && drawer === 'speech') paintDrawer();
    if (!current && page === 'preferences') renderShelf();
  }
}
function displayVoices(provider, container, data, error) {
  const select = container.querySelector('#cloud-voices');
  const status = container.querySelector('#voice-status');
  const retry = container.querySelector('[data-action="reload-voices"]');
  const preview = container.querySelector('[data-action="preview-voice"]');
  const remove = container.querySelector('[data-action="delete-cloned-voice"]');
  retry.hidden = !error;
  status.hidden = false;
  select.disabled = true;
  if (preview) preview.disabled = true;
  if (remove) remove.disabled = true;
  if (error) {
    select.innerHTML = '<option>读取音色失败</option>';
    status.textContent = error.message;
    return;
  }
  if (!data.voices.length) {
    const clone = ['hojo','device-zipvoice'].includes(provider.id);
    select.innerHTML = `<option>${provider.configured ? (clone ? '请先添加参考录音' : '没有可选音色') : provider.offline ? '下载模型后加载音色' : '配置 API 后加载音色'}</option>`;
    if (clone) rememberVoice('');
    status.hidden = true;
    return;
  }
  const preferred = preferredVoices[provider.id] ?? speech.voice;
  const selected = data.voices.find(voice => voice.id === preferred) ||
    data.voices.find(voice => voice.id === provider.voice) || data.voices[0];
  const groups = new Map();
  for (const { id, label, group = '' } of data.voices) {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push([id,label]);
  }
  select.innerHTML = [...groups].map(([group, voices]) => {
    const choices = options(voices, selected.id);
    return group ? `<optgroup label="${enc(group)}">${choices}</optgroup>` : choices;
  }).join('');
  select.disabled = false;
  if (preview) preview.disabled = false;
  if (remove) remove.disabled = false;
  rememberVoice(selected.id);
  const statusText = { preset:'服务商预设音色', account:'账户可用音色', default:'服务配置的默认音色', local:'已连接本地服务' };
  status.textContent = statusText[data.source] || '';
}

let voicePreview;
function stopVoicePreview() {
  if (!voicePreview) return;
  const { audio, trigger, status, url, controller } = voicePreview;
  voicePreview = null;
  controller.abort();
  audio.pause();
  audio.removeAttribute('src');
  audio.hidden = true;
  if (url) URL.revokeObjectURL(url);
  status.textContent = '';
  trigger.disabled = Boolean(trigger.closest('.voice-preview')?.parentElement.querySelector('#cloud-voices')?.disabled);
}
async function playVoicePreview(trigger) {
  stopVoicePreview();
  stop();
  const container = trigger.closest('.voice-preview');
  const audio = container.querySelector('audio');
  const status = container.querySelector('[data-preview-status]');
  const voice = speech.voice;
  const active = { audio, trigger, status, controller:new AbortController() };
  voicePreview = active;
  trigger.disabled = true;
  status.textContent = '正在生成试听…';
  try {
    const reply = await api('/api/tts/config/' + encodeURIComponent(speech.provider) + '/preview', {
      ...write('POST', { voice }), signal:active.controller.signal
    });
    const clip = await reply.blob();
    if (voicePreview !== active) return;
    active.url = URL.createObjectURL(clip);
    audio.src = active.url;
    audio.hidden = false;
    status.textContent = '';
    await audio.play().catch(() => {
      if (voicePreview === active) status.textContent = '点击播放按钮试听。';
    });
  } catch (error) {
    if (voicePreview === active) status.textContent = error.message;
  } finally {
    if (voicePreview === active) trigger.disabled = false;
  }
}

function rememberVoice(voice) {
  speech.voice = voice;
  preferredVoices[speech.provider] = voice;
  localStorage.setItem('bookhere.voices', JSON.stringify(preferredVoices));
  localStorage.setItem('bookhere.speech', JSON.stringify(speech));
}

async function loadVoiceChoices(reload = false) {
  const select = document.querySelector('#cloud-voices');
  if (!select) return;
  const container = select.closest('.drawer,.settings-card');
  const provider = providers.find(item => item.id === speech.provider);
  if (!provider) return;
  if (!provider.configured || !provider.editable) {
    const voices = provider.configured && provider.voice ? [{ id:provider.voice, label:'默认音色' }] : [];
    displayVoices(provider, container, { voices, source:'default' });
    return;
  }

  let request = voiceLists.get(provider.id);
  if (!request || reload) {
    select.disabled = true;
    select.innerHTML = '<option>正在读取音色…</option>';
    container.querySelector('[data-action="reload-voices"]').hidden = true;
    request = json('/api/tts/config/' + encodeURIComponent(provider.id) + '/voices');
    voiceLists.set(provider.id, request);
  }
  const isCurrent = () => select.isConnected && speech.provider === provider.id && voiceLists.get(provider.id) === request;
  try {
    const data = await request;
    if (isCurrent()) displayVoices(provider, container, data);
  } catch (error) {
    if (isCurrent()) displayVoices(provider, container, null, error);
  }
}

async function toggleApiConfig() {
  const container = document.querySelector('#tts-config');
  if (!container) return;
  container.hidden = !container.hidden;
  if (container.hidden) {
    container.replaceChildren();
    return;
  }
  const id = speech.provider;
  container.textContent = '正在读取配置…';
  try {
    const { fields } = await json('/api/tts/config/' + encodeURIComponent(id));
    if (!container.isConnected || container.hidden) return;
    container.innerHTML = `<form data-tts-provider="${enc(id)}">
      ${fields.map(field => `<label class="field">${enc(field.label)}<input name="${enc(field.key)}" maxlength="2048"
        type="${field.secret ? 'password' : 'text'}"
        ${field.secret ? `autocomplete="new-password" placeholder="${field.stored ? '已有密钥，留空保留' : '输入密钥'}"` : `value="${enc(field.value)}"`}>
      </label>${field.secret && field.stored ? `<label class="field-inline"><input type="checkbox" data-clear-key="${enc(field.key)}"> 清除现有密钥</label>` : ''}`).join('')}
      <div class="actions"><button class="button primary" type="submit">保存 API 配置</button>
      ${id === 'mimo' ? button('check-mimo','测试已保存的连接',null) : ''}</div>
      ${id === 'mimo' ? '<p class="help" data-mimo-status role="status" hidden></p>' : ''}
    </form>`;
  } catch (error) {
    if (container.isConnected) container.textContent = error.message;
  }
}

const cacheEndpoint = id => '/api/tts/cache' + (id ? '/' + encodeURIComponent(id) : '');
function cacheSize(bytes) {
  if (!bytes) return '0 B';
  return bytes < 1024 * 1024
    ? `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`
    : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
async function readAudioCache(id, message = '') {
  const status = audioCache.querySelector('[role="status"]');
  const rows = audioCache.querySelector('.cache-rows');
  status.textContent = '正在统计语音缓存…';
  rows.replaceChildren();
  try {
    const { book, total } = await json(cacheEndpoint(id));
    const row = (label, scope, stats) => `<div class="cache-row">
      <div><strong>${label}</strong><small>${cacheSize(stats.bytes)} · ${stats.count} 段</small></div>
      <button class="button danger" type="button" data-cache-clear="${scope}" ${stats.count ? '' : 'disabled'}>清理${label}</button>
    </div>`;
    rows.innerHTML = (book ? row('当前书','book',book) : '') + row('全部语音', 'all', total);
    status.textContent = message;
  } catch (error) { status.textContent = error.message; }
}
function openAudioCache() {
  audioCache.dataset.book = current?.id || '';
  audioCache.innerHTML = `<div class="manager-heading"><h2 id="audio-cache-title">语音缓存</h2>
    <button type="button" class="button" data-cache-close autofocus>关闭</button></div>
    <p class="help">清理后，重新朗读时会再次生成音频。书籍和阅读进度会保留。</p>
    <div class="cache-rows"></div>
    <div class="cache-confirm" hidden><p data-cache-question></p><div class="manager-actions">
      <button class="button" type="button" data-cache-cancel>取消</button>
      <button class="button danger" type="button" data-cache-confirm>确认清理</button>
    </div></div><p class="help" role="status"></p>`;
  audioCache.showModal();
  void readAudioCache(audioCache.dataset.book);
}
audioCache.addEventListener('cancel', event => {
  if (audioCache.dataset.busy) event.preventDefault();
});
audioCache.addEventListener('click', async event => {
  const trigger = event.target.closest('button');
  if (!trigger || audioCache.dataset.busy) return;
  if ('cacheClose' in trigger.dataset) { audioCache.close(); return; }
  const confirmation = audioCache.querySelector('.cache-confirm');
  if (trigger.dataset.cacheClear) {
    confirmation.dataset.scope = trigger.dataset.cacheClear;
    confirmation.querySelector('[data-cache-question]').textContent = trigger.dataset.cacheClear === 'book'
      ? '清理当前书的所有生成音频？' : '清理所有书籍的生成音频？';
    confirmation.hidden = false;
    confirmation.querySelector('[data-cache-cancel]').focus();
    return;
  }
  if ('cacheCancel' in trigger.dataset) { confirmation.hidden = true; return; }
  if (!('cacheConfirm' in trigger.dataset) || confirmation.hidden) return;
  const book = audioCache.dataset.book;
  const id = confirmation.dataset.scope === 'book' ? book : '';
  confirmation.hidden = true;
  audioCache.dataset.busy = 'true';
  const close = audioCache.querySelector('[data-cache-close]');
  close.disabled = true;
  audioCache.querySelectorAll('[data-cache-clear]').forEach(button => { button.disabled = true; });
  audioCache.querySelector('[role="status"]').textContent = '正在清理语音缓存…';
  stop();
  let message = '语音缓存已清理。';
  try { await api(cacheEndpoint(id), { method:'DELETE' }); }
  catch (error) { message = error.message; }
  await readAudioCache(book, message);
  delete audioCache.dataset.busy;
  close.disabled = false;
  close.focus();
});

app.addEventListener('submit', async event => {
  const form = event.target;
  if ('companionQuestion' in form.dataset) {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled || !companionOpen || !companionSettings?.enabled || !current || !chapter) return;
    const chat = mobileChat();
    if (chat.pending) return;
    const question = form.elements.question.value.trim();
    const excerpt = manualExcerpt();
    const answer = form.querySelector('[role="status"]');
    if (!question) { answer.textContent = '请输入问题。'; return; }
    const payload = { question, excerpt, history:chat.turns.filter(turn => turn.answer).slice(-3)
      .map(turn => ({ question:turn.question, answer:turn.answer.slice(0, 800) })) };
    const includePage = form.elements.includePage;
    if (imageOnlyPdf() && !includePage?.checked) {
      answer.textContent = '请先勾选随问题发送当前页图像。';
      return;
    }
    if (includePage?.checked) {
      const bookId = current.id;
      const page = chapterIndex + 1;
      submit.disabled = true;
      answer.textContent = '正在生成清晰的页面图像…';
      try {
        payload.image = await pdfPageImage(document.querySelector('#pdf-page'), page,
          () => api(`/api/books/${enc(bookId)}/source`).then(response => response.arrayBuffer()));
        if (!form.isConnected || !companionOpen || current?.id !== bookId || chapterIndex + 1 !== page) return;
        payload.excerpt = '';
        includePage.checked = false;
        refreshExcerptPreview();
      } catch (error) {
        answer.textContent = error.message;
        return;
      } finally {
        submit.disabled = false;
      }
    } else if (!excerpt) {
      answer.textContent = '当前页没有可发送的正文。';
      return;
    }
    const bookId = current.id;
    const turn = { question, answer:'' };
    chat.turns.push(turn);
    if (chat.turns.length > 30) chat.turns.shift();
    chat.pending = true;
    chat.status = companionSettings.provider === 'local' ? '正在本机生成回答…' : '正在请求回答…';
    form.elements.question.value = '';
    paintMobileChat();
    try {
      const result = await json(companionEndpoint, write('POST', payload));
      turn.answer = result.answer;
      chat.status = result.truncated ? '回答达到输出上限，可以继续追问。' : '';
    } catch (error) {
      chat.turns = chat.turns.filter(item => item !== turn);
      chat.status = error.message;
      if (form.isConnected && !form.elements.question.value) form.elements.question.value = question;
    } finally {
      chat.pending = false;
      if (current?.id === bookId) paintMobileChat();
    }
    return;
  }
  if ('companionSettings' in form.dataset) {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled) return;
    form.dataset.saving = 'true';
    paintCompanionActions(form);
    try {
      const settings = Object.fromEntries(new FormData(form));
      const inBook = Boolean(form.closest('.companion-onboard'));
      if (inBook || settings.provider === 'local') settings.enabled = true;
      form.elements.provider.disabled = true;
      const next = await json(companionEndpoint, write('PUT', settings));
      // Chat history must stay with the service and account that produced it.
      if (['provider','model','endpoint'].some(key => next[key] !== companionSettings[key]) ||
          settings.apiKey || settings.clearKey) {
        companionChats.clear();
        selectedPassage = '';
        updateCompanion();
      }
      companionSettings = next;
      if (inBook && form.isConnected) {
        const scroll = window.scrollY;
        readingLocation = currentLocation();
        renderReader();
        if (!pager?.paged) window.scrollTo(0,scroll);
        return;
      }
      if (form.isConnected) {
        form.elements.prompt.value = companionSettings.prompt;
        if (mobile) form.elements.notePrompt.value = companionSettings.notePrompt;
        configureCompanionForm();
        paintCompanionToggle();
      }
      notify('模型和提示词已保存。');
    } catch (error) {
      notify(error.message);
    } finally {
      delete form.dataset.saving;
      form.elements.provider.disabled = false;
      if (form.isConnected) paintCompanionActions(form);
    }
    return;
  }
  if ('cloneVoice' in form.dataset) {
    event.preventDefault();
    await importVoiceProfile(form);
    return;
  }
  const id = form.dataset.ttsProvider;
  if (!id) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const values = Object.fromEntries(new FormData(form));
  for (const checkbox of form.querySelectorAll('[data-clear-key]:checked')) values[checkbox.dataset.clearKey] = null;
  submit.disabled = true;
  try {
    const saved = await json('/api/tts/config/' + encodeURIComponent(id), write('PUT', values));
    providers = saved.providers;
    voiceLists.delete(id);
    if (run?.settings.provider === id) stop();
    if (form.isConnected) current ? paintDrawer() : renderShelf();
    notify('API 配置已保存。');
  } catch (error) {
    notify(error.message);
  } finally {
    submit.disabled = false;
  }
});

async function importVoiceProfile(form) {
  const fields = new FormData(form);
  const reference = fields.get('audio');
  const status = form.querySelector('[data-clone-status]');
  const submit = form.querySelector('[type="submit"]');
  const provider = speech.provider;
  if (submit.disabled) return;
  if (!reference?.size || reference.size > 2 * 1024 * 1024) {
    status.textContent = '请上传 2 MB 以内的参考录音。';
    return;
  }
  stopVoicePreview();
  stop();
  submit.disabled = true;
  status.textContent = '正在提取音色…';
  try {
    const data = await reference.arrayBuffer();
    let bytes = new Uint8Array(data);
    const offline = provider === 'device-zipvoice';
    if (offline) {
      const decoder = new OfflineAudioContext(1, 1, 24000);
      const decoded = await decoder.decodeAudioData(data);
      if (decoded.duration < 2 || decoded.duration > 15) throw Error('参考录音须为 2–15 秒。');
      bytes = new Uint8Array(decoded.length * 2);
      const pcm = new DataView(bytes.buffer);
      const channels = Array.from({length:decoded.numberOfChannels}, (_, i) => decoded.getChannelData(i));
      for (let i = 0; i < decoded.length; i++) {
        const sample = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
        pcm.setInt16(i * 2, Math.round(Math.min(1, Math.max(-1,sample)) * 32767), true);
      }
    }
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
    }
    const voice = await json('/api/tts/config/' + encodeURIComponent(provider) + '/voices', write('POST', {
      name:fields.get('name'), transcript:fields.get('transcript'), [offline ? 'pcm' : 'audio']:btoa(chunks.join(''))
    }));
    voiceLists.delete(provider);
    if (!form.isConnected || speech.provider !== provider) return;
    rememberVoice(voice.id);
    await loadVoiceChoices(true);
    form.reset();
    status.textContent = '音色已添加，可以试听或开始朗读。';
  } catch (error) { status.textContent = error.message; }
  finally { submit.disabled = false; }
}

async function deleteVoiceProfile(trigger) {
  const voice = speech.voice;
  const provider = speech.provider;
  const name = document.querySelector('#cloud-voices option:checked')?.textContent;
  if (!voice || !window.confirm(`删除音色「${name}」？`)) return;
  stopVoicePreview();
  stop();
  trigger.disabled = true;
  try {
    await json('/api/tts/config/' + encodeURIComponent(provider) + '/voices', write('POST', { remove:voice }));
    if (speech.provider === provider) rememberVoice('');
    voiceLists.delete(provider);
    if (trigger.isConnected) await loadVoiceChoices(true);
    notify('音色已删除。');
  } catch (error) { trigger.disabled = false; notify(error.message); }
}

async function testMimoConnection(trigger) {
  const status = trigger.closest('form').querySelector('[data-mimo-status]');
  trigger.disabled = true;
  status.hidden = false;
  status.textContent = '正在向 MiMo 查询模型列表…';
  try {
    const result = await json('/api/tts/config/mimo/check', write('POST', {}));
    status.textContent = result.modelListed ? '密钥验证通过，模型列表中有 MiMo TTS。' :
      '密钥验证通过。此地址的模型列表未列出 MiMo TTS。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    trigger.disabled = false;
  }
}

function modelOptions(provider) {
  return companionSettings.providers.find(item => item.id === provider).models
    .map(model => `<option value="${enc(model)}"></option>`).join('');
}

function configureCompanionForm() {
  const form = app.querySelector('[data-companion-settings]');
  if (!form) return;
  const {provider, model, endpoint, apiKey, clearKey} = form.elements;
  const local = provider.value === 'local';
  const custom = provider.value === 'custom';
  const saved = [companionSettings, companionSettings.previousCloud].find(item => item?.provider === provider.value);
  form.querySelector('datalist').innerHTML = modelOptions(provider.value);
  model.value = saved?.model ?? form.querySelector('datalist option')?.value ?? '';
  model.readOnly = local;
  model.closest('label').hidden = local;
  endpoint.value = custom ? saved?.endpoint || '' : '';
  endpoint.required = custom;
  endpoint.closest('label').hidden = !custom;
  apiKey.value = '';
  apiKey.placeholder = saved?.hasKey ? '已保存，留空保留' : '输入所选服务的 API 密钥';
  apiKey.closest('label').hidden = local;
  clearKey.checked = false;
  clearKey.closest('label').hidden = local || !saved?.hasKey;
  for (const field of [apiKey,endpoint,clearKey]) field.disabled = local;
  form.classList.toggle('local-companion', local);
  paintCompanionActions(form);
}

function paintCompanionActions(form) {
  const local = form.elements.provider.value === 'local';
  const same = form.elements.provider.value === companionSettings.provider;
  const row = form.querySelector('[data-companion-model]');
  const model = local && iosCompanionModel();
  row.hidden = !local;
  row.innerHTML = local ? model.html : '';
  const unavailable = local && (model.busy || !(model.installed ?? companionSettings.localInstalled));
  const submit = form.querySelector('[type=submit]');
  const test = form.querySelector('[data-action=companion-test]');
  const busy = Boolean(form.dataset.saving || form.dataset.testing);
  submit.textContent = local || form.closest('.companion-onboard') ? '保存并开启' : '保存设置';
  submit.disabled = busy || unavailable;
  test.disabled = busy || unavailable || !same || !companionSettings.ready;
  const toggle = app.querySelector('.companion-overview [data-action=companion]');
  if (toggle) toggle.disabled = busy || !same || unavailable;
  const edit = app.querySelector('[data-action=companion-edit]');
  if (edit) edit.hidden = !companionSettings.enabled;
}

function paintCompanionToggle() {
  const toggle = document.querySelector('.companion-overview [data-action="companion"]');
  if (!toggle) return;
  const enabled = companionSettings.enabled;
  toggle.setAttribute('aria-pressed', String(enabled));
  toggle.textContent = enabled ? '关闭' : '开启';
  toggle.setAttribute('aria-label', enabled ? (mobile ? '关闭阅读伴侣' : '关闭自动旁注') : (mobile ? '开启阅读伴侣' : '开启自动旁注'));
  toggle.closest('.companion-overview').querySelector('output').textContent = enabled ? '已开启' : '已关闭';
}

function companionFields(inBook = false) {
  const { provider, enabled, providers } = companionSettings;
  return `${inBook ? '' : `<section class="settings-card companion-overview">
    <div><h2>${mobile ? '手动问答' : '自动旁注'} <output>${enabled ? '已开启' : '已关闭'}</output></h2>
    <p class="help">${mobile ? '默认手动提问。在书内可另行同意开启本次阅读的自动旁注。测试配置使用合成摘录。' : '开启后，BookHere 会把当前阅读位置附近的短摘录发送给所选模型。'}</p></div>
    <button class="button primary" type="button" data-action="companion" aria-label="${enabled ? (mobile ? '关闭阅读伴侣' : '关闭自动旁注') : (mobile ? '开启阅读伴侣' : '开启自动旁注')}" aria-pressed="${enabled}">${enabled ? '关闭' : '开启'}</button>
    </section>`}
    <div class="companion-layout">
    <form class="settings-card" data-companion-settings>
      <h2>${providers.some(item => item.id === 'local') ? '模型设置' : '模型与 API'}</h2>
      <div class="companion-grid">
      <label class="field">AI 服务<select name="provider">${options(providers.map(item => [item.id, item.name]), provider)}</select></label>
      <label class="field">模型<input name="model" list="companion-models" maxlength="200" placeholder="选择或输入模型 ID" required></label>
      <datalist id="companion-models"></datalist>
      <label class="field">API 地址<input name="endpoint" type="url" placeholder="https://example.com/v1"></label>
      <label class="field">API 密钥<input name="apiKey" type="password" maxlength="2048" autocomplete="off"></label>
      <label class="field companion-clear"><span><input type="checkbox" name="clearKey"> 清除已保存的密钥</span></label>
      <div data-companion-model hidden></div>
      </div>
      <section class="companion-prompt">
        <div class="drawer-heading"><h2><label for="companion-prompt">${mobile ? '回答提示词' : '旁注提示词'}</label></h2>
          <button class="button" type="button" data-action="companion-prompt-reset">恢复默认</button></div>
        <p class="help" id="companion-prompt-help">${mobile ? '可指定回答关注的内容、语言和语气。留空会使用默认提示词。' : '可指定旁注关注的内容、语言和语气。留空会使用默认提示词。'}</p>
        <textarea id="companion-prompt" name="prompt" maxlength="4000" rows="7" aria-describedby="companion-prompt-help">${enc(companionSettings.prompt)}</textarea>
      </section>
      ${mobile ? `<section class="companion-prompt">
        <div class="drawer-heading"><h2><label for="note-prompt">自动评论提示词</label></h2>
          <button class="button" type="button" data-action="note-reset">恢复默认</button></div>
        <p class="help">仅用于自动旁注，可指定评论角度、语气和长度。留空使用默认提示词。</p>
        <textarea id="note-prompt" name="notePrompt" maxlength="4000" rows="5" placeholder="${enc(companionSettings.defaultNotePrompt || '')}">${enc(companionSettings.notePrompt || '')}</textarea>
      </section>` : ''}
      <div class="companion-actions">
        <button class="button primary" type="submit"></button>
        <button class="button" type="button" data-action="companion-test">测试已保存的配置</button>
      </div>
    </form></div>`;
}

function displaySettings() {
  return `<div class="display-settings"><section class="settings-card">
    <fieldset class="appearance-group"><legend>书架与菜单</legend>
    ${mobile ? `<label class="field">界面语言<select id="interface-language">
      <option value="zh-CN" ${interfaceLanguage() === 'zh-CN' ? 'selected' : ''}>简体中文</option>
      <option value="en" ${interfaceLanguage() === 'en' ? 'selected' : ''}>English</option>
    </select></label>` : ''}
    ${appearanceChoices('interface','界面主题',[['light','浅色'],['dark','深色'],['system','跟随系统']])}</fieldset>
    ${appearanceFields()}${mobile ? `<section class="tutorial-settings"><h2>帮助</h2>${button('open-tutorial','重新查看使用教程','book')}</section><section class="tutorial-settings"><h2>软件更新</h2><p>当前版本 0.11.13-test · iPhone</p>${button('check-update','检查更新','settings')} ${button('release-page','作者发布页','book')}</section>` : ''}</section><section class="settings-card preview-card">
    <h2>阅读预览</h2><div class="reader-theme reading-preview"><h3>潮汐来信</h3>
    <p class="reading-text">清晨五点，海还没有颜色。雾从防波堤的缝隙里涌上来，打湿了路灯下的蓝色长椅。</p>
    <p class="reading-text">她沿着旧码头往前走。潮水正在回涨，一只白鹭从浮标上起飞。</p>
    </div></section></div>`;
}

function appearanceChoices(key, label, choices, swatches = false) {
  return `<div class="appearance-choice"><span id="appearance-${key}">${label}</span>
    <div class="${swatches ? 'theme-swatches' : 'segments'}" role="group" aria-labelledby="appearance-${key}">
      ${choices.map(([value, text]) => `<label ${swatches ? `class="reader-theme" data-theme="${value}"` : ''}>
        <input type="radio" name="appearance-${key}" data-appearance="${key}" value="${value}" ${appearance[key] === value ? 'checked' : ''}>
        ${swatches ? '<strong aria-hidden="true">阅</strong>' : ''}<span>${text}</span></label>`).join('')}
    </div></div>`;
}

function appearanceRange(key, title, min, max, step, units) {
  return `<label class="field appearance-range"><span>${title}<span class="range-value"><span data-output="${key}">${appearance[key]}</span>${units}</span></span>
    <input data-appearance="${key}" aria-label="${title}" type="range" min="${min}" max="${max}" step="${step}" value="${appearance[key]}"></label>`;
}

function appearanceFields() {
  const fixed = current && (pdfOriginal || ['CBZ','CBR'].includes(current.format));
  return `<fieldset class="appearance-group"><legend>配色</legend>
    ${appearanceChoices('theme','阅读背景',themes,true)}</fieldset>
  <fieldset class="appearance-group" ${fixed ? 'disabled' : ''}><legend>阅读方式</legend>
    ${appearanceChoices('mode','阅览模式',[['scroll','滚动'],['page','单页翻页'],['spread','双页展开']])}
  </fieldset>
  ${(iosVolume || androidSpeech?.setVolumePaging) ? `<label class="appearance-check"><input type="checkbox" data-appearance="volumePaging" ${appearance.volumePaging ? 'checked' : ''}> 音量键翻页</label>${iosVolume ? '<p class="help">默读时，音量减翻下一页、音量加翻上一页，翻页后尝试恢复原音量。朗读时按键只调音量。音量已到最低或最高时，同方向按键无法触发翻页。</p>' : ''}` : ''}
  <fieldset class="appearance-group" ${fixed ? 'disabled' : ''}><legend>文字</legend>
    <label class="field">字体<select data-appearance="font" aria-label="字体">${options([
      ['serif','宋体 / 衬线'],['sans','黑体 / 无衬线'],['kai','楷体'],['modern','思源宋体'],['mono','等宽']
    ], appearance.font)}</select></label>
    <div class="font-stepper">${button('size-down','减小字号','minus','icon')}${appearanceRange('size','字号',14,38,1,' px')}${button('size-up','增大字号','plus','icon')}</div>
    ${appearanceChoices('weight','字重',[['normal','常规'],['bold','加粗']])}
  </fieldset>
  <fieldset class="appearance-group"><legend>排版</legend>
    ${appearanceChoices('width','版心宽度',[[590,'窄'],[740,'标准'],[960,'宽']])}
    <fieldset class="text-layout" ${fixed ? 'disabled' : ''} aria-label="段落排版">
      ${appearanceRange('line','行距',1.25,2.6,.05,' 倍')}${appearanceRange('paragraph','段距',0,2.5,.1,' em')}
      ${appearanceChoices('align','对齐',[['start','左对齐'],['justify','两端对齐']])}
      <label class="appearance-check"><input type="checkbox" data-appearance="indent" ${appearance.indent ? 'checked' : ''}> 段首缩进两字</label>
    </fieldset>
  </fieldset>
  ${fixed ? '<p class="help">固定版式仍可调整配色和版心宽度。字体与段落设置适用于可重排文字。</p>' : ''}
  ${button('reset-appearance','恢复默认排版',null)}`;
}
function paintDrawer() {
  stopVoicePreview();
  const panel = document.querySelector('.drawer');
  panel.hidden = !drawer;
  syncVolumePaging();
  for (const trigger of document.querySelectorAll('.reader-top [aria-controls="reader-drawer"]')) {
    trigger.setAttribute('aria-expanded', String(trigger.dataset.action === drawer));
  }
  if (!drawer) { tutorial?.refresh(); return; }
  const title = { contents:'目录', appearance:'阅读外观', speech:'朗读设置' }[drawer];
  panel.innerHTML = `<header class="drawer-heading"><h2 id="drawer-title">${title}</h2>${button('close-drawer','关闭面板','close','icon')}</header>` + (
    drawer === 'contents' ? `<div class="contents">${mobile ? button('reading-reference','查阅背景资料','search') : ''}${current.chapters.map((item,i) => `<button class="button ${i === chapterIndex ? 'active' : ''}" data-chapter="${i}" ${i === chapterIndex ? 'aria-current="location"' : ''}>${enc(item.title)}</button>`).join('')}</div>` :
    drawer === 'appearance' ? appearanceFields() : speechFields()
  );
  if (drawer === 'speech') void loadVoiceChoices();
  tutorial?.refresh();
}
function closeDrawer() {
  if (!drawer) return;
  const trigger = document.querySelector(`.reader-top [data-action="${drawer}"]`);
  drawer = '';
  paintDrawer();
  trigger?.focus({ preventScroll:true });
}
function applyAppearance() {
  const dark = appearance.interface === 'dark' || (appearance.interface === 'system' && systemDark.matches);
  document.documentElement.dataset.interface = dark ? 'dark' : 'light';
  syncVolumePaging();
  for (const reader of document.querySelectorAll('.reader,.reading-preview')) {
    reader.dataset.theme = appearance.theme;
    for (const [name,value] of Object.entries({
      size:appearance.size + 'px', font:fonts[appearance.font] || fonts.serif,
      line:appearance.line, paragraph:appearance.paragraph + 'em', width:appearance.width + 'px',
      weight:appearance.weight, align:appearance.align, indent:appearance.indent ? '2em' : '0',
      'preview-width':(appearance.width / 960 * 100) + '%'
    })) reader.style.setProperty('--reader-' + name, value);
  }
}
systemDark.addEventListener('change', applyAppearance);

function saveAppearance(changes) {
  const wasPaged = pager?.paged;
  const location = run ? readingLocation : currentLocation();
  const scroll = window.scrollY;
  const block = current && scroll > 2
    ? document.querySelector(`.reader-copy [data-block="${visibleBlock()}"]`)
    : null;
  const top = block?.getBoundingClientRect().top;
  Object.assign(appearance, changes);
  if (!tutorial?.running) localStorage.setItem('bookhere.appearance', JSON.stringify(appearance));
  applyAppearance();
  if (pager && (wasPaged || appearance.mode !== 'scroll')) {
    pager.reflow(appearance.mode, location);
    if (pager.paged) window.scrollTo(0,0);
    else if (wasPaged) scrollToLocation(location);
  } else if (block) window.scrollBy(0, block.getBoundingClientRect().top - top);
  else if (current && scroll <= 2) window.scrollTo(0,0);
}
function renderReader() {
  selectedPassage = selectedReferenceText = '';
  const local = companionSettings?.provider === 'local';
  document.title = current.title + ' · 此书';
  clearPdf();
  const original = pdfOriginal && current.fixed === 'pdf';
  const pdfSource = `/api/books/${enc(current.id)}/source`;
  const desktopPdf = original && (location.protocol === 'bookhere:' || mobile || androidSpeech);
  const blocks = chapter.blocks.map((block, i) => block.image ?
    `<img data-block="${i}" src="${enc(block.image)}" alt="${enc(block.alt || '')}">` :
    block.heading ? `<h2 data-block="${i}">${enc(block.text)}</h2>` : `<p class="reading-text" data-block="${i}">${enc(block.text)}</p>`).join('');
  app.innerHTML = `<main class="reader reader-theme" data-touch="${Boolean(mobile)}" data-immersive="${immersive}"><header class="reader-top">
    ${mobile ? `<div class="reader-bar">
      ${button('shelf','书架','back','icon')}<strong class="reader-title">${enc(current.title)}</strong>
      <button type="button" class="button" data-action="reader-tools" aria-controls="reader-tools" aria-expanded="${readerToolsExpanded}">${readerToolsExpanded ? '收起工具栏' : '展开工具栏'}</button>
    </div><div id="reader-tools" class="reader-tools" data-expanded="${readerToolsExpanded}" ${readerToolsExpanded ? '' : 'inert'}><div class="reader-tools-inner">` : `
    ${button('shelf','书架','back')}<strong class="reader-title">${enc(current.title)}</strong>`}
    <div class="actions">${button('contents','目录','list','icon')}${button('appearance','阅读外观','type','icon')}${button('speech','朗读设置','sound','icon')}${companionSettings ? button('companion','阅读伴侣','book','icon') : ''}${button('fullscreen','全屏阅读','fullscreen','icon')}</div>
    ${mobile ? `<div class="actions reader-narration" aria-label="朗读控制">${button('segment-prev','上一段','left','icon')}${button('play','开始朗读','play','icon')}${button('segment-next','下一段','right','icon')}</div></div></div>` : ''}
    </header>
    <article class="reader-copy"><div class="page-viewport"><div class="page-strip"><h1>${enc(chapter.title)}</h1>
    ${current.fixed === 'pdf' ? `<div class="help">${button('pdf-view',original ? '文字版' : 'PDF 原版','book')}</div>` : ''}
    ${desktopPdf ? '<canvas id="pdf-page" aria-label="PDF 原版"></canvas>' : original ? `<iframe title="PDF 原版" src="${pdfSource}#page=${chapterIndex + 1}"></iframe>` :
      blocks || '<p class="help">本页没有可提取文字，可切换到 PDF 原版查看。</p>'}
    </div></div>
    <footer class="reader-controls page-controls" aria-label="页码">${button('page-back','上一页','left')}
      <button type="button" class="button page-counter" data-action="jump-page" aria-label="跳到指定页"><output aria-live="polite"></output></button>${button('page-forward','下一页','right')}</footer>
    <footer class="reader-controls chapter-controls"><button class="button" data-chapter="${chapterIndex - 1}" ${chapterIndex === 0 ? 'disabled' : ''}>${icon('left')} 上一节</button>
    <span>${chapterIndex + 1} / ${current.chapters.length}</span>
    <button class="button" data-chapter="${chapterIndex + 1}" ${chapterIndex + 1 === current.chapters.length ? 'disabled' : ''}>下一节 ${icon('right')}</button></footer></article>
    ${mobile && companionSettings ? `<aside class="auto-notes ${notesExpanded ? 'reading-companion' : ''}" ${autoNotes ? '' : 'hidden'}>
      <button class="note-handle" data-action="notes-toggle" aria-controls="note-body" aria-label="${notesExpanded ? '收起旁注' : '展开旁注'}" aria-expanded="${notesExpanded}">
        <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><path d="M2 10L9 3L16 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <header><strong>自动旁注</strong>
        <button data-action="notes-move" aria-label="上下移动旁注">↕</button>
        <button data-action="companion-retry" hidden>重试</button>
        <button data-action="companion">手动问答</button>
        <button data-action="notes-stop">停止</button>
      </header>
      <div id="note-body" role="status"></div>
    </aside>` : ''}
    <aside class="drawer" id="reader-drawer" aria-labelledby="drawer-title" hidden></aside>
    ${companionSettings ? `<aside id="reader-companion" class="companion-panel" aria-labelledby="companion-title" hidden>
      <header class="drawer-heading"><h2 id="companion-title">阅读伴侣${local && companionSettings.enabled ? ' <small>本机</small>' : ''}</h2><div class="actions">
      ${mobile && companionSettings.enabled && companionSettings.providers.some(item => item.id === 'local') ? button('companion-edit','模型设置','settings','icon') : ''}
      ${mobile ? button('companion-size','扩大问答区','fullscreen','icon') : ''}
      ${button('companion','关闭阅读伴侣','close','icon')}</div></header>
      ${mobile && !companionSettings.enabled ? `<div class="companion-onboard">
        <p class="help">设置 AI 服务后，可以对当前段落提问。自动旁注可在书内单独开启。</p>
        ${companionFields(true)}
      </div>` : local && imageOnlyPdf() ? `<p class="help" data-companion-unavailable>本机模型只支持文字。这一页没有可提取的正文，请切换到支持图片的服务。</p>` :
      mobile ? `<details class="auto-consent"><summary>自动旁注</summary>
        <p class="help">${local ? '展开旁注并停留后，本机模型会解读当前位置起最多 1200 字。退出书籍即停止。' : '仅展开旁注并停留后，自动向所选服务发送当前位置起最多 1200 字，可能产生费用。不发送图片，退出书籍即停止。'}</p>
        <button class="button primary" data-action="notes-start">同意并开启旁注</button>
      </details><form data-companion-question>
        <div class="companion-messages" role="log" aria-label="问答记录" aria-live="polite"></div>
        <div class="companion-suggestions">
          ${(imageOnlyPdf() ? ['这一页讲了什么？','解释图中重点'] : ['这段讲了什么？','解释关键概念','补充相关背景'])
            .map(question => `<button type="button" class="button" data-action="companion-suggestion" data-companion-suggestion="${enc(question)}">${enc(question)}</button>`).join('')}
        </div>
        <div class="companion-compose">
          <textarea name="question" aria-label="提问" rows="1" maxlength="500" required placeholder="提问或继续追问"></textarea>
          <button type="submit" class="button primary">发送</button>
        </div>
        ${!local && current.fixed === 'pdf' ? `<label class="companion-page"><input type="checkbox" name="includePage"> 随问题发送第 ${chapterIndex + 1} 页图像</label>` : ''}
        <details class="companion-disclosure">${local ? '<summary>本机处理内容</summary>问题、当前摘录和最近三轮问答只交给本机模型。' : '<summary>发送内容</summary>发送问题、当前摘录或已勾选的页图像，以及最近三轮问答文字。'}<blockquote data-excerpt-preview></blockquote>
          <button class="button" type="button" data-action="clear-passage" hidden>改用当前段落</button></details>
        <p class="companion-note" role="status"></p>
      </form>` : `<p class="companion-note" role="status"></p>
      <button type="button" class="button" data-action="companion-retry" hidden>重试</button>`}
    </aside>` : ''}
    <div class="player" aria-label="朗读控制"><button class="button icon" data-action="segment-prev" title="上一段" aria-label="上一段">${icon('left')}</button>
    ${button('play','开始朗读','play','primary icon')}
    <button class="button icon" data-action="segment-next" title="下一段" aria-label="下一段">${icon('right')}</button>
    <span id="player-status" role="status"></span>${button('speech','朗读设置','settings','icon')}</div></main>`;
  if (desktopPdf) {
    const canvas = document.querySelector('#pdf-page');
    const report = error => notify('无法显示 PDF 原版：' + error.message);
    const number = chapterIndex + 1;
    const source = mobile ? api(pdfSource).then(response => response.arrayBuffer()) : Promise.resolve(pdfSource);
    source.then(data => { if (canvas.isConnected) return showPdf(canvas, data, number, report); }).catch(report);
  }
  for (const action of ['contents','appearance','speech']) {
    document.querySelector(`.reader-top [data-action="${action}"]`).setAttribute('aria-controls','reader-drawer');
  }
  applyAppearance();
  const reader = document.querySelector('.reader');
  reader.classList.toggle('has-auto-notes', autoNotes);
  reader.classList.toggle('notes-expanded', notesExpanded);
  configureCompanionForm();
  paintCompanion();
  pager = original || ['CBZ','CBR'].includes(current.format) ? null :
    createPager(reader, chapterIndex > 0, chapterIndex + 1 < current.chapters.length);
  pager?.reflow(appearance.mode, readingLocation);
  pageLayoutObserver.disconnect();
  if (pager) pageLayoutObserver.observe(reader.querySelector('.page-viewport'));
  if (autoNotes) updateCompanion();
  syncFullscreen();
  paintDrawer();
  paintPlayer();
  if (run) androidSpeech?.narrationMetadata?.(current.title, chapter.title);
}

function paintCompanion() {
  if (!companionSettings) return;
  const { enabled } = companionSettings;
  const panel = document.querySelector('#reader-companion');
  if (mobile) {
    document.querySelector('.reader-top [data-action="companion"]').setAttribute('aria-controls', panel.id);
    setMobileCompanion(companionOpen);
    return;
  }
  panel.hidden = !enabled;
  panel.classList.toggle('reading-companion', enabled);
  panel.closest('.reader').classList.toggle('with-companion', enabled);
  const trigger = document.querySelector('.reader-top [data-action="companion"]');
  trigger.setAttribute('aria-controls', panel.id);
  trigger.setAttribute('aria-expanded', String(enabled));
  trigger.setAttribute('aria-pressed', String(enabled));
  if (enabled) requestAnimationFrame(() => updateCompanion());
  else updateCompanion();
}

let nativeFullscreen = false;
let fullscreenAnchor;
function syncFullscreen() {
  const trigger = document.querySelector('[data-action="fullscreen"]');
  if (!trigger) return;
  const active = nativeFullscreen || Boolean(document.fullscreenElement);
  trigger.title = active ? '退出全屏' : '全屏阅读';
  trigger.setAttribute('aria-label', trigger.title);
  trigger.setAttribute('aria-pressed', String(active));
}
function revealReflowedPage(expanding) {
  syncFullscreen();
  refreshPageLayout();
  const viewport = document.querySelector('.page-viewport');
  if (viewport && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    viewport.getAnimations().forEach(animation => animation.cancel());
    viewport.animate(
      [{ scale:expanding ? 0.94 : 1.06 }, { scale:1 }],
      { duration:240, easing:'cubic-bezier(0.2, 0.75, 0.25, 1)' }
    );
  }
}
document.addEventListener('fullscreenchange', () => revealReflowedPage(Boolean(document.fullscreenElement)));
window.addEventListener('bookherefullscreen', event => {
  nativeFullscreen = event.detail;
  revealReflowedPage(nativeFullscreen);
});

function record(block, offset = 0) {
  if (!current || !chapter) return;
  if (readingLocation.block !== block || readingLocation.offset !== offset) selectedPassage = '';
  readingLocation = { block, offset };
  if (companionOpen) refreshExcerptPreview();
  updateCompanion();
  if (current.id === 'bookhere-practice') return;
  position = { id: current.id, chapter: chapterIndex, block, offset };
  const progress = { chapter: chapterIndex, block, offset, updatedAt: new Date().toISOString() };
  const book = shelf.find(item => item.id === current.id);
  if (book) book.progress = progress;
}
function flushProgress() {
  clearTimeout(scrollTimer);
  if (!position) return;
  const { id, chapter, block, offset } = position;
  position = null;
  savePending = savePending.catch(() => {}).then(() => api(`/api/books/${id}/progress`, {
    ...write('PUT', { chapter, block, offset }), keepalive:true
  })).catch(error => notify(error.message));
}
function visibleBlock() {
  const nodes = [...document.querySelectorAll('[data-block]')];
  return Number((nodes.find(node => node.getBoundingClientRect().bottom > 115) || nodes.at(-1))?.dataset.block || 0);
}
function currentLocation() {
  return pager?.paged ? pager.currentLocation() : { block:current ? visibleBlock() : 0, offset:0 };
}
function scrollToLocation(location, behavior = 'instant') {
  const block = document.querySelector(`[data-block="${location.block}"]`);
  if (block) block.scrollIntoView({ block:'start', behavior });
  else window.scrollTo(0,0);
}
window.addEventListener('scroll', () => {
  if (run && !pager?.paged) updateCompanion();
  if (!current || run || !chapter || pager?.paged) return;
  record(visibleBlock());
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(flushProgress, 420);
}, { passive:true });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushProgress(); });

async function openBook(id) {
  stop();
  flushProgress();
  const token = ++navigation;
  const book = shelf.find(item => item.id === id) || await json('/api/books/' + id);
  if (token !== navigation) return;
  await openChapter(book, book.progress?.chapter || 0, book.progress?.block || 0, false, book.progress?.offset || 0);
}
async function openChapter(book, index, block = 0, preserveSpeech = false, offset = 0) {
  if (!preserveSpeech) stop();
  flushProgress();
  const token = ++navigation;
  const content = await json(`/api/books/${book.id}/chapters/${index}`);
  if (token !== navigation) return false;
  if (current?.id !== book.id) {
    autoNotes = notesExpanded = false;
    pdfOriginal = Boolean(book.fixed === 'pdf' && !content.blocks.length);
    readerToolsExpanded = true;
    companionOpen = false;
  }
  if (mobile && book.fixed === 'pdf' && !content.blocks.some(block => block.text?.trim())) pdfOriginal = true;
  current = book;
  chapter = content;
  chapterIndex = index;
  const at = segmentAt(block, offset);
  segmentIndex = Math.max(0, at);
  drawer = '';
  readingLocation = { block, offset };
  renderReader();
  window.scrollTo(0,0);
  if (!pager?.paged && block) scrollToLocation(readingLocation);
  record(block, offset);
  flushProgress();
  return true;
}

function paintPlayer(message) {
  const status = document.querySelector('#player-status');
  if (!status || !chapter) return;
  status.textContent = message || (chapter.segments.length ? `${run?.paused ? '已暂停' : run ? '正在朗读' : '朗读'} · ${Math.min(segmentIndex + 1, chapter.segments.length)} / ${chapter.segments.length} 段` : '本节没有可朗读的文字');
  for (const play of document.querySelectorAll('[data-action="play"]')) {
    play.disabled = !chapter.segments.length;
    play.innerHTML = icon(run && !run.paused ? 'pause' : 'play');
    play.title = run?.paused ? '继续朗读' : run ? '暂停朗读' : '开始朗读';
    play.setAttribute('aria-label', play.title);
  }
  for (const previous of document.querySelectorAll('[data-action="segment-prev"]')) previous.disabled = segmentIndex === 0;
  for (const next of document.querySelectorAll('[data-action="segment-next"]')) next.disabled = segmentIndex + 1 >= chapter.segments.length;
}
window.addEventListener('bookheremedia', event => {
  if (event.detail === 'stop') stop();
  else if (run && Boolean(run.paused) === (event.detail === 'play')) void toggleSpeechPause();
  else if (!run && current && event.detail === 'play') void play(true);
});

function segmentAt(block, offset = 0) {
  return chapter.segments.findIndex(segment => {
    const last = segment.locations?.at(-1);
    return segment.endBlock > block || (segment.endBlock === block &&
      (!last || offset < last.offset + last.length));
  });
}
function followSpeech(index, character) {
  if (!pager?.paged || !run || run.paused || index !== segmentIndex) return;
  const location = speechLocation(chapter.segments[index], character);
  if (pager.show(location)) {
    record(location.block, location.offset);
    flushProgress();
  }
}
function markSegment(index, follow = true) {
  segmentIndex = index;
  document.querySelectorAll('.speaking').forEach(node => node.classList.remove('speaking'));
  const segment = chapter.segments[index];
  if (!segment) return;
  const location = speechLocation(segment);
  const node = document.querySelector(`[data-block="${segment.block}"]`);
  for (let block = segment.block; block <= segment.endBlock; block++) {
    document.querySelector(`[data-block="${block}"]`)?.classList.add('speaking');
  }
  if (follow) {
    if (pager?.paged) pager.show(location);
    else if (node && (node.getBoundingClientRect().top < 75 || node.getBoundingClientRect().bottom > innerHeight - 85)) {
      node.scrollIntoView({ block:'center', behavior:'smooth' });
    }
  }
  record(location.block, location.offset);
  flushProgress();
  paintPlayer();
}
function stop() {
  if (!run) return;
  const active = run;
  run = null;
  syncVolumePaging();
  active.releasePause?.();
  active.controller.abort();
  active.sources.forEach(source => { source.onended = null; source.stop(); source.disconnect(); });
  if (nativePlayback || (androidSpeech && active.settings.provider === 'system')) androidSpeech.stop();
  else if (active.settings.provider === 'system') window.speechSynthesis?.cancel();
  document.querySelectorAll('.speaking').forEach(node => node.classList.remove('speaking'));
  paintPlayer();
}

async function toggleSpeechPause() {
  const active = run;
  if (!active || active.switchingPause) return;
  active.switchingPause = true;
  const paused = !active.paused;
  if (paused) {
    active.paused = true;
    syncVolumePaging();
    active.pauseGate = new Promise(resolve => { active.releasePause = resolve; });
    paintPlayer();
  }
  try {
    if (nativePlayback || (androidSpeech && active.settings.provider === 'system')) {
      if (paused) androidSpeech.pause();
      else androidSpeech.resume();
    } else if (active.settings.provider !== 'system') {
      if (audioContext && audioContext.state !== 'closed') await (paused ? audioContext.suspend() : audioContext.resume());
    } else if (paused) window.speechSynthesis?.pause();
    else window.speechSynthesis?.resume();
    if (run === active && !paused) {
      active.paused = false;
      syncVolumePaging();
      active.releasePause?.();
      paintPlayer();
    }
  } catch (error) {
    if (run === active) { stop(); notify(error.message); }
  } finally { active.switchingPause = false; }
}

async function waitForSpeech(active) {
  while (run === active && active.paused) await active.pauseGate;
  return run === active;
}
function saveNarrationProgress(active, part, index, milliseconds, charOffset = 0) {
  active.checkpoint = { chapter:part, segment:index, milliseconds, charOffset, settings:active.settings };
  if (current.id !== 'bookhere-practice') {
    try { localStorage.setItem('bookhere.narration.' + current.id, JSON.stringify(active.checkpoint)); } catch {}
  }
}

function nativeSegment(active, start, index = segmentIndex, part = chapterIndex) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const signal = active.controller.signal;
    const finish = error => {
      window.removeEventListener('bookhereandroidspeech', receive);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish();
    function receive(event) {
      const message = event.detail;
      if (message.id !== id) return;
      if (message.kind === 'boundary' && run === active && chapterIndex === part) {
        followSpeech(index, message.value);
      }
      if (message.kind === 'position' && run === active && chapterIndex === part) {
        saveNarrationProgress(active, part, index, message.value);
      }
      if (message.kind === 'end') finish();
      if (message.kind === 'error') finish(Error(`手机无法播放此段音频（${message.value}）。`));
    }
    window.addEventListener('bookhereandroidspeech', receive);
    signal.addEventListener('abort', abort, { once:true });
    try { start(id); }
    catch (error) { finish(error); }
  });
}
function systemSegment(active, segment, index = segmentIndex, part = chapterIndex) {
  const voice = systemVoices().find(voice => voice.voiceURI === active.settings.voice);
  const lang = voice?.lang || (/\p{Script=Han}/u.test(segment.text) ? 'zh-CN' : (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(segment.text) ? 'ja-JP' : 'en-US'));
  const pitch = 2 ** (active.settings.pitch / 12);
  if (androidSpeech) return nativeSegment(active, id => {
    androidSpeech.speak(id, segment.text, voice?.voiceURI || '', lang, active.settings.rate, pitch, active.checkpoint?.milliseconds || 0);
  }, index, part);
  return new Promise((resolve, reject) => {
    if (!window.speechSynthesis) return reject(Error('当前浏览器没有系统语音接口。'));
    const saved = active.checkpoint;
    const charOffset = saved?.chapter === part && saved.segment === index
      ? Math.max(0,Math.min(segment.text.length - 1, Number(saved.charOffset) || 0)) : 0;
    saveNarrationProgress(active, part, index, 0, charOffset);
    const message = new SpeechSynthesisUtterance(segment.text.slice(charOffset));
    if (voice) message.voice = voice;
    message.lang = lang;
    message.rate = active.settings.rate;
    message.pitch = pitch;
    message.onboundary = event => {
      if (run === active) {
        const position = charOffset + event.charIndex;
        saveNarrationProgress(active, part, index, 0, position);
        followSpeech(index, position);
      }
    };
    message.onend = resolve;
    message.onerror = event => reject(Error('系统朗读失败（' + event.error + '）。'));
    active.controller.signal.addEventListener('abort', resolve, { once:true });
    speechSynthesis.speak(message);
  });
}
function fetchSpeechBuffer(active, book, chapter, segment) {
  const key = `${chapter}/${segment}`;
  if (!active.buffers.has(key)) {
    const request = api(`/api/books/${book.id}/tts`, {
      ...write('POST', { ...active.settings, chapter, segment }), signal:active.controller.signal
    }).then(response => response.arrayBuffer()).then(bytes => {
      if (!nativePlayback) return audioContext.decodeAudioData(bytes);
      const view = new Uint8Array(bytes);
      const chunks = [];
      for (let offset = 0; offset < view.length; offset += 8192) {
        chunks.push(String.fromCharCode(...view.subarray(offset, offset + 8192)));
      }
      return btoa(chunks.join(''));
    });
    request.catch(() => {});
    active.buffers.set(key,request);
  }
  return active.buffers.get(key);
}

async function queuedAndroidChapter(active, first) {
  const book = current;
  const part = chapterIndex;
  const segments = chapter.segments;
  const system = active.settings.provider === 'system';
  for (let i = first; i < segments.length && run === active; i++) {
    if (!await waitForSpeech(active)) return;
    const segment = segments[i];
    const resume = active.checkpoint?.chapter === part && active.checkpoint.segment === i
      ? active.checkpoint.milliseconds : 0;
    saveNarrationProgress(active, part, i, resume);
    markSegment(i);
    const key = `${part}/${i}`;
    for (let attempt = 0; run === active; attempt++) {
      try {
        if (system) {
          await systemSegment(active, segment, i, part);
        } else {
          const audio = await fetchSpeechBuffer(active, book, part, i);
          if (!await waitForSpeech(active)) return;
          if (i + 1 < segments.length) fetchSpeechBuffer(active, book, part, i + 1);
          await nativeSegment(active, id => androidSpeech.playAudio(
            id, audio, segment.text.length, active.checkpoint.milliseconds
          ), i, part);
        }
        break;
      } catch (error) {
        if (run !== active) return;
        active.buffers.delete(key);
        // Permanent provider errors and throttling already handled by the provider surface immediately.
        if (attempt >= 1 || (error.status && ![408, 502, 503, 504].includes(error.status))) throw error;
        paintPlayer('朗读中断，正在重试…');
        await new Promise(resolve => setTimeout(resolve, 3500));
        if (!await waitForSpeech(active)) return;
      }
    }
    if (run !== active) return;
    active.buffers.delete(key);
    saveNarrationProgress(active, i + 1 < segments.length ? part : part + 1,
      i + 1 < segments.length ? i + 1 : 0, 0);
  }
}

async function cloudChapter(active, first) {
  const startChapter = chapterIndex;
  const count = chapter.segments.length;
  for (let i = first; i < count && run === active; i++) {
    const buffer = await fetchSpeechBuffer(active,current,startChapter,i);
    if (!await waitForSpeech(active)) return;
    active.buffers.delete(`${startChapter}/${i}`);
    markSegment(i);
    if (i + 1 < count) fetchSpeechBuffer(active,current,startChapter,i + 1);
    else if (current.chapters[startChapter + 1]?.blocks) fetchSpeechBuffer(active,current,startChapter + 1,0);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    active.sources.add(source);
    const startAt = audioContext.currentTime;
    const ended = new Promise(resolve => {
      const signal = active.controller.signal;
      source.onended = () => {
        active.sources.delete(source);
        source.disconnect();
        signal.removeEventListener('abort',resolve);
        resolve();
      };
      signal.addEventListener('abort',resolve,{ once:true });
    });
    const saved = active.checkpoint;
    const skip = saved?.chapter === startChapter && saved.segment === i
      ? Math.max(0,Math.min(buffer.duration - 0.001, (Number(saved.milliseconds) || 0) / 1000)) : 0;
    saveNarrationProgress(active, startChapter, i, Math.round(skip * 1000));
    source.start(startAt, skip);
    const progress = setInterval(() => {
      if (run !== active || active.paused) return;
      const elapsed = skip + audioContext.currentTime - startAt;
      if (elapsed < buffer.duration) saveNarrationProgress(active, startChapter, i, Math.round(elapsed * 1000));
      const length = chapter.segments[i]?.text.length || 0;
      if (elapsed >= 0 && elapsed < buffer.duration) followSpeech(i, Math.floor(elapsed / buffer.duration * length));
    }, 200);
    await ended;
    clearInterval(progress);
  }
}
async function play(fromScroll = false) {
  if (!chapter?.segments.length || run) return;
  stopVoicePreview();
  const checkpoint = fromScroll ? stored('bookhere.narration.' + current.id, {}) : {};
  const resume = checkpoint.chapter === chapterIndex && Number.isInteger(checkpoint.segment)
    && chapter.segments[checkpoint.segment];
  if (resume) segmentIndex = checkpoint.segment;
  if (fromScroll && !resume) {
    const { block, offset } = currentLocation();
    const at = segmentAt(block, offset);
    if (at >= 0 && (pager?.paged || !chapter.segments[segmentIndex] ||
        block < chapter.segments[segmentIndex].block || block > chapter.segments[segmentIndex].endBlock)) segmentIndex = at;
  }
  const active = {
    controller:new AbortController(), settings:{...speech}, sources:new Set(), buffers:new Map(),
    checkpoint:resume && JSON.stringify(checkpoint.settings) === JSON.stringify(speech) ? checkpoint : null,
    paused:false
  };
  run = active;
  syncVolumePaging();
  paintPlayer(active.settings.provider === 'system' ? '正在启动系统语音…' : '正在准备音频…');
  try {
    if (active.settings.provider !== 'system') {
      const provider = providers.find(item => item.id === active.settings.provider);
      if (!provider?.configured) throw Error('请先配置所选语音服务。');
      if (['hojo','device-zipvoice'].includes(provider.id) && !active.settings.voice) throw Error('请在朗读设置添加参考录音并选择音色。');
      if (!nativePlayback) {
        audioContext ||= new AudioContext();
        await audioContext.resume();
      }
    } else if (!androidSpeech && window.speechSynthesis?.paused) window.speechSynthesis.resume();
    androidSpeech?.beginPlayback?.(current.title, chapter.title);
    while (run === active) {
      if (!await waitForSpeech(active)) return;
      if (chapter.segments.length && nativePlayback) {
        await queuedAndroidChapter(active, segmentIndex);
      } else if (chapter.segments.length && active.settings.provider === 'system') {
        for (let i = segmentIndex; i < chapter.segments.length && run === active; i++) {
          if (!await waitForSpeech(active)) return;
          markSegment(i);
          await systemSegment(active,chapter.segments[i]);
        }
      } else if (chapter.segments.length) await cloudChapter(active,segmentIndex);
      if (!await waitForSpeech(active)) return;
      if (chapterIndex + 1 >= current.chapters.length) break;
      if (!await openChapter(current,chapterIndex + 1,0,true)) return;
    }
    if (run === active) { localStorage.removeItem('bookhere.narration.' + current.id); stop(); paintPlayer('已朗读完毕'); }
  } catch (error) {
    if (run === active) { stop(); notify(error.message); }
  }
}

app.addEventListener('click', async event => {
  if (tutorial?.running && !tutorial.permits(event.target)) return;
  const item = event.target.closest('button');
  if (!item || item.disabled) return;
  try {
    if (item.dataset.manage) return manageBook(item.dataset.manage);
    if (item.dataset.book) return await openBook(item.dataset.book);
    if (item.dataset.chapter !== undefined) return await openChapter(current,Number(item.dataset.chapter));
    const action = item.dataset.action;
    if (['shelf','recent','preferences','display','companion-settings'].includes(action)) {
      if (nativeFullscreen) androidSpeech.setReaderFullscreen(false);
      if (document.fullscreenElement) await document.exitFullscreen();
      ++navigation;
      stop();
      flushProgress();
      autoNotes = notesExpanded = false;
      current = chapter = null;
      companionOpen = false;
      pageLayoutObserver.disconnect();
      pager = null;
      fullscreenAnchor = null;
      page = action;
      search = '';
      renderShelf();
      window.scrollTo(0,0);
    }
    if (action === 'import') file.click();
    if (action === 'api-config') await toggleApiConfig();
    if (action === 'audio-cache') openAudioCache();
    if (action === 'check-mimo') await testMimoConnection(item);
    if (action === 'reload-voices') await loadVoiceChoices(true);
    if (action === 'preview-voice') await playVoicePreview(item);
    if (item.dataset.iosModelAction) {
      const model = item.dataset.iosModel;
      const cmd = item.dataset.iosModelAction;
      if (cmd === 'use') {
        const select = app.querySelector('select[data-speech="provider"]');
        if (!select) return;
        select.value = 'device-' + model;
        select.dispatchEvent(new Event('change', {bubbles:true}));
      } else await changeIOSModel(cmd, model);
      return;
    }
    if (action === 'download-offline-model') await downloadOfflineModel(item.dataset.model, 'importModel' in item.dataset);
    if (action === 'delete-cloned-voice') await deleteVoiceProfile(item);
    if (action === 'check-update') {
      const message = await window.webkit.messageHandlers.bookHereModels.postMessage({action:'check-update'});
      notify(message);
    }
    if (action === 'release-page') await window.webkit.messageHandlers.bookHereModels.postMessage({action:'open-release'});
    if (action === 'open-tutorial') tutorial?.start(true);
    if (action === 'jump-page') openPageJump();
    if (action === 'reading-reference') openReadingReference();
    if (action === 'page-back' || action === 'page-forward') {
      await turnPage(action === 'page-back' ? -1 : 1);
      if (action === 'page-forward') tutorial?.observe('pageForward');
    }
    if (['contents','appearance','speech'].includes(action)) {
      setMobileCompanion(false);
      drawer = drawer === action ? '' : action;
      paintDrawer();
      if (drawer) tutorial?.observe(drawer);
    }
    if (action === 'close-drawer') closeDrawer();
    if (action === 'reader-tools') setReaderTools(!readerToolsExpanded);
    if (action === 'notes-start' && companionOpen && companionSettings?.enabled) {
      toggleImmersive();
      showAutoNotes(true);
      return;
    }
    if (action === 'notes-toggle' && autoNotes) return showAutoNotes(true, !notesExpanded);
    if (action === 'notes-move') item.closest('.auto-notes').classList.toggle('note-top');
    if (action === 'notes-stop') return showAutoNotes(false);
    if (action === 'companion-size') {
      const expanded = item.closest('.companion-panel').classList.toggle('companion-large');
      item.title = expanded ? '缩小问答区' : '扩大问答区';
      item.setAttribute('aria-label', item.title);
      item.setAttribute('aria-pressed', String(expanded));
    }
    if (action === 'clear-passage') {
      selectedPassage = '';
      window.getSelection()?.removeAllRanges();
      refreshExcerptPreview();
    }
    if (item.dataset.companionSuggestion) {
      const question = item.form.elements.question;
      question.value = interfaceText(item.dataset.companionSuggestion);
      question.focus();
    }
    if (action === 'companion-edit') {
      const panel = item.closest('#reader-companion');
      const editor = panel.querySelector('.companion-onboard');
      if (editor?.querySelector('[data-saving]')) return;
      for (const main of panel.querySelectorAll('.auto-consent,[data-companion-question],[data-companion-unavailable]')) {
        main.hidden = !editor;
      }
      if (editor) editor.remove();
      else {
        panel.insertAdjacentHTML('beforeend', `<div class="companion-onboard">${companionFields(true)}</div>`);
        configureCompanionForm();
      }
      item.setAttribute('aria-pressed', String(!editor));
      item.title = editor ? '模型设置' : '返回问答';
      item.setAttribute('aria-label', item.title);
    }
    if (action === 'companion') {
      if (mobile && current) {
        if (!companionSettings.enabled && !companionOpen) {
          closeDrawer();
          setMobileCompanion(true);
          return;
        }
        closeDrawer();
        if (autoNotes && immersive) toggleImmersive();
        setMobileCompanion(!companionOpen);
        if (!companionOpen) document.querySelector('.reader-top [data-action="companion"]')?.focus({ preventScroll:true });
        return;
      }
      if (!companionSettings.ready) {
        notify(companionSettings.provider === 'local' ? '请先下载本机模型。' : '请先到书架的「阅读伴侣」设置填写模型和 API 配置。');
        return;
      }
      item.disabled = true;
      try {
        Object.assign(companionSettings, await json(companionEndpoint, write('PUT', { enabled:!companionSettings.enabled })));
        if (current) {
          paintCompanion();
          document.querySelector('.reader-top [data-action="companion"]')?.focus({ preventScroll:true });
        } else paintCompanionToggle();
      } finally {
        item.disabled = false;
      }
    }
    if (action === 'note-reset') {
      item.form.elements.notePrompt.value = companionSettings.defaultNotePrompt;
      item.form.elements.notePrompt.focus();
    }
    if (action === 'companion-prompt-reset') {
      const prompt = item.form.elements.prompt;
      prompt.value = companionSettings.defaultPrompt;
      prompt.focus();
    }
    if (action === 'companion-test') {
      const form = item.form;
      const local = companionSettings.provider === 'local';
      form.dataset.testing = 'true';
      paintCompanionActions(form);
      try {
        await json(companionEndpoint + '/test', write('POST', {}));
        notify(local ? '本机模型已返回测试结果。' : '连接成功，模型已返回测试结果。');
      } finally {
        delete form.dataset.testing;
        if (form.isConnected) paintCompanionActions(form);
      }
    }
    if (action === 'companion-retry') updateCompanion(0);
    if (action === 'fullscreen') {
      if (!document.fullscreenEnabled && !androidSpeech?.setReaderFullscreen) return toggleImmersive();
      fullscreenAnchor = pager?.paged ? readingLocation : null;
      if (androidSpeech?.setReaderFullscreen) androidSpeech.setReaderFullscreen(!nativeFullscreen);
      else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }
    if (action === 'size-down' || action === 'size-up') {
      const size = Math.min(38, Math.max(14, appearance.size + (action === 'size-up' ? 1 : -1)));
      saveAppearance({ size });
      document.querySelector('input[data-appearance="size"]').value = size;
      document.querySelector('[data-output="size"]').textContent = size;
    }
    if (action === 'reset-appearance') {
      saveAppearance({ ...defaultAppearance, interface:appearance.interface, volumePaging:appearance.volumePaging });
      current ? paintDrawer() : renderShelf();
      document.querySelector('[data-action="reset-appearance"]')?.focus({ preventScroll:true });
    }
    if (action === 'pdf-view') {
      if (mobile && imageOnlyPdf() && pdfOriginal) {
        notify('这一页没有可提取文字，可用阅读伴侣发送当前页图像。');
        return;
      }
      readingLocation = currentLocation();
      pdfOriginal = !pdfOriginal;
      renderReader();
    }
    if (action === 'play') run ? await toggleSpeechPause() : void play(true);
    if (['segment-prev','segment-next'].includes(action)) {
      const playing = Boolean(run);
      const next = segmentIndex + (action === 'segment-next' ? 1 : -1);
      if (next < 0 || next >= chapter.segments.length) return;
      stop();
      localStorage.removeItem('bookhere.narration.' + current.id);
      markSegment(next);
      if (playing) void play();
    }
  } catch (error) { notify(error.message); }
});
function change(event) {
  const target = event.target;
  if (mobile && target.id === 'interface-language') {
    if (['en','zh-CN'].includes(target.value)) {
      localStorage.setItem('bookhere.interfaceLanguage', target.value);
      location.reload();
    }
    return;
  }
  const value = target.type === 'range' ? Number(target.value) : target.value;
  if (target.name === 'includePage') refreshExcerptPreview();
  const output = target.parentElement?.querySelector('[data-output]');
  if (output) output.textContent = value;
  if (target.name === 'provider' && target.form?.matches('[data-companion-settings]')) {
    configureCompanionForm();
  }
  if (target.id === 'search') { search = value; renderBooks(); }
  if (target.id === 'order') { if (page !== 'recent') order = value; renderBooks(); }
  if (target.id === 'category-filter') {
    categoryFilter = value;
    renderBooks();
    if (value === 'none') tutorial?.observe('category');
  }
  if (target.dataset.appearance) {
    const key = target.dataset.appearance;
    const setting = target.type === 'checkbox' ? target.checked : key === 'width' ? Number(value) : value;
    saveAppearance({ [key]:setting });
    const rangeOutput = document.querySelector(`[data-output="${key}"]`);
    if (rangeOutput) rangeOutput.textContent = setting;
    if (key === 'mode' && setting === 'page') tutorial?.observe('pageMode');
  }
  if (target.dataset.speech && (event.type === 'change' || target.type === 'range')) {
    if (target.dataset.speech === 'voice') stopVoicePreview();
    if (event.type === 'change') stop();
    const key = target.dataset.speech;
    speech[key] = value;
    if (key === 'voice') rememberVoice(value);
    if (key === 'provider') {
      speech.voice = preferredVoices[value] || '';
      speech.emotion = 'neutral';
      const provider = providers.find(item => item.id === value);
      speech.rate = Math.min(provider?.maxRate ?? 2, Math.max(provider?.minRate ?? .5, speech.rate));
      current ? paintDrawer() : renderShelf();
    }
    localStorage.setItem('bookhere.speech',JSON.stringify(speech));
  }
}
app.addEventListener('input', event => { if (event.target.type === 'range' || event.target.id === 'search') change(event); });
app.addEventListener('change', change);
app.addEventListener('dblclick', event => {
  const node = event.target.closest('[data-block]');
  const caret = node && document.caretRangeFromPoint?.(event.clientX,event.clientY);
  const next = node && chapter && segmentAt(Number(node.dataset.block), caret?.startContainer === node.firstChild ? caret.startOffset : 0);
  if (typeof next !== 'number' || next < 0) return;
  const playing = Boolean(run);
  stop();
  markSegment(next,false);
  if (playing) void play();
});
function animatePage(direction) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const viewport = document.querySelector('.page-viewport');
  if (!viewport?.animate) return;
  viewport.getAnimations().forEach(animation => animation.cancel());
  viewport.animate([{ opacity:.72, translate:`${direction * 22}px 0` },{ opacity:1, translate:'0 0' }],
    { duration:180, easing:'ease-out' });
}

function openPageJump() {
  if (!pager?.paged) return;
  pageJump.innerHTML = `<form><h2 id="page-jump-title">跳到本节页码</h2>
    <label class="field">页码<input required type="number" name="page" min="1" max="${pager.pageCount}" value="${pager.currentPage}"></label>
    <div class="manager-actions"><button type="button" class="button" data-close>取消</button><button class="button primary">前往</button></div></form>`;
  pageJump.showModal();
  pageJump.querySelector('input').select();
}
document.addEventListener('selectionchange', () => {
  const selection = window.getSelection();
  const body = document.querySelector('.reader-copy');
  if (selection && !selection.isCollapsed && body?.contains(selection.anchorNode) && body.contains(selection.focusNode)) {
    selectedPassage = selection.toString().trim().slice(0,1200);
    selectedReferenceText = selectedPassage.slice(0,120);
    refreshExcerptPreview();
  }
});

function openReadingReference() {
  if (!current) return;
  reference.innerHTML = `<form><h2 id="reading-reference-title">查阅背景资料</h2>
    <label class="field">搜索词<input name="query" required maxlength="120" value="${enc(selectedReferenceText || chapter.title)}"></label>
    <p class="help">搜索会在手机浏览器打开。这一栏里的文字将发送给你选择的搜索服务。</p>
    <div class="manager-actions"><button class="button" type="button" data-close>取消</button><button class="button" type="submit" value="encyclopedia">维基百科</button>
    <button class="button primary" type="submit" value="web">网页搜索</button></div></form>`;
  reference.showModal();
}
reference.addEventListener('click', event => { if (event.target.closest('[data-close]')) reference.close(); });
reference.addEventListener('submit', event => {
  event.preventDefault();
  const query = String(new FormData(event.target).get('query') || '').trim();
  if (!query) return;
  reference.close();
  const service = event.submitter?.value || 'web';
  if (androidSpeech) androidSpeech.openReference(service,query);
  else window.webkit.messageHandlers.bookHereModels.postMessage({ action:'reference', service, query })
    .catch(error => notify(error.message));
});
pageJump.addEventListener('click', event => { if (event.target.closest('[data-close]')) pageJump.close(); });
pageJump.addEventListener('submit', event => {
  event.preventDefault();
  if (!pager?.paged || !pager.go(Number(new FormData(event.target).get('page')))) return;
  const { block, offset } = pager.currentLocation();
  if (!run) { record(block,offset); flushProgress(); }
  else updateCompanion();
  pageJump.close();
});

async function turnPage(direction, animated = Boolean(mobile)) {
  if (turningPage) return;
  const fixedPage = pdfOriginal || current.format === 'CBZ' || current.format === 'CBR';
  if (pager?.paged) {
    if (pager.turn(direction)) {
      if (animated) animatePage(direction);
      const { block, offset } = pager.currentLocation();
      if (!run) {
        record(block, offset);
        flushProgress();
      } else updateCompanion();
      return;
    }
  } else if (!fixedPage) {
    const top = window.scrollY;
    const end = document.scrollingElement.scrollHeight - window.innerHeight;
    const distance = Math.max(100, window.innerHeight - 48);
    if (direction > 0 ? top < end - 2 : top > 2) {
      window.scrollTo({ top:Math.min(end, Math.max(0, top + direction * distance)), behavior:animated ? 'smooth' : 'instant' });
      return;
    }
  }
  const index = chapterIndex + direction;
  if (!current.chapters[index]) return;
  turningPage = true;
  try {
    if (!await openChapter(current, index)) {
      pendingVolumeTurns.length = 0;
      return;
    }
    if (direction < 0 && !fixedPage) {
      if (pager?.paged) {
        pager.finish();
        const { block, offset } = pager.currentLocation();
        record(block, offset);
        flushProgress();
      } else window.scrollTo(0, document.scrollingElement.scrollHeight);
    }
    if (animated) animatePage(direction);
  } catch (error) {
    notify(error.message);
  } finally {
    turningPage = false;
    while (pendingVolumeTurns.length && !turningPage && canTurnWithVolume()) {
      void turnPage(pendingVolumeTurns.shift(), false);
    }
  }
}

function canTurnWithVolume() {
  return Boolean(current && chapter && !drawer && appearance.volumePaging && !tutorial?.running &&
    !document.hidden && (!run || run.paused) && !document.querySelector('dialog[open]') &&
    !document.activeElement?.matches('textarea, input:not([type=checkbox]), select, [contenteditable]'));
}
function syncVolumePaging() {
  const enabled = canTurnWithVolume();
  if (!enabled) pendingVolumeTurns.length = 0;
  androidSpeech?.setVolumePaging?.(enabled);
  iosVolume?.postMessage(enabled);
}
document.addEventListener('visibilitychange', syncVolumePaging);
window.addEventListener('pageshow', syncVolumePaging);
window.addEventListener('focus', syncVolumePaging);
document.addEventListener('focusin', syncVolumePaging);
document.addEventListener('focusout', () => queueMicrotask(syncVolumePaging));
const dialogState = new MutationObserver(syncVolumePaging);
for (const dialog of document.querySelectorAll('dialog')) dialogState.observe(dialog, {attributes:true, attributeFilter:['open']});
window.addEventListener('bookherevolumeunavailable', () => notify('系统音量暂不可用，恢复后将自动重试。'));
window.addEventListener('bookherevolume', event => {
  if (!canTurnWithVolume() || ![-1, 1].includes(event.detail)) return;
  if (turningPage) {
    pendingVolumeTurns.push(event.detail);
    return;
  }
  // Smooth scrolling coalesces consecutive volume presses into one short jump.
  void turnPage(event.detail, false);
});
window.addEventListener('bookhereback', () => { if (immersive) toggleImmersive(); });
function setReaderTools(expanded) {
  readerToolsExpanded = expanded;
  const tools = document.querySelector('#reader-tools');
  if (!tools) return;
  tools.dataset.expanded = String(expanded);
  tools.inert = !expanded;
  const toggle = document.querySelector('.reader-bar [data-action="reader-tools"]');
  toggle.textContent = expanded ? '收起工具栏' : '展开工具栏';
  toggle.setAttribute('aria-expanded', String(expanded));
  if (!expanded) {
    closeDrawer();
    setMobileCompanion(false);
  }
}

function toggleImmersive() {
  const reader = document.querySelector('.reader');
  if (!reader) return;
  closeDrawer();
  immersive = !immersive;
  if (mobile) setReaderTools(!immersive);
  reader.dataset.immersive = String(immersive);
}
let touchStart;
app.addEventListener('pointerdown', event => {
  if (!mobile || event.pointerType !== 'touch' || !event.isPrimary || tutorial?.running ||
      !event.target.closest('.reader') || event.target.closest('.reader-top,.reader-controls,.drawer,.companion-panel,.auto-notes,.player,button,input,select,a')) return;
  touchStart = { id:event.pointerId, x:event.clientX, y:event.clientY, started:performance.now() };
});
app.addEventListener('pointercancel', event => {
  if (touchStart?.id === event.pointerId) touchStart = null;
});
app.addEventListener('pointerup', event => {
  if (touchStart?.id !== event.pointerId) return;
  const { x,y,started } = touchStart;
  touchStart = null;
  if (!current || tutorial?.running || !window.getSelection()?.isCollapsed) return;
  const dx = event.clientX - x;
  const dy = event.clientY - y;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (!drawer) void turnPage(dx < 0 ? 1 : -1);
    return;
  }
  if (Math.abs(dx) > 12 || Math.abs(dy) > 12 || performance.now() - started > 450) return;
  const ratio = event.clientX / innerWidth;
  if (ratio >= .30 && ratio <= .70) toggleImmersive();
  else if (!drawer) void turnPage(ratio < .30 ? -1 : 1);
});

let layoutFrame;
function refreshPageLayout() {
  if (!pager?.paged || layoutFrame) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0;
    if (pager?.paged) pager.reflow(appearance.mode, fullscreenAnchor || readingLocation);
    if (fullscreenAnchor) {
      readingLocation = fullscreenAnchor;
      fullscreenAnchor = null;
    }
  });
}
window.addEventListener('resize', refreshPageLayout);
const pageLayoutObserver = new ResizeObserver(refreshPageLayout);
app.addEventListener('load', event => {
  if (event.target.matches?.('.page-strip img')) refreshPageLayout();
}, true);

document.addEventListener('keydown', event => {
  if (tutorial?.running) return;
  if (event.key === 'Escape' && drawer) {
    closeDrawer();
    return;
  }
  if (!current || !chapter || drawer || event.defaultPrevented || event.isComposing ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.target.closest?.('input,select,textarea,[contenteditable],[role="slider"]')) return;
  const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!direction) return;
  event.preventDefault();
  void turnPage(direction);
});
file.addEventListener('change', async () => {
  const files = [...file.files];
  file.value = '';
  let count = 0;
  const errors = [];
  for (const book of files) {
    notify('正在导入 ' + book.name);
    try {
      const form = new FormData();
      form.append('book',book);
      const added = await json('/api/books', { method:'POST', body:form });
      if (!shelf.find(item => item.id === added.id)) shelf.unshift(added);
      count++;
    } catch (error) { errors.push(book.name + '：' + error.message); }
  }
  if (!current) { page = 'shelf'; search = ''; renderShelf(); }
  if (files.length) notify([count ? `已导入 ${count} 本书。` : '', ...errors].filter(Boolean).join(' '));
});

function refreshSystemVoiceSettings() {
  if (speech.provider !== 'system') return;
  if (drawer === 'speech') paintDrawer();
  if (!current && page === 'preferences') renderShelf();
}
window.speechSynthesis?.addEventListener('voiceschanged', refreshSystemVoiceSettings);
window.addEventListener('bookhereandroidvoices', refreshSystemVoiceSettings);
function tutorialHome(target = 'shelf') {
  stop();
  flushProgress();
  ++navigation;
  current = chapter = null;
  drawer = '';
  page = target;
  renderShelf();
  window.scrollTo(0,0);
}
if (mobile) tutorial = createOnboarding({
  enter() {
    tutorialSnapshot = { appearance:{ ...appearance }, categoryFilter, search, order };
    categoryFilter = search = '';
    appearance.mode = 'scroll';
    tutorialHome();
  },
  async openPractice() {
    const book = await json('/api/books/bookhere-practice');
    await openChapter(book,0);
  },
  returnHome:tutorialHome,
  closeAppearance:closeDrawer,
  exit(replay) {
    if (!tutorialSnapshot) return;
    Object.assign(appearance,tutorialSnapshot.appearance);
    ({ categoryFilter, search, order } = tutorialSnapshot);
    tutorialSnapshot = null;
    tutorialHome(replay ? 'display' : 'shelf');
  }
});
renderShelf();
Promise.allSettled([json('/api/books'),json('/api/tts/providers')]).then(([books, services]) => {
  if (books.status === 'fulfilled') shelf = books.value;
  else notify(books.reason.message);
  if (services.status === 'fulfilled') {
    providers = services.value;
    if (preferredVoices.kokoro && !/^(?:0|2|10[3-9]|11[0-2])$/.test(preferredVoices.kokoro)) {
      preferredVoices.kokoro = '105';
      localStorage.setItem('bookhere.voices',JSON.stringify(preferredVoices));
    }
    if (speech.provider === 'kokoro' && !/^(?:0|2|10[3-9]|11[0-2])$/.test(speech.voice)) rememberVoice('105');
    if (!providers.some(provider => provider.id === speech.provider)) {
      speech.provider = 'system';
      speech.voice = preferredVoices.system || '';
      localStorage.setItem('bookhere.speech',JSON.stringify(speech));
    }
  }
  if (!current) renderShelf();
  window.reportBookHereStartup?.(books.status === 'fulfilled' ? 'ready' : 'storage-error');
  tutorial?.start();
});









