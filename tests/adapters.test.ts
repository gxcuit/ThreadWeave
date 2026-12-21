import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatgptAdapter,
  clearChatGPTVirtualizedCache,
} from '@/utils/adapters/chatgpt';
import { geminiAdapter } from '@/utils/adapters/gemini';

describe('Platform DOM Adapters (ChatGPT & Gemini)', () => {
  it('extracts ChatGPT turns with unescaped KaTeX, clean fenced code, native quotes, and split list items', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>分布式锁总结 - ChatGPT</title></head>
        <body>
          <article data-testid="conversation-turn-1" data-turn="user">
            <div data-message-author-role="user">讲讲 Redis 锁的要点</div>
          </article>
          <article data-testid="conversation-turn-2" data-turn="assistant">
            <div data-message-author-role="assistant">
              <div class="markdown">
                <p>核心公式为 <span class="katex"><span class="katex-mathml"><annotation encoding="application/x-tex">T_{lock} > T_{biz}</annotation></span><span aria-hidden="true">T_lock > T_biz</span></span>，分两点说明<span data-testid="webpage-citation-pill">source</span>：</p>
                <ol>
                  <li>第一点：使用 <code>SET NX PX</code> 加锁。</li>
                  <li>第二点：使用 Watchdog 守护线程自动续期。</li>
                </ol>
                <pre>
                  <div><span>python</span><button>Copy code</button></div>
                  <code class="language-python">def unlock(r, key, token):\n    return r.eval(LUA, 1, key, token)</code>
                </pre>
              </div>
            </div>
          </article>
          <article data-testid="conversation-turn-3" data-turn="user">
            <blockquote>第二点：使用 Watchdog 守护线程自动续期。</blockquote>
            <div data-message-author-role="user">如果业务卡死会导致无限续期吗？</div>
          </article>
          <article data-testid="conversation-turn-4" data-turn="assistant">
            <div data-message-author-role="assistant">
              <div class="markdown">
                <p>需要配置最大续期次数上限。</p>
              </div>
            </div>
          </article>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(chatgptAdapter.getConversationTitle(doc)).toBe('分布式锁总结');

    const turns = chatgptAdapter.extractTurns(doc);
    expect(turns).toHaveLength(2);

    const t0 = turns[0];
    expect(t0.cleanUserPrompt).toBe('讲讲 Redis 锁的要点');
    // 段落 + 2 个独立列表项 + 1 个代码块 = 4 个可挂载块
    expect(t0.assistantBlocks).toHaveLength(4);
    expect(t0.assistantBlocks[0].rawMarkdown).toContain('$T_{lock} > T_{biz}$');
    expect(t0.assistantBlocks[0].rawMarkdown).not.toContain('T\\_');
    expect(t0.assistantBlocks[0].rawMarkdown).not.toContain('source');

    expect(t0.assistantBlocks[1].type).toBe('list-item');
    expect(t0.assistantBlocks[1].listMeta?.marker).toBe('1.');
    expect(t0.assistantBlocks[2].type).toBe('list-item');
    expect(t0.assistantBlocks[2].listMeta?.marker).toBe('2.');

    expect(t0.assistantBlocks[3].type).toBe('code');
    expect(t0.assistantBlocks[3].rawMarkdown).toBe(
      '```python\ndef unlock(r, key, token):\n    return r.eval(LUA, 1, key, token)\n```'
    );
    expect(t0.assistantBlocks[3].rawMarkdown).not.toContain('Copy code');

    // 验证第二轮正确提取了原生引用芯片且不污染 cleanUserPrompt
    const t1 = turns[1];
    expect(t1.quotedSnippets).toEqual(['第二点：使用 Watchdog 守护线程自动续期。']);
    expect(t1.cleanUserPrompt).toBe('如果业务卡死会导致无限续期吗？');
  });

  it('extracts Gemini turns while stripping model-thoughts, buttons, and preserving data-math', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>矩阵特征值推导 - Google Gemini</title></head>
        <body>
          <div class="conversation-container">
            <user-query>
              <div class="query-text"><p>&gt; 对称矩阵特征值必为实数</p><p>能给出简短证明吗？</p></div>
            </user-query>
            <model-response>
              <model-thoughts>这里是内部思考过程，不应被导出</model-thoughts>
              <message-content>
                <div class="markdown">
                  <p>设特征方程为 <span data-math="Ax = \\lambda x">Ax=λx</span>。</p>
                  <div class="math-block" data-math="\\bar{\\lambda} = \\lambda">λ*=λ</div>
                  <code-block data-language="bash">
                    <div class="code-block-decoration"><span>bash</span><button>Copy</button></div>
                    <pre><code>python verify_eigen.py</code></pre>
                  </code-block>
                </div>
              </message-content>
            </model-response>
          </div>
          <rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(geminiAdapter.getConversationTitle(doc)).toBe('矩阵特征值推导');

    const turns = geminiAdapter.extractTurns(doc);
    expect(turns).toHaveLength(1);
    expect(turns[0].quotedSnippets).toEqual(['对称矩阵特征值必为实数']);
    expect(turns[0].cleanUserPrompt).toBe('能给出简短证明吗？');

    const joined = turns[0].assistantBlocks.map((b) => b.rawMarkdown).join('\n');
    expect(joined).not.toContain('内部思考过程');
    expect(joined).toContain('$Ax = \\lambda x$');
    expect(joined).toContain('$$\n\\bar{\\lambda} = \\lambda\n$$');
    expect(joined).toContain('```bash\npython verify_eigen.py\n```');

    const ok = geminiAdapter.insertQuoteToComposer('测试划词插入', doc);
    expect(ok).toBe(true);
    expect(doc.querySelector('.ql-editor')?.textContent).toContain('> 测试划词插入');
  });

  it('strips Gemini hidden "You said" / "Gemini said" accessibility labels', () => {
    const html = `
      <div class="conversation-container">
        <user-query>
          <user-query-content>
            <span class="cdk-visually-hidden">You said</span>
            <div class="query-text"><p class="query-text-line">什么是向量数据库？</p></div>
          </user-query-content>
        </user-query>
        <model-response>
          <span class="cdk-visually-hidden">Gemini said</span>
          <message-content><div class="markdown"><p>向量数据库用于存储嵌入向量。</p></div></message-content>
        </model-response>
      </div>
      <div class="conversation-container">
        <user-query>
          <div class="query-text">
            <p>You said</p>
            <p>再举个例子</p>
          </div>
        </user-query>
        <model-response>
          <message-content><div class="markdown"><p>例如 Milvus。</p></div></message-content>
        </model-response>
      </div>
    `;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const turns = geminiAdapter.extractTurns(doc);
    expect(turns).toHaveLength(2);
    expect(turns[0].cleanUserPrompt).toBe('什么是向量数据库？');
    expect(turns[0].assistantBlocks.map((b) => b.rawMarkdown).join('\n')).not.toContain(
      'Gemini said'
    );
    // 兜底：即便标签作为普通段落出现在开头，也会被去掉
    expect(turns[1].cleanUserPrompt).toBe('再举个例子');
  });

  it('does not leak assistant text into quotedSnippets when user and assistant share one <article>, and resolves formatted <li> selection accurately', () => {
    const html = `
      <!doctype html>
      <html>
        <body>
          <article data-testid="conversation-turn-1" data-turn="user">
            <div data-cc-ignore="true">[标签]</div>
            <div data-message-author-role="user">请列出加锁步骤</div>
            <div data-message-author-role="assistant">
              <div class="markdown">
                <p>导语说明段落。</p>
                <ol>
                  <li><strong>原子加锁</strong>：使用 <code>SET lock_key NX PX 30000</code> 命令。</li>
                  <li><strong>自动续期</strong>：后台守护线程续期。</li>
                </ol>
              </div>
            </div>
          </article>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const turns = chatgptAdapter.extractTurns(doc);
    expect(turns).toHaveLength(1);
    // 确保同一 article 下的 assistant 正文和忽略标签不会误入 quotedSnippets
    expect(turns[0].quotedSnippets).toEqual([]);

    // 模拟真实浏览器选中带 <strong> 与 <code> 的第 1 条列表项纯文本
    const firstLi = doc.querySelector('ol li:first-child')!;
    const range = doc.createRange();
    range.selectNodeContents(firstLi);
    const mockSelection = {
      toString: () => '原子加锁：使用 SET lock_key NX PX 30000 命令。',
      rangeCount: 1,
      getRangeAt: () => range,
    } as unknown as Selection;

    const resolved = chatgptAdapter.resolveSelectionBlock(mockSelection, doc);
    expect(resolved).not.toBeNull();
    expect(resolved?.turnIndex).toBe(0);
    // 必须精准命中列表项 1.（assistantBlocks[1]），而非回退到导语段（assistantBlocks[0]）
    expect(resolved?.blockFingerprint).toBe(turns[0].assistantBlocks[1].fingerprint);
  });

  it('extracts modern ChatGPT <section> turns without data-message-author-role and skips collapsed empty thinking markdown', () => {
    const html = `
      <!doctype html>
      <html>
        <body>
          <main id="thread">
            <section data-testid="conversation-turn-1" data-turn="user">
              <h5 class="sr-only">You said:</h5>
              <div class="user-message-bubble-color">
                <div class="whitespace-pre-wrap">为什么 Raft 需要随机选举超时？</div>
              </div>
            </section>
            <section data-testid="conversation-turn-2" data-turn="assistant">
              <h6 class="sr-only">ChatGPT said:</h6>
              <details>
                <summary>Thought for 8 seconds</summary>
                <div class="markdown">内部推理草稿，折叠状态下不应被选为主回答</div>
              </details>
              <div class="markdown prose">
                <p>随机超时可以避免多个 Follower 同时发起选举导致选票瓜分（Split Vote）。</p>
              </div>
            </section>
          </main>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const turns = chatgptAdapter.extractTurns(doc);
    expect(turns).toHaveLength(1);
    expect(turns[0].cleanUserPrompt).toBe('为什么 Raft 需要随机选举超时？');
    expect(turns[0].quotedSnippets).toEqual([]);
    expect(turns[0].assistantBlocks).toHaveLength(1);
    expect(turns[0].assistantBlocks[0].rawMarkdown).toContain('Split Vote');
    expect(turns[0].assistantBlocks[0].rawMarkdown).not.toContain('内部推理草稿');
  });

  it('falls back to sr-only speaker headings and LCA markdown geometry when turn testids and roles are absent', () => {
    const html = `
      <!doctype html>
      <html>
        <body>
          <main>
            <div class="thread-list">
              <div class="turn-row">
                <div class="whitespace-pre-wrap">第一问：简述 MVCC</div>
              </div>
              <div class="turn-row">
                <div class="markdown"><p>MVCC 通过多版本快照实现读写不阻塞。</p></div>
              </div>
              <div class="turn-row">
                <div class="whitespace-pre-wrap">第二问：ReadView 包含什么？</div>
              </div>
              <div class="turn-row">
                <div class="markdown"><p>包含 <code>m_ids</code>、<code>min_trx_id</code> 等字段。</p></div>
              </div>
            </div>
          </main>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const turns = chatgptAdapter.extractTurns(doc);
    expect(turns).toHaveLength(2);
    expect(turns[0].cleanUserPrompt).toBe('第一问：简述 MVCC');
    expect(turns[0].assistantBlocks[0].rawMarkdown).toContain('多版本快照');
    expect(turns[1].cleanUserPrompt).toBe('第二问：ReadView 包含什么？');
    expect(turns[1].assistantBlocks[0].rawMarkdown).toContain('min_trx_id');
  });

  it('extracts December 2026 ChatGPT DOM (data-turn-key, nested assistant-message style roots, pre-less data-code-block, and data-markdown-table)', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>开源插件方案整理</title></head>
        <body>
          <main>
            <div data-rail-chat-transcript="true">
              <div data-turn-key="turn-uuid-1">
                <div role="separator" data-markdown-copy="exclude">Yesterday 4:13 PM</div>
                <div>
                  <h4 class="sr-only" data-conversation-role="user"><span>You said:</span><span aria-hidden="true">You</span></h4>
                  <div class="group/user-message" data-chatgpt-search-unit-key="turn-uuid-1:0:user">
                    <div data-user-message-bubble="true">
                      <div data-markdown-text-tone="user-message">
                        <p><span data-prompt-link-href="chatgpt-system-hint://search">Web search</span> 有没有开源浏览器插件解决对话整理问题？</p>
                      </div>
                    </div>
                  </div>
                </div>
                <div data-chatgpt-agent-turn-start="true">
                  <button data-turn-disclosure-button="true">Worked for 1m 15s</button>
                </div>
                <div data-final-response="" data-chatgpt-assistant-response="" data-chatgpt-search-unit-key="turn-uuid-1:2:assistant">
                  <h4 class="sr-only" data-conversation-role="assistant"><span>ChatGPT said:</span><span aria-hidden="true">ChatGPT</span></h4>
                  <div data-response-body="msg-uuid-1">
                    <div data-markdown-text-style="assistant-message">
                      <div data-chatgpt-copy-reference="11" data-markdown-copy="contents">
                        <div data-dil-response="">
                          <div data-markdown-text-style="assistant-message">
                            <p>你的需求是 AI 对话结构化整理。</p>
                            <div class="group/app-widget" data-markdown-table="true">
                              <div data-horizontal-scroll="true">
                                <div>
                                  <table>
                                    <thead><tr><th>项目</th><th>协议</th></tr></thead>
                                    <tbody><tr><td>ChatMap</td><td>MIT</td></tr></tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                            <div data-code-block="true" data-markdown-copy="code-block">
                              <div data-markdown-copy="exclude"><div>TypeScript</div><button>Copy</button></div>
                              <div data-code-block-source="true">
                                <code data-language="typescript">interface PlatformAdapter {\n  id: string;\n}</code>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </body>
      </html>
    `;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const turns = chatgptAdapter.extractTurns(doc);
    expect(turns).toHaveLength(1);
    expect(turns[0].cleanUserPrompt).toBe('有没有开源浏览器插件解决对话整理问题？');
    expect(turns[0].quotedSnippets).toEqual([]);
    expect(turns[0].assistantBlocks).toHaveLength(3);
    expect(turns[0].assistantBlocks[0].type).toBe('paragraph');
    expect(turns[0].assistantBlocks[1].type).toBe('table');
    expect(turns[0].assistantBlocks[1].rawMarkdown).toContain('ChatMap');
    expect(turns[0].assistantBlocks[2].type).toBe('code');
    expect(turns[0].assistantBlocks[2].rawMarkdown).toBe(
      '```typescript\ninterface PlatformAdapter {\n  id: string;\n}\n```'
    );
  });

  describe('ChatGPT virtual history', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      clearChatGPTVirtualizedCache();
    });
    afterEach(() => {
      vi.useRealTimers();
      clearChatGPTVirtualizedCache();
    });

    const turn = (key: string, answer = key) => `
      <div data-virtualized-turn>
        <div data-turn-key="${key}">
          <div data-user-message-bubble="true">${key}</div>
          <div data-final-response><div data-dil-response>${answer ? `<p>${answer}</p>` : ''}</div></div>
        </div>
      </div>`;

    const setup = (html: string, height = 600) => {
      const doc = new DOMParser().parseFromString(`
        <main><div class="thread-scroll-container"><div data-thread-find-target>
          <div role="status"><div data-loading-indicator></div></div>
          <div id="window">${html}</div>
        </div></div></main>`, 'text/html');
      const scroller = doc.querySelector<HTMLElement>('.thread-scroll-container')!;
      Object.defineProperties(scroller, {
        clientHeight: { value: 600 },
        scrollHeight: { value: height },
      });
      const list = doc.getElementById('window')!;
      const loader = doc.querySelector('[role="status"]')!;
      const limited = vi.fn();
      const scan = async () => {
        const result = chatgptAdapter.extractAllTurnsAsync!(doc, undefined, limited);
        await vi.runAllTimersAsync();
        return result;
      };
      return { scroller, list, loader, limited, scan };
    };

    it('waits for the history indicator even when all currently loaded turns fit', async () => {
      const { list, loader, limited, scan } = setup(turn('last'));
      Object.defineProperty(list.firstElementChild!, 'offsetHeight', { value: 550 });
      setTimeout(() => {
        list.insertAdjacentHTML('afterbegin', turn('first'));
        loader.remove();
      }, 1300);
      const turns = await scan();
      expect(turns.map(t => t.userPrompt)).toEqual(['first', 'last']);
      expect(limited).not.toHaveBeenCalled();
    });

    it('reports stalled history as partial and does not cache it as a complete scan', async () => {
      const { scroller, list, loader, limited, scan } = setup(turn('last'), 1200);
      list.style.marginTop = '600px';
      Object.defineProperty(list.firstElementChild!, 'offsetHeight', { value: 580 });
      scroller.scrollTop = 600;
      expect(await scan()).toHaveLength(1);
      expect(limited).toHaveBeenCalledOnce();
      expect(scroller.scrollTop).toBe(600);

      limited.mockClear();
      loader.remove();
      scroller.addEventListener('scroll', () => {
        list.style.marginTop = scroller.scrollTop < 600 ? '0px' : '600px';
        list.innerHTML = turn(scroller.scrollTop < 600 ? 'first' : 'last');
      });
      expect((await scan()).map(t => t.userPrompt)).toEqual(['first', 'last']);
      expect(limited).not.toHaveBeenCalled();
    });

    it('fills a measured gap when scroll anchoring jumps over a window', async () => {
      const { scroller, list, loader, limited, scan } = setup(turn('first'), 1800);
      loader.remove();
      scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
      let jumped = false;
      scroller.addEventListener('scroll', () => {
        if (!jumped && scroller.scrollTop > 0) {
          scroller.scrollTop = 1200;
          jumped = true;
        }
        const index = Math.floor(scroller.scrollTop / 600);
        list.innerHTML = turn(['first', 'middle', 'last'][index]);
        list.firstElementChild!.getBoundingClientRect = () =>
          new DOMRect(0, index * 600 - scroller.scrollTop, 800, 600);
      });
      expect((await scan()).map(t => t.userPrompt)).toEqual(['first', 'middle', 'last']);
      expect(limited).not.toHaveBeenCalled();
    });

    it('keeps stable answers when a neighboring placeholder never mounts', async () => {
      const { loader, limited, scan } = setup(turn('first') + turn('middle', '') + turn('last'));
      loader.remove();
      expect((await scan()).map(t => t.userPrompt)).toEqual(['first', 'last']);
      expect(limited).toHaveBeenCalledOnce();
    });

    it('revisits unanswered shells in place and waits for chunked answer content', async () => {
      const { scroller, list, loader, limited, scan } = setup(turn('first'), 1800);
      loader.remove();
      let sawEnd = false;
      scroller.addEventListener('scroll', () => {
        const top = scroller.scrollTop;
        if (top >= 1200) sawEnd = true;
        if (top < 600) list.innerHTML = turn('first');
        else if (top >= 1200) list.innerHTML = turn('last');
        else {
          list.innerHTML = turn('middle', sawEnd ? 'part' : '');
          if (sawEnd) {
            const root = list.querySelector('[data-dil-response]')!;
            setTimeout(() => root.insertAdjacentHTML('afterend', '<div data-dil-response><p>rest</p></div>'), 80);
          }
        }
      });
      const turns = await scan();
      expect(turns.map(t => t.userPrompt)).toEqual(['first', 'middle', 'last']);
      expect(turns[1].assistantBlocks.map(b => b.rawMarkdown)).toEqual(['part', 'rest']);
      expect(limited).not.toHaveBeenCalled();
    });
  });

  it('extracts DIL [data-dil-response] blocks, cleans DIL tables & citation popovers, and sweeps virtualized long threads via extractAllTurnsAsync', async () => {
    clearChatGPTVirtualizedCache();

    const allTurnsData = [
      {
        key: 'tk-0',
        q: '第一轮：AMD-SEV 的远程证明是怎么实现的？',
        html: `
          <p data-d-component="text">由安全处理器签名验证<span data-d-component="popover-trigger"><img src="https://www.google.com/s2/favicons?domain=amd.com" /><span>amd.com</span></span>。</p>
          <div data-d-component="table">
            <div>
              <table>
                <tbody>
                  <tr><th scope="col"><p>对比项</p></th><th scope="col"><p>SEV</p></th></tr>
                  <tr><td><p>内存加密</p></td><td><p>支持</p></td></tr>
                </tbody>
              </table>
            </div>
          </div>
        `,
      },
      {
        key: 'tk-1',
        q: '第二轮：为什么验证时需要 OVMF 的 hash？',
        html: `<p data-d-component="text">因为启动阶段度量的是固件初始镜像内容。</p>`,
      },
      {
        key: 'tk-2',
        q: '第三轮：请讲一讲 SEV-SNP',
        html: `<p data-d-component="text">SEV-SNP 增加了 RMP 反向映射表防止重放与重映射攻击。</p>`,
      },
    ];

    const doc = new DOMParser().parseFromString(
      `<!doctype html><html><head><title>AMD SEV远程证明 API</title></head><body>
        <main>
          <div data-app-action-timeline-scroll="" role="region" aria-label="Conversation">
            <div style="height: 3000px;">
              <div id="vt-list" style="margin-top: 2000px;"></div>
            </div>
          </div>
        </main>
      </body></html>`,
      'text/html'
    );

    const scroller = doc.querySelector<HTMLElement>(
      '[data-app-action-timeline-scroll]'
    )!;
    const vtList = doc.getElementById('vt-list')!;

    Object.defineProperty(scroller, 'scrollHeight', {
      value: 3000,
      configurable: true,
    });
    Object.defineProperty(scroller, 'clientHeight', {
      value: 600,
      configurable: true,
    });

    const renderSliceForScrollTop = (scrollTop: number) => {
      const idx = Math.min(2, Math.max(0, Math.floor(scrollTop / 1000)));
      vtList.style.marginTop = `${idx * 1000}px`;
      const item = allTurnsData[idx];
      vtList.innerHTML = `
        <div data-virtualized-turn="" style="height: 980px;">
          <div data-turn-key="${item.key}">
            <div data-chatgpt-search-unit-key="${item.key}:0:user">
              <div data-user-message-bubble="true">${item.q}</div>
            </div>
            <div data-final-response="" data-chatgpt-assistant-response="">
              <div data-markdown-text-style="assistant-message">
                <div data-chatgpt-copy-reference="1">
                  <div data-dil-response="">${item.html}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      const vtEl = vtList.querySelector<HTMLElement>('[data-virtualized-turn]')!;
      Object.defineProperty(vtEl, 'offsetHeight', {
        value: 980,
        configurable: true,
      });
    };

    let currentScroll = 2400;
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => currentScroll,
      set: (v: number) => {
        currentScroll = v;
      },
      configurable: true,
    });

    scroller.addEventListener('scroll', () => {
      renderSliceForScrollTop(currentScroll);
    });

    // 初始仅挂载最后一轮（模拟打开长对话默认停留在底部）
    renderSliceForScrollTop(currentScroll);
    expect(chatgptAdapter.extractTurns(doc)).toHaveLength(1);

    const progressCounts: number[] = [];
    const limited = vi.fn();
    const fullTurns = await chatgptAdapter.extractAllTurnsAsync!(doc, (c) =>
      progressCounts.push(c), limited
    );
    expect(limited).not.toHaveBeenCalled();
    expect(scroller.style.height).toBe('');

    expect(fullTurns).toHaveLength(3);
    expect(fullTurns.map((t) => t.cleanUserPrompt)).toEqual([
      '第一轮：AMD-SEV 的远程证明是怎么实现的？',
      '第二轮：为什么验证时需要 OVMF 的 hash？',
      '第三轮：请讲一讲 SEV-SNP',
    ]);
    // 验证内联引用角标被剔除且 DIL 表格被识别为标准 table 块
    expect(fullTurns[0].assistantBlocks).toHaveLength(2);
    expect(fullTurns[0].assistantBlocks[0].rawMarkdown).not.toContain('amd.com');
    expect(fullTurns[0].assistantBlocks[1].type).toBe('table');
    expect(fullTurns[0].assistantBlocks[1].rawMarkdown).toContain('对比项');
    // 扫描结束后应恢复用户原本的滚动位置
    expect(scroller.scrollTop).toBe(2400);
    expect(progressCounts[progressCounts.length - 1]).toBe(3);
  });
});
