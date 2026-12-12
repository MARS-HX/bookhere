import { ttsFetch } from './tts-network.js';
import { localTtsAddress, localTtsHeaders } from './tts-fields.js';

const mimo = ['mimo_default', '冰糖', '茉莉', '苏打', '白桦', 'Mia', 'Chloe', 'Milo', 'Dean']
  .map(id => [id, id === 'mimo_default' ? 'MiMo 默认音色' : id]);
const doubao = [
  ['zh_female_vv_uranus_bigtts', 'Vivi 2.0'],
  ['zh_female_xiaohe_uranus_bigtts', '小何 2.0'],
  ['zh_male_xuanyijieshuo_uranus_bigtts', '悬疑解说 2.0'],
  ['id_female_cesna_uranus_bigtts', 'Cesna · 印尼语'],
  ['vi_female_f01507b_uranus_bigtts', 'Hannah · 越南语'],
  ['es_male_mariano_uranus_bigtts', 'Mariano · 西班牙语']
];
const qwen = [
  ['longanhuan_v3.1', '龙安欢'],
  ['longanfengyue_v3.1', '龙安风月'],
  ['longanlingxin_v3.1', '龙安灵心'],
  ['xunanchuan_v3.1', '许南川']
];
const openai = ['alloy','ash','coral','echo','fable','nova','onyx','sage','shimmer'];
const additionalOpenai = ['ballad','verse','marin','cedar'];
const cache = new Map();
const lifetime = 15 * 60 * 1000;

function unique(pairs) {
  const voices = new Map();
  for (const [id, label, group] of pairs) {
    if (typeof id === 'string' && id && id.length <= 100 && !voices.has(id)) {
      voices.set(id, { id, label:typeof label === 'string' && label ? label : id,
        ...(typeof group === 'string' && group ? { group } : {}) });
    }
  }
  return [...voices.values()];
}

async function requestJSON(url, headers) {
  const response = await ttsFetch(url, { headers, redirect:'error', signal:AbortSignal.timeout(10000) });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(Error(`读取音色失败（HTTP ${response.status}），请检查 API 配置和权限。`), {
      status:response.status === 429 ? 429 : 502
    });
  }
  return response.json().catch(() => {
    throw Object.assign(Error('语音服务返回了无法识别的音色列表。'), { status:502 });
  });
}

async function azureVoices(env) {
  const region = env.AZURE_SPEECH_REGION;
  const source = await requestJSON(`https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
    'Ocp-Apim-Subscription-Key':env.AZURE_SPEECH_KEY
  });
  if (!Array.isArray(source)) throw Object.assign(Error('Azure 返回的音色列表无效。'), { status:502 });
  return source.map(voice => [
    voice.ShortName,
    [voice.LocalName || voice.DisplayName || voice.ShortName, voice.Locale].filter(Boolean).join(' · ')
  ]);
}

async function elevenVoices(env) {
  const pairs = [];
  const seen = new Set();
  let token;
  for (let page = 0; page < 20; page++) {
    const url = new URL('https://api.elevenlabs.io/v2/voices');
    url.searchParams.set('page_size', '100');
    if (token) url.searchParams.set('next_page_token', token);
    const result = await requestJSON(url, { 'xi-api-key':env.ELEVENLABS_API_KEY });
    if (!Array.isArray(result.voices)) throw Object.assign(Error('ElevenLabs 返回的音色列表无效。'), { status:502 });
    pairs.push(...result.voices.map(voice => [voice.voice_id, voice.name]));
    token = result.has_more && result.next_page_token;
    if (!token || seen.has(token)) break;
    seen.add(token);
  }
  return pairs;
}

function presets(provider, env) {
  const fallback = [[provider.voice, '服务默认音色']];
  let pairs = [];
  if (provider.id === 'mimo') pairs = mimo;
  if (provider.id === 'volcengine' && (env.VOLCENGINE_TTS_RESOURCE || 'seed-tts-2.0') === 'seed-tts-2.0') pairs = doubao;
  if (provider.id === 'dashscope' && /^qwen-audio-3\.1-tts-(?:flash|plus)$/.test(env.DASHSCOPE_TTS_MODEL || 'qwen-audio-3.1-tts-flash')) pairs = qwen;
  if (provider.id === 'openai') {
    const official = !env.OPENAI_TTS_URL || URL.parse(env.OPENAI_TTS_URL)?.hostname === 'api.openai.com';
    if (official) {
      const names = /^tts-1(?:-hd)?$/.test(env.OPENAI_TTS_MODEL || '') ? openai : [...openai, ...additionalOpenai];
      pairs = names.map(id => [id, id]);
    }
  }
  return { voices:unique([...pairs, ...fallback]), source:pairs.length ? 'preset' : 'default' };
}

export async function providerVoices(provider, env) {
  if (!provider.configured) return Promise.resolve({ voices:[], source:'unconfigured' });
  if (['hojo','kokoro'].includes(provider.id)) {
    const address = localTtsAddress(env[provider.id.toUpperCase() + '_TTS_URL']);
    const result = await requestJSON(address + '/v1/audio/voices', localTtsHeaders(env, provider.id));
    if (!Array.isArray(result.voices)) throw Object.assign(Error('本地服务返回的音色列表无效。'), { status:502 });
    return { voices:unique(result.voices.map(voice => [voice.id, voice.label, voice.group])), source:'local' };
  }
  let load;
  let identity;
  if (provider.id === 'azure') {
    load = azureVoices;
    identity = [env.AZURE_SPEECH_REGION, env.AZURE_SPEECH_KEY];
  } else if (provider.id === 'elevenlabs') {
    load = elevenVoices;
    identity = [env.ELEVENLABS_API_KEY];
  } else return Promise.resolve(presets(provider, env));

  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(identity)))).join(',');
  const entry = cache.get(provider.id);
  if (entry?.key === key && entry.expires > Date.now()) return entry.result;
  const result = load(env).then(pairs => ({ voices:unique(pairs), source:'account' }));
  const next = { key, expires:Date.now() + lifetime, result };
  cache.set(provider.id, next);
  result.catch(error => {
    next.expires = Date.now() + (error.status === 429 ? 60000 : 5000);
  });
  return result;
}



