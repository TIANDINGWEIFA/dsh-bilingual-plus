# 发布与提交指南（dsh-bilingual-plus）

> 当前状态（2026-12-22）：GitHub 仓库已推送（main + tag `v0.1.0`），市场 PR <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/25485> 已开（open）；**npm 发布暂缓**（用户决定，不想再配置 npm token）。发布工作流 `.github/workflows/publish.yml` 已保留，日后恢复只需加 `NPM_TOKEN` secret 并触发即可。
> 维护者：**TIANDINGWEIFA**；仓库：<https://github.com/TIANDINGWEIFA/dsh-bilingual-plus>（`package.json` 已填 repository/homepage/bugs）。
> 本文件是操作清单，未包含在 npm 包内。

## 0. 提交前自检

```sh
node scripts/selftest.mjs      # build + manifest check + 29 unit tests
node scripts/check.mjs         # 清单/图标/locale/detail 校验
```
并确认 `package.json` 的 `version`（当前 `0.1.0`）与 `CHANGELOG.md` 对齐；改动过 `src/*.mjs` 或 `src/client.src.js` 时**必须**先 `node scripts/build.mjs` 重新生成 `client.js`。

## 1. 创建 GitHub 仓库并推送（本机没有 gh CLI，用网页 + git）

1. 登录 GitHub → 右上角 **+** → **New repository**；名字填 `dsh-bilingual-plus`，Public（公开），**不要**勾选 Add README / .gitignore / license（本地已有文件）；
2. 在 `fork/dsh-bilingual-plus` 目录执行（本机已初始化 git、提交并打 tag `v0.1.0`）：
   ```sh
   git remote add origin https://github.com/TIANDINGWEIFA/dsh-bilingual-plus.git
   git push -u origin main --tags
   ```
   首次 push 会要求 GitHub 登录/凭据（用 GitHub 网页弹窗或 Personal Access Token）；
3. 仓库页面 → Releases → Draft a new release → 选 tag `v0.1.0`，标题 `v0.1.0`，正文复制 `CHANGELOG.md` 的 0.1.0 段；
4. （可选）仓库 Settings → Security 开启 Dependabot alerts、Private vulnerability reporting；分支保护 `main`。
5. 已带 `.github/workflows/ci.yml`（push/PR 时跑 `node scripts/selftest.mjs`）。

仓库根应包含：`package.json`、`index.js`、`client.js`、`src/`、`lib/`、`cordis.patch.yml`、`locale/`、`docs/`、`icon.svg`、`README.md`（中文；可补 README.en.md）、`LICENSE`、`SECURITY.md`、`CHANGELOG.md`、`PUBLISHING.md`、`scripts/`、`test/`、`.gitignore`。
**不要提交**：`node_modules/`、`*.tgz`、本机 `~/.dsh` 下的缓存/日志。

## 2. npm（可选，需要 npm 登录）

```sh
node scripts/selftest.mjs
npm pack --dry-run   # 检查打包清单：index.js client.js lib/ locale docs icon.svg README CHANGELOG LICENSE
npm publish --access public
```
建议在 npm 账号开启 2FA，并在 GitHub Actions 里用 `npm publish --provenance --access public`（OIDC，无需长期 token）；本机直接发布则先用 `npm login`。
安装方式：`dsh plugin --profile desktop add dsh-bilingual-plus` 或市场一键安装。

## 3. DSH 插件市场（awesome-dsh-plugin）

市场应用（`dsh-market`）的插件列表来自精选列表仓库 **`awesome-dsh-plugin/awesome-dsh-plugin`**，**不是**往 `dsh-market` 仓库提 PR。上架步骤：

1. 上述仓库公开后，到 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 点 Fork，按该仓库现有条目格式在列表里加一条，然后提 PR（用你的 GitHub 账号登录）；
2. 通常一天内站点与市场自动收录。收录不等于背书；不上传任何 API key。

PR / issue 文本可参考：

```markdown
- **[dsh-bilingual-plus](https://github.com/TIANDINGWEIFA/dsh-bilingual-plus)** — Paragraph-by-paragraph bilingual replies for DeepSeek Harness: folded translation under every text unit, five display modes, model-route + free Bing/Google fallback, optional question translation, redaction and caching. (DSH 0.3.x)
```

## 4. 发布说明要点（写进 Release / 市场简介）

- 默认折叠译文；五种模式；会话级开关 + 全局接管；展开范围可选；
- 翻译引擎链可拖拽（模型路由、Bing、Google），单引擎测试；
- 提问翻译默认关、只改显示；脱敏（密钥/邮箱/手机号）默认开；
- 已知限制：免费端点在部分网络不可达；不翻译思考块；不能与 `dsh-bilingual` / `dsh-think-translate` 等接管同一渲染槽位的插件同时生效；需要 DSH `0.3.0-rc.1`–`<0.4.0`。

## 5. 版本与兼容

- `engines.dsh`: `>=0.3.0-rc.1 <0.4.0-0`；DSH 小版本升级后跑一遍 `selftest` + 实机冒烟（至少：打开设置页、发一条消息看折叠、点一次引擎测试）。
- 升级到 0.4.x 前：检查 `conversation.chat.node` / `conversation.user.text.node` / `conversation.input.left` / `settings.section` 的 slot 契约是否变化（README `scripts/acceptance.md` 有基线）。
