import { ttsFetch } from './tts-network.js';
import { chineseProviders } from './tts-chinese.js';
import { localTtsAddress, localTtsHeaders } from './tts-fields.js';

const escape = value => String(value).replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'})[c]);
const sign = n => n >= 0 ? '+' + n : String(n);
const previewText = '清晨，窗外下起了细雨。她把书翻到下一页，听见走廊里传来一阵脚步声。';
const englishNarration = 'Rain tapped against the window. She turned the page, then paused as footsteps came to a stop outside her door.';
const kokoroEnglishVoices = new Set(['0','2','103','104']);
export async function previewLocalVoice(provider, voice, schedule) {
  if (!['hojo','kokoro'].includes(provider?.id) || !provider.configured) {
    throw Object.assign(Error('请先配置本地语音服务。'), { status:400 });
  }
  const validVoice = provider.id === 'hojo' ? /^[a-f0-9]{32}$/ : /^(?:0|2|10[3-9]|11[0-2])$/;
  if (typeof voice !== 'string' || !validVoice.test(voice)) {
    throw Object.assign(Error('请选择有效的音色。'), { status:400 });
  }
  return schedule(provider.id, () => provider.request({
    text:provider.id === 'kokoro' && kokoroEnglishVoices.has(voice) ? englishNarration : previewText,
    voice, rate:1, emotion:'neutral'
  }), async response => {
    const clip = await response.blob();
    if (!response.ok || !clip.size || !clip.type.startsWith('audio/')) {
      throw Object.assign(Error(`无法生成试听音频（HTTP ${response.status}）。`), { status:502 });
    }
    return clip;
  });
}

function localProvider(env, { id, name, voice, model, emotion = false }) {
  const localAddress = localTtsAddress(env[id.toUpperCase() + '_TTS_URL']);
  return {
    id, name, voice, configured:Boolean(localAddress),
    minRate:0.5, maxRate:2, emotion, pitch:false, fingerprint:[localAddress, model],
    request({ text, voice, rate, emotion }) {
      if (id === 'kokoro' && kokoroEnglishVoices.has(voice) && /\p{Script=Han}/u.test(text)) {
        throw Object.assign(Error('中文或中英文混读请选择中文音色。'), { status:400 });
      }
      return ttsFetch(localAddress + '/v1/audio/speech', {
        method:'POST', signal:AbortSignal.timeout(180000),
        headers:{ 'Content-Type':'application/json', ...localTtsHeaders(env, id) },
        body:JSON.stringify({ input:text, voice, speed:rate, emotion })
      });
    }
  };
}

export function builtInProviders(env, ffmpegAvailable = false) {
  const hojo = localProvider(env, { id:'hojo', name:'本地部署 · 音色拷贝', voice:'', model:'hojo80-v2' });
  const kokoro = localProvider(env, { id:'kokoro', name:'本地部署 · Kokoro 精选', voice:'105', model:'hexgrad/Kokoro-82M:curated' });
  const openAI = {
    id: 'openai', name: 'OpenAI / 兼容接口', voice: env.OPENAI_TTS_VOICE || 'alloy', emotion: true, pitch: true,
    configured: Boolean(env.OPENAI_API_KEY || env.OPENAI_TTS_URL),
    fingerprint: [env.OPENAI_TTS_URL, env.OPENAI_TTS_MODEL],
    async request({ text, voice, rate, pitch, emotion }) {
      const model = env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
      const body = { model, voice, input: text, speed: rate, response_format: 'mp3' };
      if (!/^tts-1(?:-hd)?$/.test(model)) body.instructions = `Use a ${emotion} narration style. Preserve the wording and punctuation.`;
      return ttsFetch(env.OPENAI_TTS_URL || 'https://api.openai.com/v1/audio/speech', {
        method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type': 'application/json', ...(env.OPENAI_API_KEY ? { Authorization: 'Bearer ' + env.OPENAI_API_KEY } : {}) },
        body: JSON.stringify(body)
      });
    },
    transpose: true
  };

  const azure = {
    id: 'azure', name: 'Azure AI Speech', voice: env.AZURE_TTS_VOICE || 'zh-CN-XiaoxiaoNeural', emotion: true, pitch: true,
    configured: Boolean(env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION),
    fingerprint: [env.AZURE_SPEECH_REGION, env.AZURE_SPEECH_LOCALE],
    async request({ text, voice, rate, pitch, emotion }) {
      const region = env.AZURE_SPEECH_REGION;
      const locale = escape(env.AZURE_SPEECH_LOCALE || voice.split('-').slice(0, 2).join('-'));
      let content = `<prosody rate="${sign(Math.round((rate - 1) * 100))}%" pitch="${sign(pitch)}st">${escape(text)}</prosody>`;
      if (emotion !== 'neutral') content = `<mstts:express-as style="${escape(emotion)}">${content}</mstts:express-as>`;
      return ttsFetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST', signal: AbortSignal.timeout(60000),
        headers: {
          'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
          'Content-Type': 'application/ssml+xml', 'User-Agent': 'BookHere/1.0',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3'
        },
        body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${locale}"><voice name="${escape(voice)}">${content}</voice></speak>`
      });
    }
  };

  const elevenLabs = {
    id: 'elevenlabs', name: 'ElevenLabs', voice: env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb',
    emotion: false, pitch: true, transpose: true, minRate: 0.7, maxRate: 1.2,
    configured: Boolean(env.ELEVENLABS_API_KEY),
    fingerprint: ['eleven_multilingual_v2'],
    request({ text, voice, rate }) {
      return ttsFetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_22050_32`, {
        method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type':'application/json', 'xi-api-key':env.ELEVENLABS_API_KEY },
        body: JSON.stringify({ text, model_id:'eleven_multilingual_v2', voice_settings:{ speed:rate } })
      });
    }
  };
  openAI.pitch = elevenLabs.pitch = ffmpegAvailable;
  openAI.emotion = !/^tts-1(?:-hd)?$/.test(env.OPENAI_TTS_MODEL || '');
  return [kokoro, hojo, openAI, azure, elevenLabs, ...chineseProviders(env)];
}

export async function editClonedVoice(env, input) {
  const address = localTtsAddress(env.HOJO_TTS_URL);
  if (!address) throw Object.assign(Error('请先配置音色拷贝服务。'), { status:400 });
  if (typeof input?.remove === 'string' && /^[a-f0-9]{32}$/.test(input.remove)) {
    input = { remove:input.remove };
  } else {
    const { name, transcript, audio } = input || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 40 ||
        typeof transcript !== 'string' || !transcript.trim() || transcript.length > 200 ||
        typeof audio !== 'string' || !audio || audio.length > 2796204) {
      throw Object.assign(Error('请填写名称、录音文字并选择 2 MB 以内的参考录音。'), { status:400 });
    }
    input = { name, transcript, audio };
  }
  const response = await ttsFetch(address + '/v1/audio/voices', {
    method:'POST', signal:AbortSignal.timeout(60000), redirect:'error',
    headers:{ 'Content-Type':'application/json', ...localTtsHeaders(env,'hojo') }, body:JSON.stringify(input)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(Error(result?.error || `音色服务返回 HTTP ${response.status}。`), { status:502 });
  }
  return result;
}


