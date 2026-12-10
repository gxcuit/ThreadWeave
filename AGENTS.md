# AGENTS.md

## 项目概览

语织（ThreadWeave）是基于 WXT、React、TypeScript 和 Tailwind CSS 的浏览器扩展，主要面向 Chrome / Edge（Manifest V3）。它从 ChatGPT 和 Gemini 当前页面读取对话，支持摘录、追问锚定、轮次编排和 Markdown 导出；AI 重构由用户按需触发。

## 目录导航

| 路径 | 职责 |
| --- | --- |
| `wxt.config.ts`、`entrypoints/` | 扩展配置和入口：页内注入（Shadow DOM）、工具栏弹窗、Playground、后台消息与模型请求。 |
| `components/`、`assets/tailwind.css` | 页内工具、编排工作台、摘录预览与样式。 |
| `utils/adapters/` | 站点域名与路由、DOM 提取和 HTML 到内容块的转换。 |
| `utils/core/` | 数据模型、指纹与锚点匹配、编排 reducer、Markdown 导出。 |
| `utils/storage/session-store.ts`、`utils/ai/` | 本地持久化、模型配置、Prompt 组装和请求。 |
| `public/_locales/`、`utils/i18n.ts` | 扩展词条与翻译；Playground 和测试使用英文回退。 |
| `tests/` | Vitest + jsdom 测试；React 交互使用 Testing Library。 |

## 开发与验证

- 使用 Node.js 22（与 CI 一致）和 npm；首次安装依赖运行 `npm ci`。
- `npm run dev` 启动 WXT 开发模式；`npm run compile` 执行类型检查；`npm test` 执行完整测试。单文件可用 `npm test -- tests/adapters.test.ts`。
- `npm run build` 生成 `.output/chrome-mv3/`，可在 `chrome://extensions` 中加载；`npm run zip` 生成 CI 使用的 Chrome / Edge 发布包。
- 代码变更应运行类型检查和测试；涉及入口、权限或打包时另跑构建并检查生成的清单。站点 DOM 或页内交互变更还应在实际页面验证；jsdom 无法替代对虚拟滚动、分页加载和宿主样式的检查。未验证的项目在交付时说明。
- 不手改或提交 `.wxt/`、`.output/`、`node_modules/`。保留无关的工作区修改；本地参考仓库放在 `.local/references/`，不作为项目依赖提交。

## 修改约定

- **站点适配**：域名和会话路由统一放在 `utils/adapters/sites.ts`，不要在 WXT 配置、入口或注册表中重复维护。站点选择器放在对应适配器。只提取用户已打开的会话正文，不扫描历史侧栏，也不批量读取正文或调用私有 API。修复扫描行为时用去标识化 DOM 样例补回归测试；真实页面验证步骤见 [站点适配文档](docs/site-adapters.md)。
- **数据与权限**：沿用本地存储边界。只在用户主动运行 AI 重构时，把所需内容发往其配置的模型端点；不要在日志、测试样例或文档中放真实会话和 API 密钥。避免无关的权限扩张；权限或数据处理变化时同步检查 [商店说明](CHROMEWEBSTORE.md)。
- **界面与文档**：扩展弹窗和页内入口的新文案沿用 `t()`，同步维护 `en`、`zh_CN`、`zh_TW`。用户工作流变化时同步检查 `README.md`（英文默认）和 `README.zh-CN.md`。涉及扩展 API 或发布时参考 [Chrome 扩展技能](https://github.com/GoogleChrome/modern-web-guidance/blob/583b65a74d801452949eee62242c1e432b804b1e/skills/chrome-extensions/SKILL.md)；涉及 HTML、CSS 或客户端交互时先查阅 [现代 Web 指南](https://github.com/GoogleChrome/modern-web-guidance/blob/583b65a74d801452949eee62242c1e432b804b1e/skills/modern-web-guidance/SKILL.md)。
