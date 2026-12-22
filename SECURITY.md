# Security policy / 安全说明

## 报告漏洞 / Reporting a vulnerability

请优先使用 GitHub 仓库的 **Security → Report a vulnerability**（私密报告）：
<https://github.com/TIANDINGWEIFA/dsh-bilingual-plus/security/advisories/new>

如不可用，请在仓库开一个 issue，只写复现步骤与影响范围，**不要贴出密钥、令牌或用户正文**。
本插件为个人维护，响应时间不保证；修复版本会在 `CHANGELOG.md` 记录。

## 支持版本 / Supported versions

只有 `0.1.x` 接受安全修复。

## 本插件的信任边界 / Trust boundary

- 插件以 **Host 进程内代码** 身份运行（`index.js`），与 DSH 同权限；浏览器半（`client.js`）运行在 DSH Web 页面内。
- **没有运行时 npm 依赖**（`package.json` 无 `dependencies`，仅声明 React peer），安装时不执行 `postinstall` 等安装脚本。
- **没有遥测**，不向作者或第三方回传使用数据。
- 本地文件只有这些：
  - `~/.dsh/dsh-bilingual-plus-cache.json`：翻译缓存（默认 30 天、LRU 2000；保存的是 **脱敏后的占位符形态译文**）；
  - `~/.dsh/dsh-bilingual-plus-diag.log`（及轮转 `.1`）：事件与计数（不写密钥、不写正文；错误信息最多前 200 字符）；
  - 浏览器 `localStorage`：显示模式、语言、引擎顺序、翻译模型、开关等设置与会话折叠状态（不含密钥）。
- 网络出口只有：
  - DSH 自身的 `ctx.llm.stream`（当前应用的模型路由，用于翻译），以及
  - 官方 `ctx.translator`（Bing / Google 免费端点，仅在模型路由失败或未选中时尝试）。
  插件不调用其它未知域名；用户可改翻译模型或关闭翻译。
- 发送前默认 **脱敏**：API key、Bearer、私钥块、URL 凭据、邮箱、手机号、`token=...` 赋值会替换为 `⟦R1⟧` 占位符，译后还原；
  可在设置页关闭。
- HTTP 路由 `/api/dsh-bilingual-plus/*` 走 DSH Web 服务器默认 **需要认证**；请求体上限 128 KB、单元数上限 40、单段上限 8000 字符。
- 浏览器半不写 HTML 字符串、不使用 `eval`/`Function`/远程脚本；渲染走官方 `MarkdownText`（不可信 Markdown 的官方处理）与 React 文本转义。
- 不读取其它插件的配置、不自动禁用其它插件；`/conflicts` 只读取当前 profile 的 `package.json` 与 Loader 条目名称。

## 已知限制 / Known limitations

- 翻译会把正文单元发给你配置的模型路由（以及回退时的免费引擎），这是插件的核心功能，无法完全避免；脱敏只覆盖常见模式，**不能保证识别所有敏感信息**——含机密的内容请关闭双语或不要发送。
- 插件与其它接管 `assistant-step` 的插件（如 `dsh-bilingual` / `dsh-think-translate`）不能同时生效；请在信任前阅读源码或最小权限运行。
- 本软件按 MIT 许可“按原样”提供，不提供任何明示或默示担保；详见 `LICENSE`。
