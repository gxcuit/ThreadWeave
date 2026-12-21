import { describe, expect, it } from 'vitest';
import { unwrapOuterMarkdownFence } from '@/utils/ai/llm-client';
import { buildAIRestructurePrompts } from '@/utils/ai/prompt-builder';
import { autoMatchTurnAnchors } from '@/utils/core/anchor-matcher';
import { curationReducer } from '@/utils/core/curation-reducer';
import { renderCuratedMarkdown } from '@/utils/core/markdown-exporter';
import {
  DEFAULT_EXPORT_OPTIONS,
  type CuratedDocument,
} from '@/utils/core/models';
import { computeFingerprint } from '@/utils/core/text-fingerprint';

function createSampleDoc(): CuratedDocument {
  const raw = autoMatchTurnAnchors([
    {
      id: 'turn_0',
      index: 0,
      userPrompt: '总结两步部署流程',
      cleanUserPrompt: '总结两步部署流程',
      quotedSnippets: [],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_0_b0',
          type: 'list-item',
          rawMarkdown: '构建容器镜像并推送仓库',
          fingerprint: computeFingerprint('构建容器镜像并推送仓库'),
          listMeta: { ordered: true, marker: '1.', indent: 3 },
        },
        {
          id: 'turn_0_b1',
          type: 'list-item',
          rawMarkdown: '执行滚动更新发布脚本',
          fingerprint: computeFingerprint('执行滚动更新发布脚本'),
          listMeta: { ordered: true, marker: '2.', indent: 3 },
        },
      ],
    },
    {
      id: 'turn_1',
      index: 1,
      userPrompt: '跑偏问题：帮我推荐一部电影',
      cleanUserPrompt: '跑偏问题：帮我推荐一部电影',
      quotedSnippets: [],
      disposition: 'excluded',
      assistantBlocks: [
        {
          id: 'turn_1_b0',
          type: 'paragraph',
          rawMarkdown: '推荐《星际穿越》。',
          fingerprint: computeFingerprint('推荐《星际穿越》。'),
        },
      ],
    },
    {
      id: 'turn_2',
      index: 2,
      userPrompt: '> 构建容器镜像并推送仓库\n\n多架构镜像怎么构建？',
      cleanUserPrompt: '多架构镜像怎么构建？',
      quotedSnippets: ['构建容器镜像并推送仓库'],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_2_b0',
          type: 'paragraph',
          rawMarkdown: '使用 `docker buildx build --platform linux/amd64,linux/arm64` 构建。',
          fingerprint: computeFingerprint('docker buildx'),
        },
      ],
    },
  ]);

  return {
    conversationKey: 'chatgpt:deploy',
    platform: 'chatgpt',
    title: '容器部署指南',
    sourceUrl: 'https://chatgpt.com/c/deploy',
    turns: raw.turns,
    mounts: raw.mounts,
    exportOptions: {
      ...DEFAULT_EXPORT_OPTIONS,
      includeFrontmatter: false,
    },
    updatedAt: 1700000000000,
  };
}

