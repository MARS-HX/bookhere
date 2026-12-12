const english = new Map(`
此书|BookHere
阅读|Read
主导航|Main navigation
我的书架|My library
书架|Library
最近阅读|Recently read
朗读设置|Narration settings
界面设置|Display settings
阅读伴侣|Reading companion
搜索书籍|Search books
导入书籍|Import books
语音服务|Voice service
继续阅读|Continue reading
开始阅读|Start reading
回到书页|Resume book
打开书籍|Open book
阅读记录|Reading history
全部书籍|All books
按分类筛选|Filter by category
全部分类|All categories
未分类|Uncategorized
最近添加|Recently added
阅读进度|Reading progress
书名|Title
作者|Author
分类|Category
示例|Sample
未阅读|Unread
删除|Delete
编辑|Edit
管理书籍|Manage book
保存|Save
取消|Cancel
关闭|Close
确认删除|Confirm deletion
没有找到书籍|No books found
书架与菜单|Library and menus
界面主题|Interface theme
界面语言|Interface language
浅色|Light
深色|Dark
跟随系统|System default
配色|Colors
阅读背景|Page background
阅读方式|Reading layout
阅览模式|Layout
滚动|Scroll
单页翻页|Single page
双页展开|Two pages
音量键翻页|Turn pages with volume keys
文字|Text
字体|Typeface
宋体 / 衬线|Serif
黑体 / 无衬线|Sans serif
楷体|Kai
思源宋体|Source Han Serif
等宽|Monospace
减小字号|Decrease font size
增大字号|Increase font size
字号|Font size
字重|Font weight
常规|Regular
加粗|Bold
排版|Typography
版心宽度|Text width
窄|Narrow
标准|Standard
宽|Wide
段落排版|Paragraph layout
行距|Line spacing
段距|Paragraph spacing
对齐|Alignment
左对齐|Left aligned
两端对齐|Justified
段首缩进两字|Indent the first line
恢复默认排版|Reset layout
帮助|Help
重新查看使用教程|Replay tutorial
软件更新|Software update
检查更新|Check for updates
安装更新 APK|Install update APK
阅读预览|Reading preview
目录|Contents
阅读外观|Reading appearance
全屏阅读|Full screen
退出全屏|Exit full screen
展开工具栏|Show tools
收起工具栏|Hide tools
收起面板和工具栏|Hide panel and tools
关闭面板|Close panel
查阅背景资料|Look up background
上一页|Previous page
下一页|Next page
页码|Page number
跳到指定页|Go to page
上一节|Previous section
下一节|Next section
上一段|Previous segment
下一段|Next segment
开始朗读|Start narration
暂停朗读|Pause narration
继续朗读|Resume narration
朗读控制|Narration controls
朗读|Narration
正在朗读|Reading aloud
已暂停|Paused
已朗读完毕|Narration finished
本节没有可朗读的文字|No readable text in this section
正在启动系统语音…|Starting system voice…
正在准备音频…|Preparing audio…
系统语音|System voice
手机系统语音|Phone system voice
系统音色|System voice
自动匹配语言|Detect language
音色|Voice
语速|Speed
语调|Pitch
情感|Emotion
配置 API|Configure API
测试连接|Test connection
保存设置|Save settings
保存配置|Save configuration
管理语音缓存|Manage audio cache
手机离线模型|Offline models
下载|Download
导入|Import
已安装|Installed
正在下载|Downloading
试听所选音色|Preview selected voice
音色拷贝|Voice cloning
参考录音|Reference recording
添加音色|Add voice
重新加载|Reload
重试|Retry
文字版|Text view
PDF 原版|Original PDF
展开|Expand
收起|Collapse
自动评论提示词|Automatic commentary prompt
仅用于自动旁注，可指定评论角度、语气和长度。留空使用默认提示词。|Only for automatic notes. Set the focus, tone and length. Leave blank for the default.
展开旁注|Expand notes
收起旁注|Collapse notes
上下移动旁注|Move notes up or down
自动旁注|Auto notes
停止|Stop
同意并开启旁注|Agree and start notes
默认手动提问。在书内可另行同意开启本次阅读的自动旁注。测试配置使用合成摘录。|Manual by default. Opt in to automatic notes inside a book for one session. Tests use a sample excerpt.
仅展开旁注并停留后，自动向所选服务发送当前位置起最多 1200 字，可能产生费用。不发送图片，退出书籍即停止。|Only while expanded, after a pause, up to 1,200 characters from your position go to your provider. Charges may apply. No images. Stops when you leave the book.
正在解读当前段落…|Reading this passage…
停留片刻即可查看当前段落的解读。|Pause here for a note.
当前阅读位置没有可解读的文字。|No readable text at this position.
手动问答|Manual Q&A
已开启|On
已关闭|Off
开启|Enable
关闭阅读伴侣|Close reading companion
开启阅读伴侣|Enable reading companion
模型与 API|Model and API
模型设置|Model settings
返回问答|Back to Q&A
本机|On device
本机离线 · Qwen3|On device · Qwen3
文字问答和自动旁注都在本机离线处理。轻量模型可能答错，请对照原文。|Text Q&A and notes run offline on this device. This small model can make mistakes. Check answers against the text.
未安装|Not installed
正在校验|Verifying
正在解压安装|Unpacking
安装失败|Installation failed
读取状态中|Checking status
刷新状态|Refresh status
请先下载本机模型。|Download the on-device model first.
本机模型已返回测试结果。|The on-device model returned a test answer.
正在本机生成回答…|Generating on this device…
展开旁注并停留后，本机模型会解读当前位置起最多 1200 字。退出书籍即停止。|After you expand notes and pause, the on-device model reads up to 1,200 characters at your current position. It stops when you leave the book.
本机处理内容|Processed on this device
问题、当前摘录和最近三轮问答只交给本机模型。|Only the on-device model receives your question, current excerpt and last three exchanges.
本机模型只支持文字。这一页没有可提取的正文，请切换到支持图片的服务。|The on-device model only supports text. This page has no extractable text. Choose a service that supports images.
AI 服务|AI service
模型|Model
选择或输入模型 ID|Choose or enter a model ID
API 地址|API URL
API 密钥|API key
清除已保存的密钥|Clear the saved key
输入所选服务的 API 密钥|Enter the API key
已保存，留空保留|Saved. Leave blank to keep it.
回答提示词|Answer instructions
恢复默认|Reset to default
测试已保存的配置|Test saved configuration
扩大问答区|Expand conversation
缩小问答区|Reduce conversation
提问|Question
提问或继续追问|Ask a question or follow up
发送|Send
发送内容|What is sent
问答记录|Conversation
这段讲了什么？|What is this passage about?
解释关键概念|Explain key concepts
补充相关背景|Provide background
这一页讲了什么？|What is this page about?
解释图中重点|Explain the key details in this image
正在请求回答…|Waiting for an answer…
正在生成清晰的页面图像…|Preparing the page image…
重试加载音色|Retry loading voices
正在准备音色…|Loading voices…
固定版式仍可调整配色和版心宽度。字体与段落设置适用于可重排文字。|Colors and text width remain available for fixed layouts. Font and paragraph controls apply to reflowable text.
只有开启并主动提交问题时，才会把问题和当前阅读位置附近的短摘录发送给所选服务。测试配置使用合成摘录。|The selected service receives your question and a short excerpt only when you enable Q&A and submit a question. The configuration test uses a sample excerpt.
发送问题、当前摘录或已勾选的页图像，以及最近三轮问答文字。|Sends your question, the current excerpt or selected page image, and the last three exchanges.
可指定回答关注的内容、语言和语气。留空会使用默认提示词。|Set what answers should focus on, their language, and their tone. Leave blank to use the default instructions.
请先回到书架，在「阅读伴侣」中保存配置并开启手动问答。|Open Reading companion in the library, save your settings, and enable manual Q&A.
模型和提示词已保存。|Model and instructions saved.
连接成功，模型已返回测试结果。|Connected. The model returned a test answer.
重试下载|Retry download
保存并开启|Save and enable
设置 AI 服务后，可以对当前段落提问。自动旁注可在书内单独开启。|Set up an AI service to ask about this passage. You can enable automatic notes separately in this book.
仅附当前页图像|Only the current page image will be attached
改用当前段落|Use current passage
本机离线模型|On-device models
下载并安装|Download and install
使用中|In use
使用|Use
作者发布页|Releases
系统音量暂不可用，恢复后将自动重试。|Volume detection is unavailable. It will retry automatically.
`.trim().split('\n').map(line => line.split('|')));

