import { executeAIRestructureRequest } from '@/utils/ai/llm-client';
import type {
  AIRestructureResponse,
  ExtensionRuntimeMessage,
} from '@/utils/ai/messaging';

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener(
    (
      message: ExtensionRuntimeMessage,
      _sender,
      sendResponse: (res: AIRestructureResponse) => void
    ) => {
      if (!message || typeof message !== 'object') return false;

      if (message.type === 'CC_RUN_AI_RESTRUCTURE') {
        executeAIRestructureRequest(message.settings, {
          systemPrompt: message.systemPrompt,
          userMessage: message.userMessage,
        })
          .then((markdown) => {
            sendResponse({ ok: true, markdown });
          })
          .catch((err: unknown) => {
            const msg =
              err instanceof Error ? err.message : '未知网络或模型请求异常';
            sendResponse({ ok: false, error: msg });
          });

        // 返回 true 以保持异步消息通道开启
        return true;
      }

      return false;
    }
  );
});
