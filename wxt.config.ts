import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: '语织 · ThreadWeave — AI 多轮对话编排与结构化导出',
    description:
      '将凌乱的 ChatGPT 与 Gemini 多轮对话编织为结构化 Markdown 笔记：划词引用锚定、剔除跑偏问答、追问归位到对应段落、按需 AI 纠偏重构与高保真导出。',
    version: '0.1.0',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: '语织 · ThreadWeave',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
    },
    permissions: ['storage', 'activeTab', 'clipboardWrite'],
    host_permissions: [
      'https://chatgpt.com/*',
      'https://chat.openai.com/*',
      'https://gemini.google.com/*',
      'https://*/*',
      'http://localhost/*',
      'http://127.0.0.1/*',
    ],
    web_accessible_resources: [
      {
        resources: ['icon/*.png'],
        matches: [
          'https://chatgpt.com/*',
          'https://chat.openai.com/*',
          'https://gemini.google.com/*',
        ],
      },
    ],
  },
});
