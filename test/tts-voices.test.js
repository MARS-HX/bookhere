import assert from 'node:assert/strict';
import test from 'node:test';
import { providerVoices } from '../lib/tts-voices.js';

test('preset and account voice lists populate without synthesizing audio', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url:new URL(url), headers:init.headers });
    if (calls.length === 1) return Response.json({
      voices:[{ voice_id:'one', name:'第一位' }], has_more:true, next_page_token:'next'
    });
    if (calls.length === 2) return Response.json({
      voices:[{ voice_id:'one', name:'重复' },{ voice_id:'two', name:'第二位' }]
    });
    return Response.json([{ ShortName:'zh-CN-MockNeural', LocalName:'中文音色', Locale:'zh-CN' }]);
  });
  const mimo = await providerVoices({ id:'mimo', configured:true, voice:'mimo_default' }, {});
  assert.equal(mimo.source, 'preset');
  assert.ok(mimo.voices.some(voice => voice.id === '茉莉'));
  assert.equal(calls.length, 0);
  const eleven = { id:'elevenlabs', configured:true };
  const env = { ELEVENLABS_API_KEY:'fake-secret' };
  const [first, second] = await Promise.all([providerVoices(eleven, env), providerVoices(eleven, env)]);
  assert.deepEqual(first, second);
  assert.equal(first.source, 'account');
  assert.deepEqual(first.voices.map(voice => voice.id), ['one','two']);
  assert.equal(calls[1].url.searchParams.get('next_page_token'), 'next');
  assert.deepEqual(calls[0].headers, { 'xi-api-key':'fake-secret' });
  const azure = await providerVoices({ id:'azure', configured:true }, {
    AZURE_SPEECH_KEY:'fake-key', AZURE_SPEECH_REGION:'eastasia'
  });
  assert.equal(azure.voices[0].label, '中文音色 · zh-CN');
  assert.equal(calls[2].url.hostname, 'eastasia.tts.speech.microsoft.com');
  assert.equal(calls.length, 3);
});
