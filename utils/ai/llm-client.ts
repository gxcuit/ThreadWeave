import type { AISettings } from '../storage/session-store';

/**
 * 若模型把整篇回复额外包了一层最外围 ```markdown ... ``` 代码围栏，则剥离最外层围栏，保留内部真实代码块
 */
export function unwrapOuterMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md)\s*\n([\s\S]*?)\n```$/i);
  if (match && !match[1].includes('\n```\n```')) {
    return match[1].trim() + '\n';
  }
  return trimmed + '\n';
}

function isLocalEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(
    baseUrl.trim()
  );
}

export async function executeAIRestructureRequest(
  settings: AISettings,
  payload: { systemPrompt: string; userMessage: string },
  signal?: AbortSignal
): Promise<string> {
  const baseUrl = settings.baseUrl.trim().replace(/\/+$/, '');
  const model = settings.model.trim();
  const apiKey = settings.apiKey.trim();

  if (!model) {
    throw new Error('请先在 AI 配置中填写模型名称（例如 gpt-4o-mini、deepseek-chat 或 gemini-2.5-flash）。');
  }

  if (settings.provider === 'gemini') {
    if (!apiKey) {
      throw new Error('使用 Gemini API 直连需要填写 API Key，或改用「免 Key 复制重构指令包」。');
    }
    const root = baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
    const endpoint = `${root}/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: payload.systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: payload.userMessage }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
        },
      }),
      signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Gemini API 请求失败 (${res.status}): ${errBody.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('') ?? '';
    if (!text.trim()) {
      throw new Error('Gemini API 返回内容为空，请检查模型名称或输入长度。');
    }
    return unwrapOuterMarkdownFence(text);
  }

  // OpenAI 兼容协议（支持 OpenAI / DeepSeek / OpenRouter / 本地 Ollama）
  if (!baseUrl) {
    throw new Error('请填写 API Base URL（例如 https://api.openai.com/v1 或本地 Ollama http://localhost:11434/v1）。');
  }

  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error('远程 API 需要填写 API Key；若使用本地 Ollama 请确保地址为 localhost / 127.0.0.1，或使用「免 Key 复制重构指令包」。');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: payload.systemPrompt },
        { role: 'user', content: payload.userMessage },
      ],
      temperature: 0.2,
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`API 请求失败 (${res.status}): ${errBody.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  if (!content.trim()) {
    throw new Error('模型返回结果为空，请检查 API 配置与模型名称。');
  }
  return unwrapOuterMarkdownFence(content);
}
