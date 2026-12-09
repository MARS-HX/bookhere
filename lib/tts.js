import { builtInProviders, previewLocalVoice } from './tts-providers.js';
import { narrationEmotion } from './tts-fields.js';
import { canConfigure } from './tts-config.js';
import { createTtsLimiter } from './tts-limiter.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const ffmpegAvailable = await run(ffmpeg, ['-version'], { windowsHide: true }).then(() => true, () => false);
let customAdapter;
if (process.env.TTS_ADAPTER) {
  const { default: adapter } = await import(pathToFileURL(path.resolve(process.env.TTS_ADAPTER)));
  if (!adapter?.id || !adapter.request || canConfigure(adapter.id) || adapter.id === 'system') {
    throw Error('TTS_ADAPTER 导出无效或 ID 重复。');
  }
  customAdapter = adapter;
}

function providersFor(env) {
  const providers = builtInProviders(env, ffmpegAvailable);
  if (customAdapter) providers.push(customAdapter);
  return providers;
}

const scheduleSynthesis = createTtsLimiter();
const jobs = new Map();
export function sampleLocalVoice(env, id, voice) {
  return previewLocalVoice(providersFor(env).find(provider => provider.id === id), voice, scheduleSynthesis);
}
export function availableProviders(env = process.env) {
  return [{ id: 'system', name: '系统语音', configured: true, pitch: true, emotion: false },
    ...providersFor(env).map(({ id, name, voice, configured, pitch, emotion, minRate, maxRate }) => ({ id, name, voice, configured, pitch, emotion, minRate, maxRate, editable:canConfigure(id) }))];
}

export async function synthesize(directory, text, options, env = process.env) {
  const provider = providersFor(env).find(item => item.id === options.provider && item.configured);
  if (!provider) throw Object.assign(Error('请先在服务端配置语音服务。'), { status: 400 });
  const settings = {
    text, voice: String(options.voice || provider.voice).slice(0, 100),
    rate: Math.min(provider.maxRate ?? 2, Math.max(provider.minRate ?? 0.5, Number(options.rate) || 1)),
    pitch: provider.pitch ? Math.min(6, Math.max(-6, Math.round(Number(options.pitch) || 0))) : 0,
    emotion: narrationEmotion(provider, options.emotion)
  };
  const hash = createHash('sha256').update(JSON.stringify([2, provider.id, provider.fingerprint, ffmpegAvailable, settings])).digest('hex');
  const filename = path.join(directory, hash + '.mp3');
  if (await stat(filename).then(() => true, () => false)) return filename;
  if (jobs.has(filename)) return jobs.get(filename);
  const job = (async () => {
    await mkdir(directory, { recursive: true });
    const audio = await scheduleSynthesis(provider.id, () => provider.request(settings), async response => {
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const hint = response.status === 401 ? '请在朗读设置中核对 API 密钥和服务地址。' :
          response.status === 403 ? '请核对账户是否有权使用所选模型或音色。' : '';
        throw Object.assign(Error(`${provider.name} 返回 HTTP ${response.status}。${hint}`), { status:502, expected:true });
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || /application\/json|text\//i.test(response.headers.get('content-type') || '')) {
        throw Object.assign(Error('语音服务未返回音频。'), { status: 502 });
      }
      return bytes;
    });
    const temp = path.join(directory, randomUUID());
    try {
      await writeFile(temp, audio);
      if (ffmpegAvailable) {
        const ratio = 2 ** (settings.pitch / 12);
        const filters = provider.transpose && settings.pitch
          ? ['-af', `aresample=24000,asetrate=${Math.round(24000 * ratio)},aresample=24000,atempo=${1 / ratio}`] : [];
        await run(ffmpeg, ['-nostdin','-loglevel','error','-i',temp,...filters,'-vn','-ac','1','-ar','24000','-c:a','libmp3lame','-b:a','40k','-f','mp3',temp + '.mp3'], { timeout: 30000, windowsHide: true });
        await rename(temp + '.mp3', filename);
      } else await rename(temp, filename);
      return filename;
    } finally {
      await Promise.all([rm(temp, { force: true }), rm(temp + '.mp3', { force: true })]);
    }
  })();
  jobs.set(filename, job);
  try { return await job; } finally { jobs.delete(filename); }
}







