# 本地朗读

## Kokoro 多语言

在 Windows 项目目录执行 `powershell -ExecutionPolicy Bypass -File .\start-local-tts.ps1`，在「朗读设置」选择「本地部署 · Kokoro 精选」，配置地址 `http://127.0.0.1:8765`。首次启动需要下载 Hexgrad 官方模型和依赖。

中文按参考文章筛选八个命名音色，四女四男，使用 Hexgrad v1.0 权重。英文有声书保留 Maple、Vale、Michael 和 George，前两位使用 v1.1-zh，后两位使用 v1.0。可用「试听所选音色」比较，同语言使用相同的试听文本。Android 通过 USB 使用时将 8765 端口转发到电脑。通过局域网连接时给脚本传入 `-BindAddress`，并设置 `BOOKHERE_LOCAL_TTS_TOKEN`。

Kokoro 模型的安装依赖和 Python 推理示例见 Hexgrad 官方文档。[Kokoro v1.1-zh 官方部署说明](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh#usage)

## 自定义音色拷贝

在 Windows 项目目录执行 `powershell -ExecutionPolicy Bypass -File .\start-voice-cloning.ps1`。首次启动需要 64 位 Python 3.12、Git 和 PATH 中的 FFmpeg，模型文件约 440 MiB。推理在电脑 CPU 完成。

在「朗读设置」选择「本地部署 · 音色拷贝」，打开「配置 API」填入 `http://127.0.0.1:8767`。点击「添加参考录音」，填写自定义名称和录音中实际说出的文字，选取 2–15 秒、2 MB 以内的单人录音。生成的音色出现在「我的声音」分组，可试听、使用和删除。拷贝模式跟随参考录音的声音特点，应用提供语速控制。

参考录音在服务端提取后移除临时文件，服务保留参考文字和音色特征。删除音色会移除该配置，已合成的书籍音频可从「管理语音缓存」清理。

Android 局域网连接时给脚本传入 `-BindAddress`，将端口设为 8767，并设定 `BOOKHERE_LOCAL_TTS_TOKEN`。USB 调试也可以执行 `adb reverse tcp:8767 tcp:8767`，再在手机填入回环地址。

[Hojo-TTS-Light-80M](https://github.com/HojoAI/Hojo-TTS-Light)
