import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/assets/tailwind.css';
import { ExtensionHostApp } from '@/components/ExtensionHostApp';

export default defineContentScript({
  matches: [
    'https://chatgpt.com/*',
    'https://chat.openai.com/*',
    'https://gemini.google.com/*',
  ],
  cssInjectionMode: 'ui',

  async main(ctx) {
    const ui = await createShadowRootUi(ctx, {
      name: 'threadweave-ui',
      position: 'inline',
      anchor: 'body',
      onMount(container) {
        const mountPoint = document.createElement('div');
        container.append(mountPoint);
        const root = ReactDOM.createRoot(mountPoint);
        root.render(
          <React.StrictMode>
            <ExtensionHostApp />
          </React.StrictMode>
        );
        return { root, mountPoint };
      },
      onRemove(mounted) {
        mounted?.root.unmount();
        mounted?.mountPoint.remove();
      },
    });

    ui.mount();

    // 防止 ChatGPT 等 SSR/React 水合阶段清空 body 子节点导致悬浮入口被卸载
    const observer = new MutationObserver(() => {
      if (ctx.isInvalid) {
        observer.disconnect();
        return;
      }
      if (document.body && !ui.shadowHost.isConnected) {
        document.body.append(ui.shadowHost);
      }
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      ctx.onInvalidated(() => observer.disconnect());
    }
  },
});
