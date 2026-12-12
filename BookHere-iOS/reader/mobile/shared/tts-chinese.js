import { ttsFetch } from './tts-network.js';

const styles = {
  cheerful: '轻快愉悦', sad: '低沉悲伤', gentle: '轻柔温和', serious: '严肃郑重',
  excited: '兴奋有活力', calm: '平静舒缓', 'narration-professional': '专业旁白'
};
const narrator = emotion => `用${styles[emotion] || '自然清晰'}的语气朗读，保持原文。`;
const invalidAudio = () => Object.assign(Error('语音服务未返回有效音频。'), { status: 502 });
const base64Bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const mp3Response = parts => {
  const audio = new Blob(parts, { type:'audio/mpeg' });
  if (!audio.size) throw invalidAudio();
  return new Response(audio);
};

async function* lines(body) {
  let pending = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const rows = (pending + chunk).split('\n');
    pending = rows.pop();
    yield* rows;
  }
  if (pending) yield pending;
}

function post(url, headers, body) {
  return ttsFetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
}

async function readJSON(response) {
  return response.json().catch(() => { throw invalidAudio(); });
}

const mimoModel = 'mimo-v2.5-tts';

function mimoEndpoint(env) {
  const tokenPlan = /^(?:tp|ttp)-/.test(env.MIMO_API_KEY || '');
  const address = env.MIMO_TTS_URL || (tokenPlan
    ? 'https://token-plan-cn.xiaomimimo.com/v1/chat/completions'
    : 'https://api.xiaomimimo.com/v1/chat/completions');
  const url = URL.parse(address);
  if (url && /\/v1\/?$/.test(url.pathname)) url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions';
  return { url, tokenPlan };
}

