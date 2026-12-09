import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';

import { fields, canConfigure, getFields, isVoice, isLocalTtsUrl, localTtsAddress } from './tts-fields.js';
export { canConfigure };

export async function loadTtsConfig(directory) {
  const filename = path.join(directory, 'tts-settings.json');
  const saved = await readFile(filename, 'utf8').then(JSON.parse, error => {
    if (error.code === 'ENOENT') return {};
    throw error;
  });
  let settings = {};
  for (const [key] of Object.values(fields).flat()) {
    if (typeof saved?.[key] === 'string') settings[key] = saved[key];
  }
  let pending = Promise.resolve();
  const env = () => ({ ...process.env, ...settings });
  const describe = id => {
    const current = env();
    return getFields(id)?.filter(([key]) => !isVoice(key)).map(([key,label,secret = false]) => ({
      key, label, secret, ...(secret ? { stored: Boolean(current[key]) } : { value: current[key] || '' })
    }));
  };
  function update(id, values) {
    const spec = getFields(id);
    if (!spec) throw Object.assign(Error('找不到可配置的语音服务。'), { status: 404 });
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      throw Object.assign(Error('语音服务配置无效。'), { status: 400 });
    }
    const patch = {};
    for (const [key,label,secret] of spec) {
      if (isVoice(key) || !Object.hasOwn(values,key)) continue;
      const value = values[key];
      if (secret && value === null) { patch[key] = ''; continue; }
      if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f]/.test(value)) {
        throw Object.assign(Error(`${label}的格式无效。`), { status: 400 });
      }
      const clean = value.trim();
      if (isLocalTtsUrl(key) && clean && !localTtsAddress(clean)) {
        throw Object.assign(Error('请输入本机或局域网服务地址，例如 http://127.0.0.1:8765。'), { status:400 });
      }
      if (secret && !clean) continue;
      if (key.endsWith('_URL') && clean) {
        const url = URL.parse(clean);
        if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
          throw Object.assign(Error('请输入有效的 HTTP 或 HTTPS API 地址。'), { status: 400 });
        }
      }
      if (clean && ['DASHSCOPE_WORKSPACE_ID','AZURE_SPEECH_REGION'].includes(key) && !/^[a-z0-9-]+$/i.test(clean)) {
        throw Object.assign(Error(`${label}只允许字母、数字和连字符。`), { status: 400 });
      }
      patch[key] = clean;
    }
    const job = pending.then(async () => {
      const merged = { ...settings, ...patch };
      const temporary = filename + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(temporary, JSON.stringify(merged), { mode:0o600 });
        await rename(temporary, filename);
        settings = merged;
      } finally {
        await rm(temporary, { force:true });
      }
    });
    pending = job.catch(() => {});
    return job;
  }
  return { env, describe, update };
}


