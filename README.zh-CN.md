# 此书

[English](README.md) · 简体中文

此书在本机运行。书籍原文件、阅读进度和生成的语音保存在本地目录。

## Windows 桌面版

解压 `BookHere-1.3.1-x64.zip` 到同一个文件夹，双击其中的 `BookHere.exe`。也可直接运行 `dist/win-unpacked/BookHere.exe`。应用自带 Electron 运行时，在独立窗口运行，通过 Windows 命名管道访问本地书库，无需安装 Node.js、打开浏览器或启动 HTTP 服务。

从本项目的 `dist` 目录首次启动时，会把项目中的 `data/` 复制到 `%APPDATA%\BookHere\data`。如果项目已有 `.env`，桌面版也可以读取它。在其他目录使用桌面版时，可将原书库的 `data/` 放到桌面应用配置目录，TTS 和工具路径可写入同一目录的 `.env`。原浏览器中保存的显示与音色偏好需要在桌面版重新选择，桌面版此后会保存自己的设置。

系统语音可直接使用设备已有的音色。外部格式转换和部分语音压缩、移调仍使用可选的 Calibre 与 FFmpeg。Windows 包是便携 ZIP，运行时保留同目录下的配套文件。

在本工作区双击 `start-source.cmd` 可直接测试 Windows 源码版。安装开发依赖后也可以运行 `npm run desktop`。

## 界面与排版

书架侧栏的「界面设置」可调整浅色、深色或跟随系统，旁边显示阅读预览。阅读页工具栏的「阅读外观」可实时调整纸张配色、字体、字号、字重、行距、段距、版心宽度、对齐和首行缩进。书架主题和阅读背景独立保存。工具栏也可进入或退出全屏阅读。

## Android 独立测试版

测试 APK 位于 `dist/android/BookHere-Android-Test.apk`，最低支持 Android 8.0，并需要近期版本的 Android System WebView。安装后在手机上打开「此书」即可使用。应用资源内置于 APK，书籍、封面、进度、语音配置和缓存保存在手机应用内，无需运行电脑服务。

本地可导入 EPUB、KEPUB、PDF、TXT、Markdown、HTML、DOCX、CBZ、FB2 和 FBZ。DOCX 支持正文提取。系统朗读使用手机的文字转语音引擎。云端朗读从手机直接连接服务商，需在手机的朗读设置中单独填密钥。手机缓存使用服务商生成的音频格式，不依赖 FFmpeg。

首次打开时可通过互动教程练习分类筛选、翻页和朗读设置。完成或跳过后不会自动显示。可从「界面设置」的「帮助」重新打开教程，练习期间的设置不会覆盖原有偏好。

在「朗读设置 → 手机离线模型」可按需下载或导入 Kokoro v1.1-zh INT8（约 140 MiB）和 ZipVoice Distill INT8（约 156 MiB）。可导入随测试版提供的 `BookHere-Kokoro-INT8.tar.bz2` 和 `BookHere-ZipVoice-INT8.zip`，无需手动解压。安装模型后，单独在音源列表选择 Kokoro 或 ZipVoice。使用 ZipVoice 时，导入清晰的参考录音并填入逐字对应的文本，再选择保存的音色。推理、参考录音和生成的 AAC 缓存都留在手机上。

在单页或双页模式下，轻点正文两侧或横向滑动可翻页，轻点正文中央可隐藏或恢复阅读工具栏。可在「阅读外观」或「界面设置」开启音量键翻页。点击页码可跳到当前章的指定页，目录中的「查阅背景资料」可用章节名或选中文字发起搜索。

暂停后可从当前音频位置继续。使用云端音色时，播放当前段期间会按现有请求间隔准备下一段，已生成的音频会写入本地缓存。

开发机拥有 JDK 21、Android SDK Platform 35 和 Build Tools 35.0.0 后，可运行 `android/build-apk.ps1` 生成签名测试 APK。

Android 可在「界面设置 → 软件更新」手动检查更新。私有仓库可在浏览器登录 GitHub 后下载 APK，再回到应用选择「安装更新 APK」，由 Android 确认安装。

## 网页开发入口

需要 Node.js 24 或更高版本。在 Windows 双击 `start-windows.cmd`，或在 Windows、Linux 的终端执行：

