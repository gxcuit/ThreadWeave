import { formatBlockForMarkdown } from '../core/markdown-exporter';
import type { CuratedDocument } from '../core/models';

export type AIRestructurePreset = 'curate-restructure' | 'summary-note';

export interface BuiltAIPrompts {
  systemPrompt: string;
  userMessage: string;
  combinedWebPrompt: string;
  includedTurnCount: number;
  skippedExcludedCount: number;
}

const PRESET_SYSTEM_INSTRUCTIONS: Record<AIRestructurePreset, string> = {
  'curate-restructure': [
    '你是一位严谨的技术文档与 AI 多轮对话重构专家。',
    '请对用户提供的多轮 AI 会话进行「纠偏过滤」与「脉络归位重构」，输出一份干净、有条理的 Markdown 文档：',
    '1. 【剔除跑偏与废话】：自动识别并丢弃偏离主题、提问误导、模型答非所问或试错失败的无效问答轮次。',
    '2. 【追问就近归位】：如果后续某轮问答是对前文某一段落、某个分点或某段代码的追问补充，请将该补充内容直接归并或以 `> [!NOTE] 💡 补充说明：...` 的形式放置在对应主干内容正下方，不要孤立地堆在文末。',
    '3. 【勘误直接覆盖】：如果后续对话指出了前文某处参数、代码或结论有误并给出了修正方案，请直接在主干对应位置采用修正后的正确内容，不要保留错误的旧版本以免误导阅读。',
    '4. 【100% 细节保真】：完整保留所有有效的代码块（保留语言标识）、命令行参数、表格以及 LaTeX 数学公式（`$...$` 与 `$$...$$`），严禁将关键代码缩写或省略。',
    '5. 直接输出最终整理好的 Markdown 正文，不要在开头或结尾添加寒暄解释。',
  ].join('\n'),

  'summary-note': [
    '你是一位资深知识库编辑与技术作家。',
    '请将用户提供的多轮 AI 探索对话提炼、纠偏并重组为一篇结构清晰、逻辑连贯的【结构化知识笔记 / 技术总结】（Markdown 格式）：',
    '1. 消除零散的「一问一答」口语化痕迹，按核心主题划分清晰的层级标题（`##` / `###`）。',
    '2. 自动过滤中途跑偏、试错失败或被推翻的错误猜测，仅采纳经过修正验证的最终正确结论。',
    '3. 将分散在不同轮次中的追问细节、边界条件补充融合到所属知识模块中。',
    '4. 完整保留有价值的代码示例、配置片段、对比表格与数学公式。',
    '5. 直接输出最终的 Markdown 笔记正文，不要添加多余的开场白或总结套话。',
  ].join('\n'),
};

export function buildAIRestructurePrompts(
  doc: CuratedDocument,
  options: {
    preset: AIRestructurePreset;
    customInstruction?: string;
  }
): BuiltAIPrompts {
  const activeTurns = doc.turns.filter((t) => t.disposition !== 'excluded');
  const skippedExcludedCount = doc.turns.length - activeTurns.length;
  const mountBySource = new Map(doc.mounts.map((m) => [m.sourceTurnId, m]));
  const turnById = new Map(doc.turns.map((t) => [t.id, t]));

  const baseSystem = PRESET_SYSTEM_INSTRUCTIONS[options.preset];
  const extra = options.customInstruction?.trim();
  const systemPrompt = extra
    ? `${baseSystem}\n\n【用户附加整理要求】：\n${extra}`
    : baseSystem;

  const transcriptSections: string[] = [
    `会话标题：${doc.title}`,
    `来源平台：${doc.platform}`,
    `总计输入有效轮次：${activeTurns.length}（已预先手动剔除跑偏轮次：${skippedExcludedCount}）`,
    '',
    '=== 原始多轮对话记录（按时间顺序） ===',
  ];

  activeTurns.forEach((turn) => {
    const mount = mountBySource.get(turn.id);
    let relationHint = '';
    if (mount) {
      const targetTurn = turnById.get(mount.targetTurnId);
      const targetBlockIdx =
        targetTurn?.assistantBlocks.findIndex(
          (b) => b.id === mount.targetBlockId
        ) ?? -1;
      const modeLabel = mount.mode === 'correction' ? '勘误修正' : '追问补充';
      if (targetTurn) {
        relationHint = ` [关联提示：本轮是针对「轮次 #${targetTurn.index + 1} 第 ${
          targetBlockIdx + 1
        } 段/项」的${modeLabel}]`;
      }
    }

    transcriptSections.push(
      `--- 轮次 #${turn.index + 1}${relationHint} ---`,
      `【用户提问】：`,
      turn.cleanUserPrompt || turn.userPrompt,
      ...(turn.quotedSnippets.length > 0
        ? [`【提问引用原文】：${turn.quotedSnippets.join(' | ')}`]
        : []),
      '',
      `【AI 回答】：`,
      turn.assistantBlocks
        .filter((b) => !b.deleted)
        .map((b) => formatBlockForMarkdown(b))
        .join('\n\n'),
      ''
    );
  });

  const userMessage = transcriptSections.join('\n').trim();
  const combinedWebPrompt = [
    systemPrompt,
    '',
    '请整理以下会话内容：',
    '',
    userMessage,
  ].join('\n');

  return {
    systemPrompt,
    userMessage,
    combinedWebPrompt,
    includedTurnCount: activeTurns.length,
    skippedExcludedCount,
  };
}
