import {hasIOSModels, iosModelFlags, refreshIOSModelStatus, iosOfflineFetch} from './ios-models.js';
import { formats, parseLocalBook } from './books.js';
import { samples } from './shared/samples.js';
import { narrationSegments } from './shared/segments.js';
import { checkMimoConnection } from './shared/tts-chinese.js';
import { builtInProviders, editClonedVoice, previewLocalVoice } from './shared/tts-providers.js';
import { providerVoices } from './shared/tts-voices.js';
import { createTtsLimiter } from './shared/tts-limiter.js';
import { getFields, isVoice, isLocalTtsUrl, localTtsAddress, narrationEmotion } from './shared/tts-fields.js';
import { setTtsFetch } from './shared/tts-network.js';
import { bookChanges } from '../book-management.js';
import { practiceBook } from './practice-book.js';

const db = new Promise((resolve,reject) => {
  const request = indexedDB.open('bookhere-device',1);
  request.onupgradeneeded = () => {
    for (const name of ['books','progress','settings','audio']) request.result.createObjectStore(name);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function store(name, method, ...args) {
  const database = await db;
  return new Promise((resolve,reject) => {
    const tx = database.transaction(name,method === 'put' ? 'readwrite' : 'readonly');
    const request = tx.objectStore(name)[method](...args);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error);
  });
}

async function mutateBook(book, action) {
  const database = await db;
  return new Promise((resolve,reject) => {
    const tx = database.transaction(['books','progress','audio'],'readwrite');
    let result;
    let error;
    tx.oncomplete = () => error ? reject(error) : resolve(result);
    tx.onabort = () => reject(tx.error || error);
    const apply = stored => {
      if (!stored || stored.hidden || stored.addedAt !== book.addedAt) { error = failure('找不到这本书。',404); return; }
      result = action(tx, stored);
    };
    const request = tx.objectStore('books').get(book.id);
    request.onsuccess = () => apply(request.result || getSample(book.id));
  });
}

async function fingerprint(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
    .map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
const dict = new Map();
// Store bytes in IndexedDB; WebKit may reject File and Blob writes.
async function binaryRecord(blob) {
  return { bytes:await blob.arrayBuffer(), type:blob.type, size:blob.size };
}
function readBlob(value) {
  return value instanceof Blob ? value : new Blob([value.bytes], { type:value.type });
}
function picture(book,id) {
  if (!id || !book.assets?.[id]) return null;
  const key = book.id + '/' + id;
  if (!dict.has(key)) dict.set(key,URL.createObjectURL(readBlob(book.assets[id])));
  return dict.get(key);
}
const response = (data,status=200) => Response.json(data,{ status });
const failure = (message,status=400) => Object.assign(Error(message),{ status });
const system = { id:'system',name:'手机系统语音',configured:true,pitch:true,emotion:false };

function deviceFetch(url, options = {}, native) {
  return new Promise((resolve,reject) => {
    const id = crypto.randomUUID();
    const signal = options.signal;
    const abort = () => settle(() => reject(signal.reason || new DOMException('Aborted','AbortError')));
    const settle = complete => {
      window.removeEventListener('bookhereandroidnetwork', receive);
      signal?.removeEventListener('abort', abort);
      complete();
    };
    function receive(event) {
      if (event.detail.id !== id) return;
      const result = event.detail.result;
      settle(() => {
        if (result.error) {
          reject(new DOMException('Phone network error',result.error));
          return;
        }
        const headers = {};
        if (result.type) headers['Content-Type'] = result.type;
        if (result.retry) headers['Retry-After'] = result.retry;
        const body = result.data ? Uint8Array.from(atob(result.data),c=>c.charCodeAt(0)) : null;
        resolve(new Response(body,{ status:result.status,headers }));
      });
    }
    if (signal?.aborted) return abort();
    window.addEventListener('bookhereandroidnetwork',receive);
    signal?.addEventListener('abort', abort, { once:true });
    try {
      if (native?.companionAction) window.BookHereAndroid.companionRequest(id, native.companionAction, options.body || '{}');
      else if (native) window.BookHereAndroid.offlineRequest(id, native.model, native.action, options.body || '{}');
      else window.BookHereAndroid.request(id,url,options.method || 'GET',JSON.stringify(options.headers || {}),options.body || '');
    } catch (error) { settle(() => reject(error)); }
  });
}
if (window.BookHereAndroid) setTtsFetch(deviceFetch);

const offlineFetch = (model, action, body) => hasIOSModels
  ? iosOfflineFetch(model, action, body)
  : deviceFetch('', { body:JSON.stringify(body || {}) }, { model, action });
function offlineModels() {
  if (hasIOSModels) return iosModelFlags();
  return JSON.parse(window.BookHereAndroid?.offlineModels?.() || '{}');
}
function offlineProviders() {
  const state = offlineModels();
  return [['kokoro','手机离线 · Kokoro','3'],['zipvoice',hasIOSModels ? '手机离线 · ZipVoice' : '手机离线 · 音色克隆','']].filter(([model]) => model in state)
    .map(([model,name,voice]) => ({
      id:'device-' + model, model, name, voice, offline:true, configured:state[model],
      minRate:0.5, maxRate:2, pitch:false, emotion:false, fingerprint:[hasIOSModels ? 'ios-sherpa-wav-1' : 'sherpa-onnx-1.12.40-aac',model],
      request: settings => offlineFetch(model,'audio',settings)
    }));
}
function providersFor(settings) {
  return [...offlineProviders(), ...builtInProviders(settings)];
}
function providerList(settings) {
  return [system,...providersFor(settings).map(({ id,name,configured,voice,pitch,emotion,minRate,maxRate,offline }) =>
    ({ id,name,configured,voice,pitch,emotion,minRate,maxRate,offline,editable:true }))];
}
function describe(id, settings) {
  return getFields(id)?.filter(([key])=>!isVoice(key)).map(([key,label,secret=false])=>({
    key,label,secret,...(secret ? { stored:Boolean(settings[key]) } : { value:settings[key] || '' })
  }));
}
let saving = Promise.resolve();
function updateSettings(id, input) {
  const finish = saving.then(async () => {
    const saved = await store('settings','get','tts') || {};
    for (const field of describe(id,saved)) {
      if (!Object.hasOwn(input,field.key)) continue;
      const value = input[field.key];
      if (field.secret && value === null) { delete saved[field.key]; continue; }
      if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f]/.test(value)) throw failure(`${field.label}格式无效。`);
      const clean = value.trim();
      if (clean && isLocalTtsUrl(field.key)) {
        if (!localTtsAddress(clean)) throw failure('请输入本机或局域网服务地址，例如 http://192.168.1.10:8765。');
      } else if (clean && field.key.endsWith('_URL')) {
        const url = URL.parse(clean);
        if (!url || url.protocol !== 'https:' || url.username || url.password) throw failure('请输入有效的 HTTPS API 地址。');
      }
      if (clean && ['DASHSCOPE_WORKSPACE_ID','AZURE_SPEECH_REGION'].includes(field.key) && !/^[a-z0-9-]+$/i.test(clean)) {
        throw failure(`${field.label}格式无效。`);
      }
      if (clean || !field.secret) saved[field.key] = clean;
    }
    await store('settings','put',saved,'tts');
    return saved;
  });
  saving = finish.catch(()=>{});
  return finish;
}

const queue = createTtsLimiter();
const audioJobs = new Map();
const activeAudio = new Map();
let clearingAudio = false;
const audioRange = id => IDBKeyRange.bound(id + '/',id + '/\uffff');

async function cacheStats(id) {
  const database = await db;
  return new Promise((resolve,reject) => {
    const tx = database.transaction('audio');
    const result = { total:{ count:0, bytes:0 }, book:id ? { count:0, bytes:0 } : null };
    const request = tx.objectStore('audio').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const bytes = cursor.value.size || 0;
      result.total.count++;
      result.total.bytes += bytes;
      if (id && String(cursor.key).startsWith(id + '/')) {
        result.book.count++;
        result.book.bytes += bytes;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
  });
}

async function clearAudio(id) {
  if (clearingAudio) throw failure('正在清理语音缓存。',409);
  clearingAudio = true;
  try {
    await Promise.allSettled([...activeAudio].filter(([,book]) => !id || book === id).map(([job]) => job));
    const database = await db;
    await new Promise((resolve,reject) => {
      const tx = database.transaction('audio','readwrite');
      const cache = tx.objectStore('audio');
      if (id) cache.delete(audioRange(id));
      else cache.clear();
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally { clearingAudio = false; }
}

async function audio(book, chapter, input, provider) {
  if (clearingAudio) throw failure('正在清理语音缓存，请稍后重试。',409);
  const job = generateAudio(book, chapter, input, provider);
  activeAudio.set(job,book.id);
  try { return await job; }
  finally { activeAudio.delete(job); }
}

async function generateAudio(book, chapter, input, provider) {
  const segment = chapter && narrationSegments(chapter)[Number(input.segment)];
  if (!segment) throw failure('当前段落没有可朗读的文字。',404);
  if (!provider?.configured) throw failure('请先配置所选语音服务。');
  const options = {
    text:segment.text,
    voice:String(input.voice || provider.voice).slice(0,100),
    rate:Math.min(provider.maxRate ?? 2,Math.max(provider.minRate ?? .5,Number(input.rate) || 1)),
    pitch:provider.pitch ? Math.min(6,Math.max(-6,Math.round(Number(input.pitch) || 0))) : 0,
    emotion:narrationEmotion(provider, input.emotion)
  };
  const key = book.id + '/' + await fingerprint(new TextEncoder().encode(JSON.stringify([provider.id,provider.fingerprint,options])));
  const previous = await store('audio','get',key);
  if (previous) return new Response(readBlob(previous));
  if (!audioJobs.has(key)) {
    const task = (async () => {
      const consume = async reply=>{
        if (!reply.ok && provider.offline) throw failure((await reply.json()).error || '手机离线合成失败。',502);
        if (!reply.ok) throw failure(`${provider.name} 返回 HTTP ${reply.status}。`,502);
        const source = await reply.blob();
        if (!source.size || /text\/|application\/json/i.test(source.type)) throw failure('语音服务没有返回音频。',502);
        return source;
      };
      const blob = provider.offline
        ? await provider.request(options).then(consume)
        : await queue(provider.id,()=>provider.request(options),consume);
      const record = await binaryRecord(blob);
      await mutateBook(book,tx=>tx.objectStore('audio').put(record,key));
      return blob;
    })();
    audioJobs.set(key,task);
    task.finally(()=>audioJobs.delete(key)).catch(()=>{});
  }
  return new Response(await audioJobs.get(key));
}

function getSample(id) {
  if (id === practiceBook.id) return practiceBook;
  const sample = samples.find(item=>item.id === id);
  return sample && { ...sample,format:'示例',addedAt:'2026-01-01' };
}
async function metadata(book) {
  const { chapters, assets, original, ...rest } = book;
  const progress = book.id === practiceBook.id ? null : await store('progress','get',book.id);
  return { ...rest,cover:picture(book,book.cover),progress,
    chapters:chapters.map(chapter=>({ title:chapter.title,blocks:chapter.blocks.length })) };
}

const imports = new Map();
async function importBook(input) {
  const file = input?.get('book');
  if (!(file instanceof Blob)) throw failure('请选择书籍文件。');
  if (file.size > 100 * 1024 * 1024) throw failure('单本书籍上限为 100 MB。',413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = (await fingerprint(bytes)).slice(0,32);
  const existing = await store('books','get',id);
  if (existing) return response(await metadata(existing));
  if (!imports.has(id)) {
    const task = (async () => {
      const assets = {};
      const saveImage = blob => {
        const name = 'image-' + Object.keys(assets).length;
        assets[name] = blob;
        return name;
      };
      const parsed = await parseLocalBook(file,bytes,saveImage);
      for (const name of Object.keys(assets)) assets[name] = await binaryRecord(assets[name]);
      const book = { ...parsed,id,assets,addedAt:new Date().toISOString() };
      if (parsed.fixed === 'pdf') book.original = {bytes:bytes.buffer, type:'application/pdf'};
      await store('books','put',book,id);
      return book;
    })();
    imports.set(id,task);
    task.finally(()=>imports.delete(id)).catch(()=>{});
  }
  return response(await metadata(await imports.get(id)),201);
}

export function configureMobileFilePicker(input) { input.accept = formats; }

export async function mobileApi(url, options = {}) {
  try {
    const [, api, route, id, action, index] = url.split('/');
    const method = options.method || 'GET';
    if (api !== 'api') throw failure('无效的本地操作。',404);
    options.signal?.throwIfAborted();
    const input = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
    if (route === 'reading-companion') {
      const companionAction = !id && ['GET','PUT'].includes(method) ? method
        : method === 'POST' && (!id || id === 'test') ? (id || 'ask') : '';
      if (!companionAction || action) throw failure('未知阅读伴侣操作。',404);
      const companion = window.webkit?.messageHandlers?.bookHereCompanion;
      if (!companion) return await deviceFetch('', options, { companionAction });
      const requestId = crypto.randomUUID();
      const cancel = () => companion.postMessage({ action:'cancel', id:requestId }).catch(() => {});
      options.signal?.addEventListener('abort', cancel, { once:true });
      try {
        const result = await companion.postMessage({ action:companionAction, body:input || {}, id:requestId });
        options.signal?.throwIfAborted();
        return response(result);
      } finally {
        options.signal?.removeEventListener('abort', cancel);
      }
    }
    if (route === 'tts') {
      if (id === 'models') {
        if (!action && method === 'GET') return response(offlineModels());
        if (!['kokoro','zipvoice'].includes(action) || !(action in offlineModels()) || method !== 'POST') {
          throw failure('找不到所选的离线模型。',404);
        }
        return offlineFetch(action, input?.import ? 'import' : 'install');
      }
      if (id === 'cache') {
        if (method === 'DELETE') {
          await clearAudio(action);
          return new Response(null,{ status:204 });
        }
        if (method === 'GET') return response(await cacheStats(action));
        throw failure('无效的缓存操作。',405);
      }
      const settings = await store('settings','get','tts') || {};
      if (id === 'providers') {
        if (hasIOSModels) await refreshIOSModelStatus();
        return response(providerList(settings));
      }
      const service = action;
      const provider = providersFor(settings).find(item=>item.id === service);
      if (!provider) throw failure('找不到语音服务。',404);
      if (provider.offline) {
        if (!provider.configured) throw failure('请先下载离线模型。');
        if (index === 'voices' && method === 'GET') return offlineFetch(provider.model,'voices');
        if (index === 'voices' && method === 'POST' && provider.model === 'zipvoice') {
          return offlineFetch(provider.model,'profile',input);
        }
        if (index === 'preview' && method === 'POST') {
          const text = provider.model === 'kokoro' && ['0','2'].includes(input?.voice)
            ? 'Rain tapped against the window. She paused and listened for footsteps.'
            : '清晨，窗外下起了细雨。她把书翻到下一页，听见走廊里传来一阵脚步声。';
          return provider.request({ text, voice:input?.voice, rate:1 });
        }
        throw failure('无效的离线语音操作。',405);
      }
      if (index === 'voices') {
        if (service === 'hojo' && method === 'POST') return response(await editClonedVoice(settings,input));
        return response(await providerVoices(provider,settings));
      }
      if (index === 'preview' && method === 'POST') {
        return new Response(await previewLocalVoice(provider, input?.voice, queue));
      }
      if (index === 'check' && service === 'mimo') return response(await checkMimoConnection(settings));
      if (method === 'PUT') {
        const saved = await updateSettings(service,input);
        return response({ fields:describe(service,saved),providers:providerList(saved) });
      }
      return response({ fields:describe(service,settings) });
    }
    if (route !== 'books') throw failure('找不到本地数据。',404);
    if (!id) {
      if (method === 'POST') return await importBook(input);
      const books = await store('books','getAll');
      const combined = new Map(samples.map(item=>[item.id,getSample(item.id)]));
      for (const book of books) combined.set(book.id,book);
      const all = await Promise.all([...combined.values()].filter(book=>!book.hidden).map(metadata));
      return response(all.sort((a,b)=>b.addedAt.localeCompare(a.addedAt)));
    }
    const book = await store('books','get',id) || getSample(id);
    if (!book || book.hidden) throw failure('找不到这本书。',404);
    if (!action) {
      if (method === 'PATCH' || method === 'DELETE') {
        if (id === practiceBook.id) throw failure('练习书仅用于教程。',403);
        if (method === 'PATCH') {
          const changes = bookChanges(input);
          const updated = await mutateBook(book,(tx,stored) => {
            const result = { ...stored,...changes };
            tx.objectStore('books').put(result,id);
            return result;
          });
          return response(await metadata(updated));
        }
        await mutateBook(book,tx => {
          if (getSample(id)) tx.objectStore('books').put({ id,hidden:true },id);
          else tx.objectStore('books').delete(id);
          tx.objectStore('progress').delete(id);
          tx.objectStore('audio').delete(audioRange(id));
        });
        for (const [key,url] of dict) {
          if (!key.startsWith(id + '/')) continue;
          URL.revokeObjectURL(url);
          dict.delete(key);
        }
        return new Response(null,{ status:204 });
      }
      return response(await metadata(book));
    }
    if (action === 'source' && book.fixed === 'pdf' && book.original) return new Response(readBlob(book.original));
    if (action === 'chapters') {
      const chapter = book.chapters[Number(index)];
      if (!chapter) throw failure('找不到章节。',404);
      return response({ ...chapter,blocks:chapter.blocks.map(block=>block.image ?
        { ...block,image:picture(book,block.image) } : block),segments:narrationSegments(chapter) });
    }
    if (action === 'progress') {
      if (id === practiceBook.id) return response(input);
      const chapter = book.chapters[input.chapter];
      const length = chapter?.blocks[input.block]?.text?.length || 0;
      if (!chapter || !Number.isInteger(input.block) || input.block < 0 || input.block >= Math.max(1,chapter.blocks.length) ||
          !Number.isInteger(input.offset) || input.offset < 0 || input.offset > length) throw failure('阅读位置无效。');
      const progress = { ...input,updatedAt:new Date().toISOString() };
      await mutateBook(book,tx=>tx.objectStore('progress').put(progress,id));
      return response(progress);
    }
    if (action === 'tts') {
      const settings = await store('settings','get','tts') || {};
      return await audio(book,book.chapters[input.chapter],input,providersFor(settings).find(item=>item.id === input.provider));
    }
    throw failure('找不到本地数据。',404);
  } catch (error) {
    return response({ error:error.message || '本地操作失败。' },error.status || 422);
  }
}
