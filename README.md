# BookHere

English · [简体中文](README.zh-CN.md)

BookHere is a local-first ebook reader with text-to-speech for Windows and Android. It stores your books, reading progress, and generated audio on your device.

## Get BookHere

- **Android** (8.0 or later). Get the standalone APK from [GitHub Releases](https://github.com/MARS-HX/bookhere/releases). Install a recent version of Android System WebView. The app runs independently on your phone.
- **Windows**. If you have the portable Windows ZIP, extract it and open `BookHere.exe`. To run from source, install Node.js 24 or later, run `npm ci`, then `npm run desktop`.

On Android, open Display Settings → Software Update to check for releases. For a private repository, sign in on GitHub to download the APK, then select Install Update APK in the app. Android asks you to confirm the installation.

## Read and organize

- Import DRM-free EPUB, KEPUB, PDF, TXT, Markdown, HTML, DOCX, CBZ, FB2, and FBZ. Desktop users can install Calibre to convert additional formats such as MOBI and AZW3.
- Browse covers, organize books by category, and edit book details from the shelf. Reading progress is saved locally.
- Choose scrolling, single-page, or two-page layouts. Adjust typeface, font size, line spacing, and page colors, including a green eye-comfort theme.
- Use arrow keys to turn pages on desktop. On Android, tap or swipe the page edges, or enable volume-key navigation in settings. Tap the center to hide or restore the reading controls.

## Listen and manage audio

- Use your device's system voices, a supported cloud TTS provider, or an offline model. Cloud providers include OpenAI-compatible APIs, Azure AI Speech, ElevenLabs, Xiaomi MiMo, Volcengine, and Alibaba Cloud Bailian. Configure providers in the narration settings.
- On Android, download or import **Kokoro v1.1-zh INT8** for English and Chinese narration or **ZipVoice Distill INT8** for voice cloning. Both models are optional. Voice cloning takes a clear reference recording and its matching transcript.
- Narration follows the current page. You can resume from the point where audio was paused, and clear generated audio from narration settings.
- For desktop setup and official Kokoro links, see [Local TTS setup (Chinese)](docs/local-tts.md).

## Development

Run `npm ci` to install dependencies and `npm test` to run the test suite. Audio compression assertions require FFmpeg. For the local browser development preview, run `npm start` and open [localhost:4317](http://127.0.0.1:4317).

To build the Android test APK, use `android/build-apk.ps1` with JDK 21, Android SDK Platform 35, and Build Tools 35.0.0. Cross-device sync is documented in the [sync API draft (Chinese)](docs/sync-api.md).

The [Chinese README](README.zh-CN.md) includes detailed setup instructions and provider configuration.
