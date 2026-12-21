import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CurationStudio } from '@/components/CurationStudio';
import {
  buildSelectionClip,
  resolveHoveredBlock,
} from '@/utils/adapters/block-clipper';
import { chatgptAdapter } from '@/utils/adapters/chatgpt';
import { extractInitialCuratedDocument } from '@/utils/adapters/registry';
import { renderClipsMarkdown } from '@/utils/core/clip-exporter';
import { DEFAULT_EXPORT_OPTIONS } from '@/utils/core/models';
import {
  addClip,
  clearClips,
  loadClips,
  removeClip,
} from '@/utils/storage/session-store';

describe('Selective Clip Export (Selection & Left-Hover Paragraph Add)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearClips('chatgpt:selective-test');
  });

  it('deduplicates, stores, removes, and renders clips in original conversation order', async () => {
    const convKey = 'chatgpt:selective-test';

    // 故意先添加第 2 轮摘录，再添加第 1 轮相邻列表项，验证导出时自动按原对话顺序排列且列表项紧凑相连
    const r1 = await addClip({
      conversationKey: convKey,
      kind: 'selection',
      turnIndex: 1,
      blockIndex: 0,
      markdown: '使用 `SET key val NX PX 30000` 保证原子性。',
      userPrompt: '如何保证加锁原子性？',
    });
    expect(r1.added).toBe(true);

    // 重复添加相同选区应自动去重
    const rDup = await addClip({
      conversationKey: convKey,
      kind: 'selection',
      turnIndex: 1,
      blockIndex: 0,
      markdown: '使用 `SET key val NX PX 30000` 保证原子性。',
      userPrompt: '如何保证加锁原子性？',
    });
    expect(rDup.added).toBe(false);
    expect(rDup.clips).toHaveLength(1);

    await addClip({
      conversationKey: convKey,
      kind: 'block',
      turnIndex: 0,
      blockIndex: 1,
      blockFingerprint: 'fp_item2',
      blockType: 'list-item',
      markdown: '2. 第二步：配置 Watchdog 续期',
      userPrompt: '分布式锁总体步骤',
    });

    await addClip({
      conversationKey: convKey,
      kind: 'block',
      turnIndex: 0,
      blockIndex: 0,
      blockFingerprint: 'fp_item1',
      blockType: 'list-item',
      markdown: '1. 第一步：生成唯一客户端标识',
      userPrompt: '分布式锁总体步骤',
    });

    const loaded = await loadClips(convKey);
    expect(loaded).toHaveLength(3);

    const md = renderClipsMarkdown(
      {
        title: 'Redis 锁摘录笔记',
        platform: 'chatgpt',
        sourceUrl: 'https://chatgpt.com/c/selective-test',
      },
      loaded,
      DEFAULT_EXPORT_OPTIONS
    );

    expect(md).toContain('export_scope: "clips=3"');
    expect(md).toContain('title: "Redis 锁摘录笔记"');
    expect(md).not.toContain('# Redis 锁摘录笔记');
    expect(md).toContain('\n# 1. 分布式锁总体步骤\n\n## AI answer\n');
    // 相邻列表项紧凑相连，且排在第 2 轮之前
    expect(md).toContain(
      '1. 第一步：生成唯一客户端标识\n2. 第二步：配置 Watchdog 续期'
    );
    expect(md).toContain('配置 Watchdog 续期\n\n# 2. 如何保证加锁原子性？\n\n## AI answer\n');

    const afterRemove = await removeClip(convKey, loaded[0].id);
    expect(afterRemove).toHaveLength(2);
  });

  it('normalizes headings across clips and inside multi-section selections', () => {
    const clip = {
      id: 'one', kind: 'selection' as const, conversationKey: 'test', createdAt: 1,
      userPrompt: 'Question', turnIndex: 0, blockIndex: 0, markdown: '### Overview',
    };
    const md = renderClipsMarkdown(
      { title: 'Clips', platform: 'chatgpt', sourceUrl: '' },
      [clip, { ...clip, id: 'two', blockIndex: 1, markdown: '#### Example\n\n~~~sh\n# test\n~~~\n\n### Summary' }],
      { includeFrontmatter: false, includeUserPrompts: true }
    );
    expect(md).toBe('# 1. Question\n\n## Overview\n\n### Example\n\n~~~sh\n# test\n~~~\n\n## Summary\n');
  });

  it('extracts formatted Markdown from DOM selection and resolves hovered block on left side', () => {
    document.documentElement.setAttribute('data-cc-platform', 'chatgpt');
    document.documentElement.setAttribute('data-cc-conv-key', 'chatgpt:dom-clip');
    document.body.innerHTML = `
      <article data-testid="conversation-turn-1" data-turn="user">
        <div data-message-author-role="user">解释两阶段提交</div>
        <div data-message-author-role="assistant">
          <div class="markdown">
            <p id="intro-p">两阶段提交包含<strong>准备</strong>与<code>提交</code>两个核心环节。</p>
            <ol>
              <li id="li-1">准备阶段：询问所有节点。</li>
              <li id="li-2">提交阶段：广播最终指令。</li>
            </ol>
          </div>
        </div>
      </article>
    `;

    const introP = document.getElementById('intro-p')!;
    const li2 = document.getElementById('li-2')!;

    // JSDOM 中模拟可见尺寸以通过可见性校验
    li2.getBoundingClientRect = () =>
      ({
        left: 60,
        top: 120,
        right: 560,
        bottom: 150,
        width: 500,
        height: 30,
        x: 60,
        y: 120,
        toJSON: () => {},
      }) as DOMRect;

    const hovered = resolveHoveredBlock(li2, chatgptAdapter, document);
    expect(hovered).not.toBeNull();
    expect(hovered?.turnIndex).toBe(0);
    expect(hovered?.blockIndex).toBe(2);
    expect(hovered?.formattedMarkdown).toBe('2. 提交阶段：广播最终指令。');

    // 模拟划词选中含粗体与行内代码的片段
    const range = document.createRange();
    range.selectNodeContents(introP);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    const clip = buildSelectionClip(
      sel,
      chatgptAdapter,
      document,
      'chatgpt:dom-clip'
    );
    expect(clip).not.toBeNull();
    expect(clip?.kind).toBe('selection');
    expect(clip?.markdown).toContain('**准备**');
    expect(clip?.markdown).toContain('`提交`');

    sel.removeAllRanges();
  });

  it('switches between full session and clips-only scope inside CurationStudio', () => {
    const html = `
      <!doctype html>
      <html data-cc-platform="chatgpt" data-cc-conv-key="test:clips-studio">
        <body>
          <article data-testid="conversation-turn-1" data-turn="user">
            <div data-message-author-role="user">第一问</div>
            <div data-message-author-role="assistant">
              <div class="markdown"><p>第一问的完整回答。</p></div>
            </div>
          </article>
        </body>
      </html>
    `;
    const dom = new DOMParser().parseFromString(html, 'text/html');
    const url = new URL('https://chatgpt.com/c/clips-studio');
    const rawTurns = chatgptAdapter.extractTurns(dom);
    const initialDoc = extractInitialCuratedDocument(
      chatgptAdapter,
      url,
      dom,
      []
    );

    render(
      <CurationStudio
        initialDoc={initialDoc}
        rawTurns={rawTurns}
        pendingAnchors={[]}
        initialScope="clips"
        clips={[
          {
            id: 'clip_1',
            conversationKey: 'test:clips-studio',
            kind: 'block',
            turnIndex: 0,
            blockIndex: 0,
            markdown: '仅被选中的精华段落内容',
            userPrompt: '第一问',
            createdAt: 1000,
          },
        ]}
        adapter={chatgptAdapter}
        onClose={() => {}}
      />
    );

    expect(screen.getByText(/仅导出已选内容（共 1 项摘录）/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /复制已选 \(1\)/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /全部会话编排/ }));
    expect(screen.getByRole('button', { name: /复制 Markdown/ })).toBeTruthy();
  });
});
