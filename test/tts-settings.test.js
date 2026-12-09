import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadTtsConfig } from '../lib/tts-config.js';
import { createTtsLimiter } from '../lib/tts-limiter.js';

test('settings persist without exposing credentials in the form', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'bookhere-tts-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = await loadTtsConfig(root);
  await config.update('mimo', { MIMO_API_KEY:'example-secret', MIMO_TTS_VOICE:'茉莉', PORT:'9999' });
  const restored = await loadTtsConfig(root);
  assert.equal(restored.env().MIMO_API_KEY, 'example-secret');
  assert.equal(restored.env().PORT, process.env.PORT);
  assert.equal(restored.describe('mimo')[0].stored, true);
  assert.doesNotMatch(JSON.stringify(restored.describe('mimo')), /example-secret/);
  await restored.update('mimo', { MIMO_API_KEY:'', MIMO_TTS_VOICE:'冰糖' });
  assert.equal(restored.env().MIMO_API_KEY, 'example-secret');
  await restored.update('mimo', { MIMO_API_KEY:null });
  assert.equal(restored.describe('mimo')[0].stored, false);
});

test('TTS requests serialize, honor Retry-After and retain provider cooldown', async () => {
  let time = 0;
  const timestamps = [];
  const limiter = createTtsLimiter({ now:() => time, sleep:async ms => { time += ms; } });
  await Promise.all([
    limiter('mimo', () => {
      timestamps.push(time);
      return timestamps.length === 1
        ? new Response(null, { status:429, headers:{'Retry-After':'9'} }) : new Response('audio');
    }),
    limiter('mimo', () => { timestamps.push(time); return new Response('audio'); })
  ]);
  assert.deepEqual(timestamps, [0,9000,12000]);
  await assert.rejects(limiter('mimo', () => new Response(null, {
    status:429, headers:{'Retry-After':'60'}
  })), { status:429 });
  await assert.rejects(limiter('mimo', () => assert.fail('cooldown must prevent a new request')), { status:429 });
  await limiter('azure', () => new Response('audio'));
});

test('a TLS reset before sending retries once through the same provider queue', async t => {
  const { ttsFetch } = await import('../lib/tts-network.js');
  let attempts = 0;
  let time = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    if (attempts === 1) throw new TypeError('fetch failed', { cause:Object.assign(
      Error('Client network socket disconnected before secure TLS connection was established'), {code:'ECONNRESET'}
    ) });
    return new Response('audio');
  });
  const limiter = createTtsLimiter({ now:() => time, sleep:async ms => { time += ms; } });
  const result = await limiter('mimo', () => ttsFetch('https://api.xiaomimimo.com/v1/chat/completions'));
  assert.equal(await result.text(), 'audio');
  assert.equal(attempts, 2);
  assert.equal(time, 3000);
});

test('a connection reset with unknown delivery is surfaced without replay', async t => {
  const { ttsFetch } = await import('../lib/tts-network.js');
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    throw new TypeError('fetch failed', { cause:Object.assign(Error('connection reset'), {code:'ECONNRESET'}) });
  });
  const limiter = createTtsLimiter();
  await assert.rejects(limiter('mimo', () => ttsFetch('https://api.xiaomimimo.com/v1/chat/completions?secret=hidden')), {
    status:502, message:/^连接 api\.xiaomimimo\.com 时网络连接中断（ECONNRESET）/
  });
  assert.equal(attempts, 1);
});