describe('Markdown Exporter & On-Demand AI Restructure Builder', () => {
  it('reserves H1 for questions and nests edited answer headings without rewriting code or math', () => {
    const doc = createSampleDoc();
    const example = '```sh\n# comment\n```\n\n$$\n# equation\n$$';
    doc.turns[0].assistantBlocks = [
      { id: 'a', type: 'heading', rawMarkdown: '# 构建', fingerprint: 'a' },
      { id: 'b', type: 'paragraph', rawMarkdown: '旧内容', fingerprint: 'b',
        editedMarkdown: `## 镜像\n\n${example}\n\n# 发布` },
    ];
    doc.turns[1].disposition = 'main';
    doc.turns[1].assistantBlocks[0].rawMarkdown = '### 推荐';
    expect(renderCuratedMarkdown(doc)).toBe(
      `# 1. 总结两步部署流程\n\n## 构建\n\n### 镜像\n\n${example}\n\n## 发布\n\n` +
      '# 2. 跑偏问题：帮我推荐一部电影\n\n## 推荐\n'
    );
  });

  it('keeps the document title and omits question labels when prompts are hidden', () => {
    const doc = createSampleDoc();
    doc.exportOptions.includeUserPrompts = false;
    const md = renderCuratedMarkdown(doc);
    expect(md).toMatch(/^# 容器部署指南\n\n1\. 构建/);
    expect(md).not.toContain('总结两步部署流程');
  });

  it('indents nested follow-ups inside ordered lists so numbering stays unbroken and omits excluded turns', () => {
    const doc = createSampleDoc();
    const mdCallout = renderCuratedMarkdown(doc);

    expect(mdCallout).not.toContain('星际穿越');
    expect(mdCallout).toMatch(/^# 1\. 总结两步部署流程\n\n## AI answer\n\n1\. /);
    // 第 1 项下方缩进 3 个空格嵌套 Callout，随后紧接 2. 执行滚动更新发布脚本
    expect(mdCallout).toContain('1. 构建容器镜像并推送仓库');
    expect(mdCallout).toContain('   > [!NOTE] 💡 追问：多架构镜像怎么构建？');
    expect(mdCallout).toContain(
      '   > 使用 `docker buildx build --platform linux/amd64,linux/arm64` 构建。'
    );
    expect(mdCallout).toContain('2. 执行滚动更新发布脚本');

    // 切换为 <details> 折叠样式验证
    const detailsDoc = curationReducer(doc, {
      type: 'UPDATE_EXPORT_OPTIONS',
      patch: { nestedStyle: 'details' },
    });
    const mdDetails = renderCuratedMarkdown(detailsDoc);
    expect(mdDetails).toContain('   <details>');
    expect(mdDetails).toContain('   <summary>💡 追问：多架构镜像怎么构建？</summary>');
  });

  it.each(['callout', 'blockquote', 'details'] as const)(
    'keeps long mounted questions in full unless hidden (%s)', (style) => {
      const doc = createSampleDoc();
      doc.exportOptions.nestedStyle = style;
      const question = 'x'.repeat(100) + '\n最后一个问题';
      doc.turns[2].cleanUserPrompt = question;
      const md = renderCuratedMarkdown(doc);
      expect(md).toContain('x'.repeat(100));
      expect(md).toContain('最后一个问题');

      doc.mounts[0].includeQuestion = false;
      expect(renderCuratedMarkdown(doc)).not.toContain('最后一个问题');
      doc.mounts[0].includeQuestion = true;
      doc.exportOptions.showMountedQuestion = false;
      expect(renderCuratedMarkdown(doc)).not.toContain('最后一个问题');
    }
  );

  it.each(['curate-restructure', 'summary-note'] as const)(
    'applies the same correction and organization rules to direct and web prompts for %s',
    (preset) => {
      const doc = createSampleDoc();
      doc.mounts[0].mode = 'correction';
      const { systemPrompt, userMessage, combinedWebPrompt } = buildAIRestructurePrompts(doc, {
        preset,
        customInstruction: '保留多架构示例',
      });

      expect(systemPrompt).toContain(preset === 'curate-restructure' ? '不做摘要' : '可压缩铺垫');
      expect(systemPrompt).toContain('按主题和依赖关系');
      expect(systemPrompt).toContain('只删除被推翻的部分');
      expect(systemPrompt).toContain('「待核实」');
      expect(systemPrompt).toContain('保留多架构示例');
      expect(userMessage).toContain('轮次 #1 第 1 段/项」的勘误修正');
      expect(userMessage).toContain('【提问引用原文】：构建容器镜像并推送仓库');
      expect(combinedWebPrompt).toContain(systemPrompt);
      expect(combinedWebPrompt).toContain(userMessage);
    }
  );

  it('builds AI restructure prompts omitting excluded turns and preserving inner code fences on unwrap', () => {
    const doc = createSampleDoc();
    const built = buildAIRestructurePrompts(doc, {
      preset: 'curate-restructure',
      customInstruction: '保留所有命令行参数',
    });

    expect(built.includedTurnCount).toBe(2);
    expect(built.skippedExcludedCount).toBe(1);
    expect(built.userMessage).not.toContain('星际穿越');
    expect(built.userMessage).toContain('关联提示：本轮是针对「轮次 #1 第 1 段/项」的追问补充');
    expect(built.combinedWebPrompt).toContain('保留所有命令行参数');

    const wrappedLLMOutput =
      '```markdown\n# 整理结果\n\n```bash\ndocker buildx build .\n```\n```';
    expect(unwrapOuterMarkdownFence(wrappedLLMOutput)).toBe(
      '# 整理结果\n\n```bash\ndocker buildx build .\n```\n'
    );
  });
});
