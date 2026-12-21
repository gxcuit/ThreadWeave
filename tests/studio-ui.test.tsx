import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CurationStudio } from '@/components/CurationStudio';
import { chatgptAdapter } from '@/utils/adapters/chatgpt';
import { extractInitialCuratedDocument } from '@/utils/adapters/registry';

describe('CurationStudio UI Integration', () => {
  it('renders a docked studio, auto-mounts quote follow-up, excludes off-track turn, and switches to AI Restructure view', async () => {
    const html = `
      <!doctype html>
      <html data-cc-platform="chatgpt" data-cc-conv-key="test:ui-conv">
        <head><title>UI 集成测试对话 - ChatGPT</title></head>
        <body>
          <article data-testid="conversation-turn-1" data-turn="user">
            <div data-message-author-role="user">解释两阶段提交</div>
            <div data-message-author-role="assistant">
              <div class="markdown">
                <ol>
                  <li>准备阶段：协调者询问所有参与者是否可提交。</li>
                  <li>提交阶段：所有参与者返回 Yes 后正式提交事务。</li>
                </ol>
              </div>
            </div>
          </article>
          <article data-testid="conversation-turn-2" data-turn="user">
            <div data-message-author-role="user">跑偏提问：午餐吃什么好？</div>
            <div data-message-author-role="assistant">
              <div class="markdown"><p>可以吃牛肉面。</p></div>
            </div>
          </article>
          <article data-testid="conversation-turn-3" data-turn="user">
            <blockquote>准备阶段：协调者询问所有参与者是否可提交。</blockquote>
            <div data-message-author-role="user">准备阶段如果有节点超时怎么办？</div>
            <div data-message-author-role="assistant">
              <div class="markdown"><p>协调者会直接向所有节点发送回滚（Abort）指令。</p></div>
            </div>
          </article>
        </body>
      </html>
    `;

    const dom = new DOMParser().parseFromString(html, 'text/html');
    const url = new URL('https://chatgpt.com/c/ui-test');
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
        adapter={chatgptAdapter}
        onClose={() => {}}
      />
    );

    // 初始状态：主干 2 轮（#1 和 #2），#3 自动根据引用挂载到 #1 列表第 1 项下
    expect(screen.getByText(/主干 2 轮/)).toBeTruthy();
    expect(screen.getByText(/段落挂载 1 处/)).toBeTruthy();
    expect(screen.getByText(/剔除跑偏 0 轮/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: '挂载到段落' })[1]);
    expect(screen.getByRole('combobox', { name: '目标轮次' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: '作为追问嵌套于此' })[0]);
    expect(screen.getByText(/段落挂载 2 处/)).toBeTruthy();
    // Return the manually mounted turn before testing exclusion.
    fireEvent.click(screen.getAllByRole('button', { name: '放回主干' })[0]);

    // 点击右栏第 2 轮的「跑偏」剔除按钮
    const excludeButtons = screen.getAllByRole('button', { name: '跑偏' });
    fireEvent.click(excludeButtons[1]);

    expect(screen.getByText(/主干 1 轮/)).toBeTruthy();
    expect(screen.getByText(/剔除跑偏 1 轮/)).toBeTruthy();

    // 切换到「✨ AI 纠偏与重构」面板，验证按需触发按钮及自动排除统计
    const aiTabBtn = screen.getByRole('button', { name: /AI 纠偏与重构/ });
    fireEvent.click(aiTabBtn);

    expect(
      await screen.findByText(/AI 纠偏与结构化重构（按需手动执行）/)
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /立即调用 AI 重构/ })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /免 Key：复制重构 Prompt/ })
    ).toBeTruthy();
  });

  it('reveals the matching original answer despite different live indices, and cleans up the dock', () => {
    const article = (index: number, question: string, answer: string) => `<article data-testid="conversation-turn-${index}" data-turn="user">
      <div data-message-author-role="user">${question}</div>
      <div data-message-author-role="assistant"><p class="markdown">${answer}</p></div>
    </article>`;
    const older = article(1, 'Older question', 'Older answer');
    const latest = article(2, 'Latest question', 'Latest answer');
    const fixture = new DOMParser().parseFromString(older + latest, 'text/html');
    const conversation = document.createElement('main');
    conversation.innerHTML = latest;
    document.body.append(conversation);
    try {
      const rawTurns = chatgptAdapter.extractTurns(fixture);
      const initialDoc = extractInitialCuratedDocument(chatgptAdapter, new URL('https://chatgpt.com/c/dock'), fixture);
      const original = chatgptAdapter.getAssistantElementsByTurn(document)[0][0];
      const scroll = vi.fn();
      original.scrollIntoView = scroll;
      const pane = render(<CurationStudio initialDoc={initialDoc} rawTurns={rawTurns}
        pendingAnchors={[]} adapter={chatgptAdapter} onClose={() => {}} />);
      const dock = screen.getByRole('region', { name: '会话编排工作台' });
      expect(dock.textContent).not.toContain('Latest answer');
      fireEvent.click(screen.getByRole('button', { name: 'Latest question' }));
      expect(scroll).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: 'Older question' }));
      expect(screen.getByRole('status').textContent).toContain('未能');
      expect(scroll).toHaveBeenCalledOnce();
      expect(document.querySelector('style[data-threadweave-dock]')).not.toBeNull();
      pane.unmount();
      expect(document.querySelector('style[data-threadweave-dock]')).toBeNull();
    } finally {
      conversation.remove();
    }
  });

  it('supports deleting and restoring a paragraph block and toggling Markdown rendered preview vs raw source', () => {
    const html = `
      <!doctype html>
      <html data-cc-platform="chatgpt" data-cc-conv-key="test:delete-preview-conv">
        <head><title>删除段落与预览测试 - ChatGPT</title></head>
        <body>
          <article data-testid="conversation-turn-1" data-turn="user">
            <div data-message-author-role="user">介绍 React Hooks</div>
            <div data-message-author-role="assistant">
              <div class="markdown">
                <p>第一段：<strong>useState</strong> 用于管理组件状态。</p>
                <p>第二段：多余的寒暄内容，待删除。</p>
              </div>
            </div>
          </article>
        </body>
      </html>
    `;

    const dom = new DOMParser().parseFromString(html, 'text/html');
    const url = new URL('https://chatgpt.com/c/delete-preview');
    const rawTurns = chatgptAdapter.extractTurns(dom);
    const initialDoc = extractInitialCuratedDocument(
      chatgptAdapter,
      url,
      dom,
      []
    );

    const { container } = render(
      <CurationStudio
        initialDoc={initialDoc}
        rawTurns={rawTurns}
        pendingAnchors={[]}
        adapter={chatgptAdapter}
        onClose={() => {}}
      />
    );

    // The dock starts with a list of questions, not a copy of the answers.
    expect(screen.queryByText(/多余的寒暄内容/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '编辑段落' }));
    expect(screen.getByText('useState').tagName).toBe('STRONG');

    // 删除第二段
    const deleteButtons = screen.getAllByRole('button', { name: '删除' });
    expect(deleteButtons.length).toBe(2);
    fireEvent.click(deleteButtons[1]);

    // 应显示「已删除（导出时跳过）」和「恢复段落」
    expect(screen.getByText('已删除（导出时跳过）')).toBeTruthy();
    expect(screen.getByText(/保留 1 \/ 2 段（已删 1 段）/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '返回轮次' }));

    // Switch to the on-demand preview.
    const previewTabBtn = screen.getByRole('button', {
      name: /Markdown 实时预览/,
    });
    fireEvent.click(previewTabBtn);

    // 默认是「渲染预览」模式：标题渲染为 <h1>，且不包含已删除的第二段
    expect(screen.getByText(/Markdown 渲染预览/)).toBeTruthy();
    expect(container.querySelector('h1')?.textContent).toBe('1. 介绍 React Hooks');
    expect(container.querySelector('aside h2')?.textContent).toBe('AI answer');

    // 切换到「源码」模式，验证源码中不含第二段，含 # 标题和 **useState**
    const sourceToggleBtn = screen.getByRole('button', { name: '源码' });
    fireEvent.click(sourceToggleBtn);

    expect(screen.getByText(/导出源码预览/)).toBeTruthy();
    const pre = container.querySelector('aside pre');
    expect(pre?.textContent).toContain('**useState**');
    expect(pre?.textContent).not.toContain('多余的寒暄内容，待删除');

    // Reopen the editor, restore the block and check the updated export.
    fireEvent.click(screen.getByRole('button', { name: /对话流分拣/ }));
    fireEvent.click(screen.getByRole('button', { name: '编辑段落' }));
    const restoreBtn = screen.getByRole('button', { name: '恢复段落' });
    fireEvent.click(restoreBtn);
    fireEvent.click(screen.getByRole('button', { name: '返回轮次' }));
    fireEvent.click(screen.getByRole('button', { name: /Markdown 实时预览/ }));
    fireEvent.click(screen.getByRole('button', { name: '源码' }));

    expect(container.querySelector('aside pre')?.textContent).toContain(
      '多余的寒暄内容，待删除'
    );
  });
});
