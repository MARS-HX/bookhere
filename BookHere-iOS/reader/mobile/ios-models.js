const handler = window.webkit?.messageHandlers?.bookHereModels;
export const hasIOSModels = Boolean(handler?.postMessage);
const catalog = {
  kokoro: {name:'Kokoro v1.1-zh INT8', description:'中英文 · 内置音色'},
  zipvoice: {name:'ZipVoice Distill INT8', description:'中英文 · 使用自己的参考录音'}
};
// The reader model shares the downloader, never the voice list or audio APIs.
const companion = {name:'Qwen3-0.6B', description:'文字问答和自动旁注都在本机离线处理。轻量模型可能答错，请对照原文。'};
let snapshot = {};
let statusError = '';
let pendingStatus;
let pollTimer;
const pendingActions = new Map();
const errors = new Map();
const phases = {
  available:'未安装', downloading:'正在下载', verifying:'正在校验', extracting:'正在解压安装',
  installed:'已安装', failed:'安装失败'
};
const inProgress = entry => ['downloading','verifying','extracting'].includes(entry?.phase);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

async function send(action, model, body) {
  return handler.postMessage({action, ...(model ? {model} : {}), ...(body === undefined ? {} : {body})});
}
export function iosModelFlags() {
  return Object.fromEntries(Object.keys(catalog).map(id => [id, Boolean(snapshot[id]?.installed)]));
}
function scheduleStatus() {
  clearTimeout(pollTimer);
  if (Object.values(snapshot).some(inProgress) || pendingActions.size) {
    pollTimer = setTimeout(refreshIOSModelStatus, 750);
  }
}
export function refreshIOSModelStatus() {
  if (!hasIOSModels) return Promise.resolve();
  if (pendingStatus) return pendingStatus;
  pendingStatus = (async () => {
    try {
      const fresh = await send('status');
      if (!fresh || !Object.keys(catalog).every(id => typeof fresh[id]?.installed === 'boolean')) {
        throw Error('本机模型状态无效。');
      }
      snapshot = fresh;
      statusError = '';
    } catch (error) { statusError = error.message || String(error); }
    finally {
      pendingStatus = undefined;
      window.dispatchEvent(new Event('bookhereiosmodelstatus'));
      scheduleStatus();
    }
  })();
  return pendingStatus;
}
export async function iosOfflineFetch(model, action, body = {}) {
  if (!Object.hasOwn(catalog,model)) throw Error('未知的本地模型。');
  const result = await send(action,model,body);
  if (action !== 'audio') return Response.json(result ?? {});
  if (!result?.data) throw Error('本地模型没有返回音频。');
  const raw = atob(result.data);
  const bytes = new Uint8Array(raw.length);
  for (let offset = 0; offset < raw.length; offset++) bytes[offset] = raw.charCodeAt(offset);
  return new Response(bytes, {headers:{'Content-Type':result.type || 'audio/wav'}});
}
function actionButton(id, action, text, disabled = false) {
  return `<button type="button" class="button" data-ios-model="${id}" data-ios-model-action="${action}" ${disabled ? 'disabled' : ''}>${text}</button>`;
}
function modelRow(id, meta, provider) {
  const busy = Object.values(snapshot).some(inProgress) || pendingActions.size > 0;
  const state = snapshot[id] || {};
  const active = inProgress(state);
  const phase = phases[state.phase] || (state.installed ? '已安装' : '读取状态中');
  const size = Number(state.downloadBytes);
  const approx = size > 0 ? Math.round(size / 1048576) : {kokoro:140,zipvoice:156,qwen3:378}[id];
  const progress = active && Number.isFinite(state.progress) ? ' ' + Math.max(0, Math.min(100, Math.floor(state.progress))) + '%' : '';
  const failure = errors.get(id) || state.error;
  let buttons;
  if (active) buttons = actionButton(id,'cancel','取消',pendingActions.has(id));
  else if (state.installed) {
    const using = provider === 'device-' + id;
    buttons = id === 'qwen3' ? '' : actionButton(id,'use',using ? '使用中' : '使用',using || busy);
    buttons += actionButton(id,'remove','删除',busy);
  } else buttons = actionButton(id,'install',failure || state.phase === 'failed' ? '重试下载' : '下载并安装',!state.phase || Boolean(statusError) || busy);
  const detail = id === 'qwen3' ? `<small>Q4_K_M · ${approx} MiB</small><small>${meta.description}</small>` : `<small>${meta.description} · 约 ${approx} MiB</small>`;
  return `<div class="cache-row" data-ios-model-row="${id}"><div><strong>${meta.name}</strong>${detail}<small><span>${escape(phase)}</span>${progress}${failure ? ' · ' + escape(failure) : ''}</small></div><div class="actions">${buttons}</div></div>`;
}
function statusWarning() {
  return statusError ? `<p role="status">${escape(statusError)} ${actionButton('','refresh','刷新状态')}</p>` : '';
}
export function iosModelRows(provider) {
  return Object.entries(catalog).map(([id, meta]) => modelRow(id, meta, provider)).join('') + statusWarning();
}
export function iosCompanionModel() {
  return {
    installed:snapshot.qwen3?.installed,
    busy:pendingActions.has('qwen3'),
    html:modelRow('qwen3', companion) + statusWarning()
  };
}
export function iosModelPanel(provider) {
  return `<section class="offline-models" aria-label="本机离线模型"><h3>本机离线模型</h3><div data-ios-model-list>${iosModelRows(provider)}</div></section>`;
}
export async function changeIOSModel(action,id) {
  if (action === 'refresh') return refreshIOSModelStatus();
  const meta = id === 'qwen3' ? companion : Object.hasOwn(catalog,id) && catalog[id];
  if (!meta || !['install','remove','cancel'].includes(action) || pendingActions.has(id)) return;
  if (action === 'remove' && !window.confirm('删除已下载的 ' + meta.name + ' 模型？')) return;
  pendingActions.set(id,action);
  errors.delete(id);
  window.dispatchEvent(new Event('bookhereiosmodelstatus'));
  try { await send(action,id); }
  catch (error) { errors.set(id,error.message || String(error)); }
  finally {
    pendingActions.delete(id);
    // A status request issued before the change may still be in flight.
    if (pendingStatus) await pendingStatus;
    await refreshIOSModelStatus();
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && hasIOSModels) void refreshIOSModelStatus();
});
