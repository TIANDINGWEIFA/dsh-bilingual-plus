# Changelog

## 0.1.0 — 2026-12-22

首个公开发布版本，适配 DSH `0.3.0-rc.1`。发布渠道：GitHub 源码 + 插件市场 PR；**npm 尚未发布**（暂缓）。

### 功能

- 助手回复逐段折叠译文（段落、标题、列表、引用、整表）；默认折叠，点摘要行展开；代码、公式、链接不翻。
- 五种显示模式：fold（折叠）、inline（内联）、side（对照）、translation（仅译文）、original（仅原文，保留入口）。
- 展开/收起全部（工具条 + `Alt+Shift+E`），范围可选：整个会话 / 当前消息 / 可见区域。
- 会话级开关（`本会话·开/关`，localStorage 持久化）；设置页「全局接管」总开关（关闭时释放 `assistant-step` 并给出重启提醒）。
- 提问翻译（默认关、只改显示、不改发送）：提问气泡内文本末尾折叠 `▸ 提问译文 · English`。
- 语言：20 种常用语言（zh、zh-TW、en、ja、ko、fr、de、es、ru、pt、it、ar、th、vi、id、tr、nl、pl、uk、hi）；目标语言默认 English，可选自动或指定；源语言自动检测按文字系统（中/日/韩/俄/阿/泰/印地）。
- 翻译引擎链：模型路由（`ctx.llm.stream`，强制带 `sessionId`）、Bing、Google，可拖拽/上下键排序；每个引擎有测试按钮（`/test`）。
- 翻译模型：默认跟随应用当前模型，设置页可下拉选择或手填 provider/model。
- 脱敏：发送前替换密钥、Bearer、URL 凭据、邮箱、手机号、赋值式 secret，译后还原；缓存只保存占位符形态。
- 缓存：宿主 LRU 2000 + 30 天 TTL + 落盘；设置变更时客户端译文缓存失效。
- 冲突检测：识别 `dsh-bilingual`、`dsh-think-translate`、`dsh-prompt-translation`、官方 CoT（只记日志、不自动禁用）。
- 诊断：`POST /api/dsh-bilingual-plus/diag` 日志（>2 MB 轮转），`/status`（模型/引擎/缓存）、`/conflicts`、`/cache/clear`。

### 工程

- 自检：`node scripts/selftest.mjs`（build + 清单校验 + 29 条单测）。
- 测试：units / conflicts / redact / chain / plan / languages。
- 预览图：`docs/preview.svg`；详情页 `docs/DETAIL.md` + `docs/DETAIL.zh.md`；`locale/{en,zh}.json` 元数据完整。

### 已知限制

- 部分网络下免费端点（Bing/Google）持续超时，默认走应用模型路由（消耗 token）。
- 不翻译思考块（需要时用 `dsh-think-translate`；同槽位，不能同时生效）。
- 提问翻译只做显示，不提供「以译文发送」。
- 单段 >4000 字符不翻（宿主硬上限 8000）。
- 「本会话·关」仅停止本会话显示，不让位其它渲染器；只有全局接管关闭才释放槽位。

## 0.0.1-dev（内部开发版）

M0–M4 开发过程版本：骨架、折叠 UI、翻译路由、设置页、缓存、冲突检测、提问翻译、脱敏、多语言。