export async function checkMimoConnection(env) {
  if (!env.MIMO_API_KEY) throw Object.assign(Error('请先保存小米 MiMo API 密钥。'), { status: 400 });
  const { url, tokenPlan } = mimoEndpoint(env);
  const official = ['api.xiaomimimo.com', 'token-plan-cn.xiaomimimo.com'].includes(url?.hostname);
  if (!official || url.protocol !== 'https:' || url.port) {
    throw Object.assign(Error('连接测试适用于小米 MiMo 官方 HTTPS 地址。'), { status: 400 });
  }
  const response = await ttsFetch(new URL('/v1/models', url), {
    headers: { 'api-key':env.MIMO_API_KEY }, signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const message = response.status === 401 ? 'MiMo 未接受该密钥，请核对密钥和计费入口。' : `MiMo 连接测试返回 HTTP ${response.status}。`;
    throw Object.assign(Error(message), { status:response.status === 429 ? 429 : 502, expected:true });
  }
  const payload = await readJSON(response);
  return { endpoint:url.hostname, tokenPlan, modelListed:Array.isArray(payload.data) && payload.data.some(item => item.id === mimoModel) };
}

function mimo(env) {
  const { url } = mimoEndpoint(env);
  return {
    id: 'mimo', name: '小米 MiMo', voice: env.MIMO_TTS_VOICE || 'mimo_default',
    configured: Boolean(env.MIMO_API_KEY), emotion: true, pitch: true,
    fingerprint: [url?.href, mimoModel],
    async request({ text, voice, rate, pitch, emotion }) {
      if (!url) throw Object.assign(Error('小米 MiMo 的 API 地址格式无效。'), { status:400 });
      const speed = rate < 1 ? '放慢' : rate > 1 ? '加快' : '保持自然';
      const tone = pitch < 0 ? '略低' : pitch > 0 ? '略高' : '自然';
      const response = await post(url, { 'api-key': env.MIMO_API_KEY }, {
        model:mimoModel, stream: false, audio: { voice, format: 'mp3' },
        messages: [
          { role: 'user', content: `${narrator(emotion)}语速${speed}（自然速度的 ${rate} 倍），音调${tone}。` },
          { role: 'assistant', content: text }
        ]
      });
      if (!response.ok) return response;
      const payload = await readJSON(response);
      const data = payload.choices?.[0]?.message?.audio?.data;
      return mp3Response(typeof data === 'string' ? [base64Bytes(data)] : []);
    }
  };
}

function volcengine(env) {
  const url = env.VOLCENGINE_TTS_URL || 'https://openspeech.bytedance.com/api/v3/tts/unidirectional';
  const resource = env.VOLCENGINE_TTS_RESOURCE || 'seed-tts-2.0';
  return {
    id: 'volcengine', name: '火山引擎 · 豆包语音', voice: env.VOLCENGINE_TTS_VOICE || 'zh_female_vv_uranus_bigtts',
    configured: Boolean(env.VOLCENGINE_API_KEY), emotion: resource === 'seed-tts-2.0', pitch: true,
    fingerprint: [url, resource],
    async request({ text, voice, rate, pitch, emotion }) {
      const additions = { post_process: { pitch } };
      if (resource === 'seed-tts-2.0' && emotion !== 'neutral') additions.context_texts = [narrator(emotion)];
      const response = await post(url, {
        'X-Api-Key': env.VOLCENGINE_API_KEY, 'X-Api-Resource-Id': resource, 'X-Api-Request-Id': crypto.randomUUID()
      }, {
        req_params: {
          text, speaker: voice,
          audio_params: { format: 'mp3', sample_rate: 24000, speech_rate: Math.round((rate - 1) * 100) },
          additions: JSON.stringify(additions)
        }
      });
      if (!response.ok) return response;
      if (!response.body) throw invalidAudio();
      const parts = [];
      for await (const line of lines(response.body)) {
          const value = line.trim().replace(/^data:\s*/, '');
          if (!value || value === '[DONE]' || /^(event:|:)/.test(value)) continue;
          let frame;
          try { frame = JSON.parse(value); } catch { throw invalidAudio(); }
          if (frame.code !== 0 && frame.code !== 20000000) {
            const detail = Number.isInteger(frame.code) ? `（${frame.code}）` : '';
            throw Object.assign(Error(`火山语音合成失败${detail}。`), { status: 502 });
          }
          if (typeof frame.data === 'string' && frame.data) parts.push(base64Bytes(frame.data));
      }
      return mp3Response(parts);
    }
  };
}

function dashscope(env) {
  const workspace = env.DASHSCOPE_WORKSPACE_ID;
  const url = env.DASHSCOPE_TTS_URL || (workspace &&
    `https://${workspace}.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer`);
  const model = env.DASHSCOPE_TTS_MODEL || 'qwen-audio-3.1-tts-flash';
  return {
    id: 'dashscope', name: '阿里百炼 · Qwen-Audio', voice: env.DASHSCOPE_TTS_VOICE || 'longanhuan_v3.1',
    configured: Boolean(env.DASHSCOPE_API_KEY && url), emotion: true, pitch: true,
    fingerprint: [url, model],
    async request({ text, voice, rate, pitch, emotion }) {
      const response = await post(url, { Authorization: 'Bearer ' + env.DASHSCOPE_API_KEY }, {
        model,
        input: {
          text, voice, format: 'mp3', sample_rate: 24000, rate, pitch: 2 ** (pitch / 12),
          ...(emotion === 'neutral' ? {} : { instruction: narrator(emotion) })
        }
      });
      if (!response.ok) return response;
      const payload = await readJSON(response);
      const audio = payload.output?.audio;
      if (!audio?.url) throw invalidAudio();
      let download;
      try { download = new URL(audio.url); } catch { throw invalidAudio(); }
      if (!['https:', 'http:'].includes(download.protocol) || download.username || download.password) throw invalidAudio();
      // Some DashScope OSS URLs use HTTP in the result. Fetch the same signed object over HTTPS.
      download.protocol = 'https:';
      return ttsFetch(download, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    }
  };
}

export function chineseProviders(env = process.env) {
  return [mimo(env), volcengine(env), dashscope(env)];
}

