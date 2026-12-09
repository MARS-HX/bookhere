import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMimoConnection, chineseProviders } from '../lib/tts-chinese.js';

test('Chinese TTS adapters map controls and normalize provider audio', async t => {
  const env = {
    MIMO_API_KEY: 'mimo-test', VOLCENGINE_API_KEY: 'volc-test',
    DASHSCOPE_API_KEY: 'dash-test', DASHSCOPE_WORKSPACE_ID: 'workspace-test'
  };
  const [mimo, volc, dashscope] = chineseProviders(env);
  const options = { text: '测试正文。', rate: 1.25, pitch: 3, emotion: 'gentle' };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    calls.push({ url, ...init, body: init.body && JSON.parse(init.body) });
    if (url.hostname === 'api.xiaomimimo.com') {
      return Response.json({ choices: [{ message: { audio: { data: 'AQID' } } }] });
    }
    if (url.hostname === 'openspeech.bytedance.com') {
      const frames = ['{"code":0,"data":"AQI="}\r\n{"co', 'de":0,"data":"Aw=="}\n{"code":20000000}'];
      return new Response(new ReadableStream({
        start(controller) {
          for (const frame of frames) controller.enqueue(Buffer.from(frame));
          controller.close();
        }
      }));
    }
    if (url.hostname.endsWith('.maas.aliyuncs.com')) {
      return Response.json({ output: { audio: { url: 'http://output.example/audio.mp3?Signature=mock' } } });
    }
    return new Response(Uint8Array.from([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } });
  });
  for (const provider of [mimo, volc, dashscope]) {
    assert.equal(provider.configured, true);
    const response = await provider.request({ ...options, voice: provider.voice });
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), Uint8Array.from([1, 2, 3]));
  }
  assert.equal(calls[0].headers['api-key'], 'mimo-test');
  assert.deepEqual(calls[0].body.messages[1], { role: 'assistant', content: options.text });
  assert.match(calls[0].body.messages[0].content, /轻柔温和.*1\.25/);
  assert.equal(calls[1].headers['X-Api-Resource-Id'], 'seed-tts-2.0');
  const volcParams = calls[1].body.req_params;
  assert.equal(volcParams.audio_params.speech_rate, 25);
  assert.deepEqual(JSON.parse(volcParams.additions).post_process, { pitch: 3 });
  assert.match(JSON.parse(volcParams.additions).context_texts[0], /轻柔温和/);
  assert.equal(calls[2].headers.Authorization, 'Bearer dash-test');
  assert.equal(calls[2].body.input.rate, 1.25);
  assert.equal(calls[2].body.input.pitch, 2 ** (3 / 12));
  assert.match(calls[2].body.input.instruction, /轻柔温和/);
  assert.equal(calls[3].url.href, 'https://output.example/audio.mp3?Signature=mock');
  assert.equal(calls[3].headers, undefined);
});

test('Volcengine rejects a partial stream followed by a provider error', async t => {
  const [, provider] = chineseProviders({ VOLCENGINE_API_KEY: 'volc-test' });
  t.mock.method(globalThis, 'fetch', async () => new Response('{"code":0,"data":"AQI="}\n{"code":55000000}'));
  await assert.rejects(provider.request({
    text: '测试', voice: provider.voice, rate: 1, pitch: 0, emotion: 'neutral'
  }), { status: 502, message: /55000000/ });
});


test('MiMo selects the billing endpoint and checks credentials without synthesis', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    calls.push({ address, method:options.method || 'GET' });
    return Response.json({ data:[{ id:'mimo-v2.5-tts' }] });
  });
  const result = await checkMimoConnection({ MIMO_API_KEY:'tp-mock' });
  assert.equal(result.endpoint, 'token-plan-cn.xiaomimimo.com');
  assert.equal(result.modelListed, true);
  assert.deepEqual(calls, [{ address:'https://token-plan-cn.xiaomimimo.com/v1/models', method:'GET' }]);
  const [mimo] = chineseProviders({ MIMO_API_KEY:'sk-mock', MIMO_TTS_URL:'https://api.xiaomimimo.com/v1/' });
  assert.equal(mimo.fingerprint[0], 'https://api.xiaomimimo.com/v1/chat/completions');
});
