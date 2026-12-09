# 多端与云同步接口草案

## 当前本地接口

| 方法和路径 | 用途 |
| --- | --- |
| `GET /api/books` | 书架列表和每本书的进度 |
| `POST /api/books` | multipart 字段 `book` 导入原文件 |
| `GET /api/books/{id}` | 书籍元数据和章节列表 |
| `GET /api/books/{id}/chapters/{index}` | 章节正文、插图和朗读片段 |
| `PUT /api/books/{id}/progress` | 更新零基索引 `chapter` 和 `block`，返回服务端 `updatedAt` |
| `GET /api/books/{id}/source` | 获取 PDF 原版 |
| `GET /api/tts/providers` | 返回语音供应商及能力 |
| `POST /api/books/{id}/tts` | 按章节和片段索引返回缓存或新生成的 MP3 |

本地书籍 ID 是原文件 SHA-256 的前 32 个十六进制字符。云端应使用完整 SHA-256，并保留本地 ID 到云端 ID 的映射。示例书的 ID 为固定字符串。

## 云端接口建议

以下端点待实现。请求均应经过 HTTPS 和账户鉴权，书籍、进度和下载权限以账户为边界。

| 方法和路径 | 请求与响应 |
| --- | --- |
| `POST /v1/books/uploads` | 接收 `sha256`、`size`、`filename`，返回可重试的 `uploadId` 和限时上传 URL。账户已有同一对象时直接返回 `bookId` |
| `POST /v1/books/uploads/{uploadId}/complete` | 校验对象哈希和大小后提交。重复调用返回相同 `bookId` |
| `GET /v1/books?cursor=...` | 返回上一游标后的书架元数据、删除标记和新游标 |
| `GET /v1/books/{bookId}/download` | 返回当前账户可用的限时下载 URL |
| `GET /v1/progress?cursor=...` | 返回进度变更、修订号和下一同步游标 |
| `PUT /v1/books/{bookId}/progress` | 接收 `deviceId`、`operationId`、`baseRevision`、`locator`。按操作 ID 幂等更新，冲突返回 HTTP 409 和服务端当前进度 |

建议定位结构为 `{ contentHash, chapterHref, chapterIndex, blockIndex, textOffset, quote, pdfPage }`，可选字段按格式填写。同步时优先通过版本哈希和章节路径定位，索引与文字摘录用于兼容解析结果变化。冲突时客户端可恢复服务端进度，或让用户选择继续保留最近一次有意跳转的位置。不要直接以最远页码覆盖，避免回读进度丢失。

Windows 和 Linux 可复用现有 Web 前端与本地解析服务。Android 客户端可复用接口和界面组件，需补充设备文件选择、本地书籍与进度持久化、离线队列、系统媒体会话，以及后台播放生命周期。音频同步可以后置，独立于书籍和进度处理。
