# dsh-bilingual-plus

DeepSeek Harness 的逐段双语插件（以 `dsh-bilingual` 为参考底座重写）：助手回复**默认折叠**译文，提供五种显示模式、
一键展开/收起（可限定范围）、可选的**提问翻译**（只改显示，不改发送）、可拖拽的翻译引擎链、单引擎测试、脱敏与缓存。

> 版本 `0.1.0`（2026-12-22），在 DSH `0.3.0-rc.1` 桌面版上实测。逐项验收状态见 `scripts/acceptance.md`。

## 功能

- 助手正文按段落/标题/列表/引用/整表切分，每段下面一行 `译文 · 中文/English`，默认折叠；支持 `fold / inline / side / translation / original` 五种模式；代码、公式、链接不翻。
- 展开/收起全部：范围可选 整个会话 / 当前消息 / 可见区域（`Alt+Shift+E`）。
- 会话级开关：「本会话·开/关」只影响当前会话；设置页「全局接管」关掉即释放 `assistant-step`，让位给其它渲染插件（`Alt+Shift+B` 切总开关）。
- 提问翻译（默认关、只改显示）：在提问气泡内文本末尾折叠 `▸ 提问译文 · English`；模型收到的仍是原文，「以译文发送」未提供。
- 语言策略：源语言 auto/中/英/日/韩/法/德/西/俄/葡/意/阿/泰/越/印尼/土/荷/波/乌/印地 等 20 种（目标语言同步支持）；目标语言**默认 English**，也可选「自动（另一种语言）」或任一语言；源==目标不翻。自动检测按文字系统区分（中/日/韩/俄/阿/泰/印地/拉丁）；拉丁语系请手动指定源语言。
- 翻译引擎链：`模型路由 → Bing → Google` 可拖拽或 ↑↓ 排序；引擎链按请求下发到宿主；每个引擎有「测试」按钮（延迟+译文/错误码）。
- 翻译模型：默认跟随应用当前模型，也可在设置页下拉选择或手填 provider/model。
- 脱敏（默认开）：发送前把密钥/邮箱/手机号等替换为占位符 `⟦R1⟧`，译完还原；缓存只存占位符形态。
- 缓存：宿主 LRU 2000 · TTL 30 天 · 落盘 `~/.dsh/dsh-bilingual-plus-cache.json`；key 含 target/路由/角色/文本；设置变更时客户端译文表同步失效。
- 冲突检测：宿主 `/conflicts` 识别 `dsh-bilingual`、`dsh-think-translate`、`dsh-prompt-translation`、官方 CoT（只记录日志，不自动禁用，界面不弹横幅）。

## 安装

- **从 GitHub 源码**（当前可用的公开渠道；npm 尚未发布）：
  ```sh
  dsh plugin --profile desktop add github:TIANDINGWEIFA/dsh-bilingual-plus
  ```
  或直接使用源码目录开发安装（见下）。
- **插件市场**：已向 `awesome-dsh-plugin` 提交收录 PR（等待审核/CI）。
- **npm**：尚未发布（2026-12-22 决定暂缓；发布工作流已保留在 `.github/workflows/publish.yml`）。

## 安装（本地开发）

```sh
node scripts/selftest.mjs            # build + manifest check + unit tests (26)
node scripts/link-profile.mjs --profile <profile>
```
然后**完全退出 DSH 再启动**（宿主半只在进程启动时装载）。停用 `dsh-bilingual` / `dsh-think-translate` 以避免抢同一个 `assistant-step` 槽位。

## 快捷键

`Alt+Shift+B` 全局接管开关 · `Alt+Shift+E` 展开/收起全部（按设置范围）· `Alt+Shift+M` 切换显示模式。

## 设置页（设置 → 双语）

默认显示模式、全局接管、展开范围、源/目标语言、翻译引擎链（拖拽/测试）、翻译模型、提问翻译（只显示）、脱敏、清空缓存与命中率。

## 已知限制

- 本机免费端点（Bing/Google）实测持续超时，默认用**应用模型路由**翻译，会产生 token 成本；能接受时再切免费。
- 不翻译思考块（需要时可用 `dsh-think-translate`；它与本插件抢同一渲染槽位，不能同时生效）。
- 提问翻译只做显示；不做「以译文发送」。
- 单段 >4000 字符不翻（宿主硬上限 8000，超限返回 `TOO_LONG`）。
- 会话 A 的「本会话·关」只停显示，不会让位其它渲染器；只有「全局接管」关闭才释放槽位。
- 诊断日志 `~/.dsh/dsh-bilingual-plus-diag.log` 超过 2 MB 轮转为 `.1`。

## 安全

- 无运行时 npm 依赖、无安装脚本、无遥测；网络出口只有 DSH 的模型路由与官方 translator（Bing/Google）。
- 发送前默认脱敏（密钥/邮箱/手机号等 → 占位符，译后还原）；HTTP 路由需要 DSH 认证且有大小上限。
- 详见 [SECURITY.md](SECURITY.md)。发现漏洞请走私密通道；**不要**在 issue 里贴密钥或正文。

## 许可

MIT。见 `LICENSE`（保留 `dsh-bilingual`、`dsh-think-translate`、`dsh-prompt-translation` 的署名）。