const protectedContent = '.page-strip [data-block],.page-strip h1,.reader-title,.hero-title,.hero p,.cover-inner,.bookcard .book-title,.bookcard strong,.bookcard .book-author,.bookcard .book-chapter,.companion-messages,[data-chapter]:not(.chapter-controls [data-chapter])';
const translatedAttributes = ['aria-label','title','placeholder'];
let observer;
let translate;

function lookup(text) {
  const value = text.trim();
  let translation = english.get(value);
  if (!translation) {
    let match = value.match(/^共 (\d+) 本书$/);
    if (match) translation = match[1] === '1' ? '1 book' : match[1] + ' books';
    match = value.match(/^当前版本 (.+)$/);
    if (match) translation = 'Installed version ' + match[1];
    match = value.match(/^随问题发送第 (\d+) 页图像$/);
    if (match) translation = 'Attach an image of page ' + match[1];
    match = value.match(/^(朗读|正在朗读|已暂停) · (\d+ \/ \d+) 段$/);
    if (match) translation = english.get(match[1]) + ' · ' + match[2];
  }
  return translation ? text.replace(value, () => translation) : text;
}

function localize(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!root.parentElement?.closest(protectedContent)) root.data = lookup(root.data);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest(protectedContent)) return;
  for (const name of translatedAttributes) {
    const value = root.getAttribute(name);
    if (value != null) {
      const next = lookup(value);
      if (next !== value) root.setAttribute(name, next);
    }
  }
  for (const child of root.childNodes) localize(child);
}

export function interfaceLanguage() {
  return localStorage.getItem('bookhere.interfaceLanguage') || 'zh-CN';
}

export function translateInterface(enabled) {
  const language = enabled ? interfaceLanguage() : 'zh-CN';
  document.documentElement.lang = language;
  if (language !== 'en') return;
  document.title = 'BookHere';
  translate = lookup;
  observer = new MutationObserver(changes => {
    observer.disconnect();
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach(localize);
      else localize(change.target);
    }
    watch();
  });
  function watch() {
    observer.observe(document.body, { childList:true, subtree:true, characterData:true,
      attributes:true, attributeFilter:translatedAttributes });
  }
  localize(document.body);
  watch();
}

export function interfaceText(text) {
  return translate ? translate(text) : text;
}
