export const fields = {
  hojo: [['HOJO_TTS_URL','本地服务地址'],['HOJO_API_KEY','访问令牌（按服务配置）',true]],
  kokoro: [['KOKORO_TTS_URL','本地服务地址'],['KOKORO_API_KEY','访问令牌（按服务配置）',true]],
  openai: [['OPENAI_API_KEY','API 密钥',true],['OPENAI_TTS_URL','兼容 API 地址'],['OPENAI_TTS_MODEL','模型'],['OPENAI_TTS_VOICE','默认音色']],
  azure: [['AZURE_SPEECH_KEY','语音服务密钥',true],['AZURE_SPEECH_REGION','资源区域'],['AZURE_TTS_VOICE','默认音色'],['AZURE_SPEECH_LOCALE','语言代码']],
  elevenlabs: [['ELEVENLABS_API_KEY','API 密钥',true],['ELEVENLABS_VOICE_ID','默认音色 ID']],
  mimo: [['MIMO_API_KEY','API 密钥',true],['MIMO_TTS_URL','API 地址'],['MIMO_TTS_VOICE','默认音色']],
  volcengine: [['VOLCENGINE_API_KEY','API 密钥',true],['VOLCENGINE_TTS_RESOURCE','资源 ID'],['VOLCENGINE_TTS_VOICE','默认音色'],['VOLCENGINE_TTS_URL','API 地址']],
  dashscope: [['DASHSCOPE_API_KEY','API 密钥',true],['DASHSCOPE_WORKSPACE_ID','工作空间 ID'],['DASHSCOPE_TTS_URL','API 地址'],['DASHSCOPE_TTS_MODEL','模型'],['DASHSCOPE_TTS_VOICE','默认音色']]
};
export const getFields = id => Object.hasOwn(fields, id) ? fields[id] : null;
export const canConfigure = id => Boolean(getFields(id));
export const isVoice = key => /(?:_VOICE|_VOICE_ID)$/.test(key);

export const isLocalTtsUrl = key => key === 'HOJO_TTS_URL' || key === 'KOKORO_TTS_URL';
const emotions = new Set(['neutral','cheerful','sad','gentle','serious','excited','calm','narration-professional']);
export function narrationEmotion(provider, emotion) {
  return provider.emotion && emotions.has(emotion) ? emotion : 'neutral';
}

export function localTtsAddress(value) {
  const url = URL.parse(value || '');
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) return null;
  const [first, second] = url.hostname.split('.').map(Number);
  const local = url.hostname === 'localhost' || (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname) &&
    (first === 127 || first === 10 || (first === 172 && second >= 16 && second <= 31) ||
     (first === 192 && second === 168)));
  return local ? url.origin : null;
}

export function localTtsHeaders(env, id) {
  const key = env[id.toUpperCase() + '_API_KEY'];
  return key ? { Authorization:'Bearer ' + key } : {};
}


