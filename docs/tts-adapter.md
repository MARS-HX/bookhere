# 语音适配器

通过 `.env` 中的 `TTS_ADAPTER=./my-adapter.js` 加载项目目录下的 ES 模块。密钥通过环境变量读取，模块在服务端运行。

```js
export default {
  id: 'my-provider',
  name: '我的语音服务',
  configured: Boolean(process.env.MY_TTS_KEY),
  voice: 'default',
  pitch: true,
  emotion: true,
  fingerprint: ['my-model-v1', process.env.MY_TTS_URL],
  async request({ text, voice, rate, pitch, emotion }) {
    // 将参数映射为厂商接口需要的 JSON 或 SSML。
    // 调用厂商接口后返回一个 Web Response，其中 body 是音频字节。
    // 若厂商返回 JSON/Base64，先取出并解码音频，再构造 Response。
  }
};
```

- `id` 必须唯一，不能使用 `system`、`openai`、`azure`。
- `text` 是该段正文，最多 340 个 Unicode 字符。建议保持原标点。 `rate` 是 0.5–2 的速度倍率，`pitch` 为 -6 至 6 的半音差，`emotion` 是界面预设的情感标识。
- 不支持某项参数时将对应能力标为 `false`。适配器可把界面预设情感映射到厂商支持的样式，也可以对某个音色回退到自然。
- 适配器宜直接返回 MP3。FFmpeg 可用时，此书会把 FFmpeg 能识别的格式转为 MP3。如需借助 FFmpeg 实现本地移调，可设置 `transpose: true`，并在远程合成时保持原始音高。
- `fingerprint` 应在端点、模型、配置或前处理影响实际声音时改变，防止误用旧缓存。不要放入密钥。
- 建议为网络请求加超时。远端 HTTP 错误返回状态码，此书仅向客户端呈现状态码，不回传厂商的原始错误正文。
