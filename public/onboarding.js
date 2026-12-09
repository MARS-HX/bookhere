const completedKey = 'bookhere.tutorial.completed';
const steps = [
  { title:'欢迎使用此书', text:'用一本练习书试一遍书架、翻页和朗读设置。书架上已有的书可以照常使用。', button:'开始体验' },
  { title:'在书架找书', text:'点开分类筛选，选择「未分类」。平时可以用「导入书籍」添加文件，点封面上的「⋯」管理书籍。', target:'#category-filter', event:'category' },
  { title:'打开练习书', text:'点「打开练习书」进入阅读页。平时点书架上的封面也可以打开一本书。', button:'打开练习书' },
  { title:'找到阅读外观', text:'点工具栏上的「Aa」，这里可以调节字体、配色和阅览模式。', target:'.reader-top [data-action="appearance"]', event:'appearance' },
  { title:'切换阅览模式', text:'选择「单页翻页」，看看正文如何分页。', target:'.drawer label:has([data-appearance="mode"][value="page"])', event:'pageMode' },
  { title:'翻到下一页', text:'点页底的「下一页」。朗读跨页时，此书也会跟随语音翻页。', target:'[data-action="page-forward"]', event:'pageForward' },
  { title:'找到朗读设置', text:'点工具栏上的耳机图标，打开朗读设置。', target:'.reader-top [data-action="speech"]', event:'speech' },
  { title:'设置朗读', text:'可以选择手机系统语音。从云端服务生成语音时，在这里配置 API，再选择音色。阅读页下方的播放键用于开始朗读。', button:'继续' },
  { title:'教程完成', text:'以后想再练习，可以在书架侧栏的「界面设置」里重新打开教程。', button:'完成' }
];

export function createOnboarding({ enter, openPractice, returnHome, closeAppearance, exit }) {
  const panel = document.createElement('section');
  panel.className = 'tutorial-card';
  panel.setAttribute('aria-labelledby','tutorial-title');
  panel.hidden = true;
  document.body.append(panel);
  let index = -1;
  let replay = false;
  let busy = false;
  let activeTarget;

  function refresh(scroll = false) {
    activeTarget?.classList.remove('tutorial-target');
    const selector = steps[index]?.target;
    activeTarget = selector ? document.querySelector(selector) : undefined;
    if (activeTarget) {
      activeTarget.classList.add('tutorial-target');
      if (scroll) activeTarget.scrollIntoView({ block:'nearest',inline:'nearest' });
    }
    const top = activeTarget?.getBoundingClientRect().top ?? 0;
    panel.dataset.position = top > innerHeight * .48 ? 'top' : 'bottom';
  }

  function show(next) {
    index = next;
    const step = steps[index];
    panel.hidden = false;
    panel.innerHTML = `<div class="tutorial-heading"><span>使用教程 · ${index + 1} / ${steps.length}</span>
      <button type="button" class="button tutorial-skip" data-tutorial="skip">${index === 0 ? '跳过' : '退出教程'}</button></div>
      <h2 id="tutorial-title" tabindex="-1">${step.title}</h2><p>${step.text}</p>
      ${step.button ? `<button type="button" class="button primary" data-tutorial="next">${step.button}</button>` : ''}`;
    refresh(true);
    panel.querySelector('h2').focus({ preventScroll:true });
  }

  function finish() {
    if (index < 0 || busy) return;
    localStorage.setItem(completedKey,'1');
    activeTarget?.classList.remove('tutorial-target');
    activeTarget = undefined;
    panel.hidden = true;
    index = -1;
    exit(replay);
  }

  panel.addEventListener('click',async event=>{
    const item = event.target.closest('[data-tutorial]');
    if (!item || busy) return;
    if (item.dataset.tutorial === 'skip' || index === steps.length - 1) return finish();
    busy = true;
    item.disabled = true;
    try {
      if (index === 0) enter();
      if (index === 2) await openPractice();
      if (index === 7) returnHome();
      show(index+1);
    } catch (error) {
      panel.querySelector('p').textContent = error.message || '无法打开练习书。';
    } finally { busy = false; item.disabled = false; }
  });

  return {
    start(manual = false) {
      if (index >= 0 || (!manual && localStorage.getItem(completedKey))) return;
      replay = manual;
      show(0);
    },
    observe(event) {
      if (busy || steps[index]?.event !== event) return;
      if (event === 'pageMode') closeAppearance();
      show(index+1);
    },
    permits(target) { return Boolean(activeTarget?.contains(target)); },
    refresh,
    get running() { return index >= 0; }
  };
}
