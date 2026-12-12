# 此书 BookHere · iPhone

这是 [此书 BookHere](https://github.com/MARS-HX/bookhere) 的 iPhone 端源码，对应 [v0.11.13-test](https://github.com/MARS-HX/bookhere/releases/tag/v0.11.13-test) 的 iOS Build 8，支持 iOS 18.4 及以上的 arm64 真机。Android 和 iOS 由项目成员分工维护，分别提供 APK 和 IPA。此版本使用的阅读器代码对应提交 [d29a470](https://github.com/MARS-HX/bookhere/tree/d29a470f34db30c1b963fafbb67d2429b0d5d5bd)。

## 与 Android 版共存

本目录包含 iPhone 版的独立源码、阅读页面与构建脚本。Android 沿用仓库根目录下的 `android/`、`public/` 和 `lib/`。安装或构建 iPhone 版无需改动这些目录，也无需运行 Android 构建脚本。

本目录的 `reader/` 包含针对 iPhone 调整的阅读页面。项目更新通用阅读功能后，iOS 维护者需要把相关改动同步到这个目录并测试。

## 离线阅读伴侣

1. 在书架或书内工具栏点书本图标，打开「阅读伴侣」。已开启伴侣时，可点齿轮进入模型设置。
2. 在「AI 服务」中选择「本机离线 · Qwen3」。选择服务、打开书籍和启动应用都不会自动下载。
3. 点「下载并安装」，查看系统弹窗内的大小和来源，确认「下载」后才会联网。请保持应用在前台，建议使用 Wi-Fi。下载途中可取消，失败后可手动重试。
4. 显示「已安装」后点「保存并开启」。可在书架点「测试已保存的配置」，也可打开飞行模式，在书内用一小段文字试问「这段讲了什么？」。
5. 如需释放空间，回到同一位置点「删除」并确认。删除正在使用的问答模型会停用本机问答，保留书库和朗读模型。

问答模型是 [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) 的 [Unsloth Q4_K_M 量化版](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/blob/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf)，文件大小为 396,705,472 字节，约 397 MB 或 378 MiB。应用先尝试 ModelScope，连接初期失败时可改用 Hugging Face。两个固定版本使用同一 SHA-256 值 `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`。校验通过后原地移入模型目录，不另存解压副本。IPA 和本仓库均不含问答及朗读权重。

本机模式无需 API 密钥。摘录、问题和旁注在设备上处理，失败时不会自动转到云端。可保留上次使用的云服务配置，切换服务时清空本次会话的问答记录。仅处理文字，扫描版 PDF 页图需另选支持图像的服务。轻量模型可能误读人物或编造细节，建议对照原文。为控制内存，应用使用 CPU，按需分配最多 4096 个 token 的上下文，保留能容纳的最近三轮对话。每次回答后释放模型。进入后台或收到内存警告时取消生成。

## 构建

在装有 Xcode 16.3 或更新版本、iPhoneOS SDK 和 Python 3.9 或更新版本的 Mac 上，从包含 `android/` 与 `BookHere-iOS/` 的仓库根目录运行以下命令。如果已在 `BookHere-iOS/` 内，只需运行第二行。

```sh
cd BookHere-iOS
python3 scripts/build.py
```

首次构建会从 [sherpa-onnx v1.12.40](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.40) 和 [llama.cpp b7005](https://github.com/ggml-org/llama.cpp/releases/tag/b7005) 获取 iOS 运行库和头文件，校验 SHA-256 后使用。后续可复用 `.build/` 中的压缩包。构建脚本会自动收集 `ios/` 中的 Objective-C、Objective-C++ 和 C 源文件，将 `reader/` 和 `Licenses/` 复制进应用。

为方便通过 GitHub 网页上传，PDF.js 的字体与字符映射表集中存放在 `vendor/pdfjs-assets.zip` 中。请保留这个文件，构建脚本会自动校验并解包到应用内。项目的源文件与第三方许可均可直接浏览。

输出文件为 `BookHere-iOS/dist/BookHere-0.11.13-test-iPhone-build8.ipa`。构建使用临时签名，安装前需要用适用于目标设备的证书和描述文件重新签名，确保签名工具同时签入 `Frameworks/llama.framework`。默认应用标识为 `org.bookhere.reader.ios`。覆盖安装前请备份书库，并沿用原来的签名身份与应用标识。

## 使用

- **云端问答** 选择云服务后，填写模型 ID 和密钥，在书内点「保存并开启」。自定义服务使用兼容 OpenAI Chat Completions 的 HTTPS 接口。连接测试使用合成摘录。云服务可能按量计费。
- **手动问答** 支持选中文字、快捷提问和连续追问。「发送内容」可预览摘录。提交问题时会附带当前摘录或勾选的 PDF 页图，以及最近三轮问答文字。对话按书隔离，保存在当前运行会话中。
- **自动旁注** 需要在书内单独同意，展开底部箭头并停留后才会让所选模型处理最多 1200 个 UTF-16 代码单元的摘录。收起后中止等待中的请求。提示词可独立编辑。阅读伴侣配置保存在应用私有目录，启用 iOS 完整文件保护并排除备份。
- **离线朗读** 在「朗读设置 → 本机离线模型」分别下载 Kokoro 或 ZipVoice。模型从 sherpa-onnx 发布页下载，程序检查文件长度、SHA-256 和必需文件，再将安装目录切换到可用状态。ZipVoice 需要选择参考录音并填写对应文本。朗读模型和阅读伴侣分别配置。
- **音量键翻页** 在「阅读外观」或「界面设置」开启。音量减向后读一页，音量加回上一页。朗读播放时按键调节音量。应用通过 AVAudioSession 检测音量变化并尝试恢复原值。处于音量边界或固定音量的输出设备上，系统可能没有音量变化事件。

## 源码与依赖

- `ios/Reader.m` 负责应用入口、沙盒内的回环网页服务和 WebKit。书库与阅读进度由本机 IndexedDB 保存。
- `ios/BHVolumePaging.inc` 处理音频会话、路由变更、按键推断与音量恢复。`ios/BHCompanion.m` 处理模型配置、HTTPS 请求、取消及回答解析。
- `ios/BHLocalReader.mm` 构建 Qwen3 非思考模式对话并处理 UTF-8 输出。`ios/BHInference.c` 调用 llama.cpp 完成本地推理。问答模型采用 Apache 2.0 许可，llama.cpp 使用 MIT 许可。随附声明见 `Licenses/`。
- `ios/BHModelsBridge.inc`、`BHModelStore.m`、`BHModelTar.c` 和 `BHVoice.mm` 对接离线模型管理和语音合成。
- `reader/` 包含iOS 版阅读器源文件及其 Web 依赖。项目的 [package.json](https://github.com/MARS-HX/bookhere/blob/d29a470f34db30c1b963fafbb67d2429b0d5d5bd/package.json) 标注 ISC。相关第三方声明位于 `Licenses/`、`reader/pdfjs/` 及依赖文件头部。
- 为兼容 WebKit 18.4，PDF.js 主模块和 worker 采用项目锁定的 pdfjs-dist 6.5.438 的 legacy 构建。页图优先编码为 JPEG，浏览器只提供 PNG 时使用 PNG。