```sh
npm ci
npm start
```

打开 [此书](http://127.0.0.1:4317)。默认仅监听本机。书架内含三本原创示例，可直接试读。点击「导入书籍」可批量导入。

| 功能 | 当前支持 |
| --- | --- |
| 直接导入 | EPUB、KEPUB、PDF、TXT、Markdown、DOCX、HTML、CBZ、FB2、FBZ |
| Calibre 转换导入 | MOBI、AZW、AZW3、PRC、RTF、ODT、LIT、PDB、LRF、CBR、CHM，实际结果取决于源文件和已装的转换插件 |
| 阅读 | 可重排文字、目录、章节跳转、字体字号、浅色/暖色/护眼绿/夜间背景、本地阅读进度 |
| 封面 | 内嵌封面、PDF 首页、CBZ 首图。缺少可用封面时，书架生成书名封面 |
| PDF | 文字版用于调字号和朗读，原版用于看原排版。扫描 PDF 只能查看原版，需要先做 OCR 才能朗读 |
| 朗读 | 系统语音、OpenAI/兼容 API、Azure AI Speech、ElevenLabs、小米 MiMo、火山引擎、阿里百炼、自定义适配器 |

单本导入上限为 100 MB。读取不带 DRM 的文件。EPUB、DOCX、Markdown 和 HTML 以抽取文字为主，支持 EPUB、DOCX 内嵌图片，源文件复杂排版、HTML 外链资源、Markdown 扩展语法不会完整复现。PDF 原版内嵌预览依赖浏览器的 PDF 能力。

点击导入书籍封面右上角的「⋯」可编辑书名、作者和分类。输入新分类后，首页的分类筛选会显示它。删除需要确认，同时清除书架副本、阅读进度和朗读缓存，导入前的原文件不受影响。

安装 Calibre 可扩展格式。Windows 默认安装位置会自动识别，其他安装位置可在 `.env` 设置 `CALIBRE_CONVERT`。Linux 可让 `ebook-convert` 位于 PATH。 [Calibre 转换命令](https://manual.calibre-ebook.com/en/generated/en/ebook-convert.html)

## 朗读和音频

在「朗读设置」打开「管理语音缓存」，可查看已缓存的段数和占用空间。阅读页可以只清理当前书的音频，也可以清理全部书籍的音频。书籍与阅读进度会保留，下次朗读时会重新生成所需音频。

「朗读设置」支持 Kokoro 精选音色和本地音色拷贝。Kokoro 提供八个中文音色和四个英文有声书音色，可用同段试听比较。音色拷贝可导入短录音与对应文字，将提取的声音加入「我的声音」。模型在电脑 CPU 上运行，Android 可连接同一局域网中的电脑。见 [本地朗读部署](docs/local-tts.md)。

「阅读外观」可选滚动、单页翻页和双页展开。使用 ← / → 或页底按钮翻页，抵达本节边界后切换到相邻章节。双页在窄窗口会自动显示单页。PDF 原版和漫画使用原页，PDF 文字版可使用文字排版和双页模式。

分页朗读会自动跟到正在播放的页。云端音频未提供逐字时间戳时，此书按片段播放进度估算片段内的翻页时机。阅读位置按正文段落和字符偏移保存，换字号或窗口大小后会重新定位。

点击阅读页底部的播放键，也可以双击某段文字选定朗读位置。支持跳到前后段，当前段落会高亮，播完会进入下一节。系统语音由浏览器与操作系统提供，音色和是否可离线取决于设备。系统模式支持语速和语调，不生成可保存的音频文件。

在「朗读设置」选择服务，点击「配置 API」，填写密钥及该服务要求的字段。保存后即时生效，音色下拉菜单会自动加载。Azure 和 ElevenLabs 查询账户音色，小米 MiMo、火山豆包 2.0、阿里百炼 Qwen-Audio 3.1 和 OpenAI 使用其模型的预设音色列表。列表会标明来源，预设列表不会验证账号权限。仅提供默认音色的兼容接口会显示其配置默认值。配置保存在桌面本地的 `data/tts-settings.json`，页面重新打开时只显示是否已有密钥。原有 [.env 配置](.env.example) 仍可作为默认值，页面保存的字段优先。

- **OpenAI 或兼容 API**。用 `OPENAI_API_KEY` 配置密钥，兼容服务填完整的 speech URL 到 `OPENAI_TTS_URL`，可分别覆盖模型和默认音色。情感通过支持 instructions 的模型控制，语调由 FFmpeg 在本机处理。 [OpenAI Speech API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create)
- **Azure AI Speech**。填写 `AZURE_SPEECH_KEY` 和 `AZURE_SPEECH_REGION`，可覆盖默认音色和语言。语速、语调和情感通过 SSML 请求，音色支持的情感有所不同。 [Azure Speech REST API](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech)
- **ElevenLabs**。填写 `ELEVENLABS_API_KEY`，可覆盖 `ELEVENLABS_VOICE_ID`。此适配器使用 Multilingual v2，语速 0.7–1.2 倍，语调由 FFmpeg 处理。 [ElevenLabs Speech API](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- **小米 MiMo**。填写 `MIMO_API_KEY`。默认使用 `mimo-v2.5-tts` 和 `mimo_default`。语速、语调和情感通过自然语言指令控制，具体听感由模型决定。 [MiMo TTS API](https://mimo.mi.com/docs/en-US/api/audio/tts-post)
- **火山引擎**。填写豆包语音控制台的 `VOLCENGINE_API_KEY`。默认使用 `seed-tts-2.0` 和 `zh_female_vv_uranus_bigtts`，可配置 `VOLCENGINE_TTS_RESOURCE`。情感指令需要 2.0 兼容音色。 [豆包语音 HTTP API](https://docs.volcengine.com/docs/doubao-voice/unidirectional-streaming-text-to-speech-http?lang=zh)
- **阿里百炼**。填写 `DASHSCOPE_API_KEY` 和 `DASHSCOPE_WORKSPACE_ID`。默认使用北京工作空间、`qwen-audio-3.1-tts-flash` 和 `longanhuan_v3.1`。如需其他地域，填该工作空间的完整 `DASHSCOPE_TTS_URL`，并使用对应地域的密钥。可配置 `DASHSCOPE_TTS_MODEL`。 [Qwen-Audio-TTS HTTP API](https://help.aliyun.com/en/model-studio/qwen-audio-tts-http-api)
- **自定义 API**。详见 [语音适配器](docs/tts-adapter.md)。可以为厂商的鉴权、字段、SSML、响应格式实现独立模块。

云端播放按标点和段落拆分，每个音频段最多 340 个 Unicode 字符。播放器最多预取下一段。每家服务同时处理一个合成请求，请求起点至少间隔 3 秒。收到 HTTP 429 后按服务商的 Retry-After 和递增等待时间重试，最多两次，较长的等待会提示稍后继续。命中缓存时不会向供应商发请求。Windows 桌面版的云语音请求使用 Chromium 网络连接，遵循系统代理设置。确认请求未发出的连接失败会在相同限速下重试一次。已就绪的音频在 Web Audio 时间轴上连续排播。首次生成、供应商响应较慢或跨章时可能需要等待。等待和音频设置也会影响实际听感。

云端音频按书存放在 `data/audio/<book-id>/`，播放过的音频及已完成的预取会自动缓存。同文同设置复用，切换音色、语速、语调或情感后会建立对应缓存。安装 FFmpeg 后生成 24 kHz 单声道 40 kbps MP3，约 **18 MB/小时**，以 1 MB = 1,000,000 字节计算。未安装 FFmpeg 时 内置云服务保留厂商返回的 MP3，依赖 FFmpeg 的语调控件随之禁用。可关闭服务后删除对应音频目录来释放空间。

`data/books/` 保存原书、封面和阅读进度，阅读外观和声音首选项保存在当前浏览器。备份书籍和进度时可备份 `data/books/`，如需保留已生成音频，另备份 `data/audio/`。

## 平台与开发

Windows 和 Android 已提供独立测试包，源码保留响应式网页入口。Linux 桌面包和跨设备同步待后续发布。见 [多端与云同步接口草案](docs/sync-api.md)。

运行 `npm test` 执行导入、阅读进度、句段切分和模拟云端音频测试。音频压缩断言需要 FFmpeg。
