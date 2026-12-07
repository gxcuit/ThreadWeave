import type {
  ConversationTurn,
  MountRelation,
  PendingQuoteAnchor,
} from './models';
import { computeQuoteBlockScore, normalizeForMatch } from './text-fingerprint';

/**
 * 从用户提问原文中分离前导 `> 引用块` 与实际追问正文
 */
export function extractInlineQuotesFromPrompt(rawPrompt: string): {
  cleanPrompt: string;
  quotes: string[];
} {
  const lines = rawPrompt.replace(/\r\n/g, '\n').split('\n');
  const quotes: string[] = [];
  const bodyLines: string[] = [];

  let currentQuoteLines: string[] = [];
  let inLeadingQuoteZone = true;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('>')) {
      const content = trimmed.replace(/^>+\s?/, '').trim();
      if (content) currentQuoteLines.push(content);
      continue;
    }

    if (currentQuoteLines.length > 0) {
      quotes.push(currentQuoteLines.join(' '));
      currentQuoteLines = [];
    }

    if (inLeadingQuoteZone && trimmed === '') {
      continue;
    }

    inLeadingQuoteZone = false;
    bodyLines.push(line);
  }

  if (currentQuoteLines.length > 0) {
    quotes.push(currentQuoteLines.join(' '));
  }

  const cleanPrompt = bodyLines.join('\n').trim() || rawPrompt.trim();
  return { cleanPrompt, quotes };
}

/**
 * 启发式识别该追问是否属于「纠错/勘误修正」语义
 */
export function inferMountModeFromPrompt(prompt: string): 'followup' | 'correction' {
  const correctionPattern =
    /(不对|有误|写错了|搞错了|纠正|修正|更正|应该是|其实不是|报错了|参数错了|wrong|incorrect|mistake|typo|should be|actually it is)/i;
  return correctionPattern.test(prompt) ? 'correction' : 'followup';
}

/**
 * 自动为含引用的后续轮次建立段落级挂载关系：
 * 1. 优先匹配「💬 针对此段追问」在本地记录的精确指纹锚点
 * 2. 其次使用提问中的引用片段向前扫描最相似的段落或列表项
 */
export function autoMatchTurnAnchors(
  turns: ConversationTurn[],
  pendingAnchors: PendingQuoteAnchor[] = []
): { turns: ConversationTurn[]; mounts: MountRelation[] } {
  const nextTurns: ConversationTurn[] = turns.map((t) => ({ ...t }));
  const mounts: MountRelation[] = [];
  const usedAnchorIds = new Set<string>();
  const orderCounterByBlock = new Map<string, number>();

  const nextOrderForBlock = (blockId: string): number => {
    const next = (orderCounterByBlock.get(blockId) ?? 0) + 1;
    orderCounterByBlock.set(blockId, next);
    return next;
  };

  for (let i = 1; i < nextTurns.length; i++) {
    const turn = nextTurns[i];
    if (turn.disposition !== 'main' || turn.assistantBlocks.length === 0) {
      continue;
    }

    const candidateQuotes = [...turn.quotedSnippets];
    if (candidateQuotes.length === 0) continue;

    let matchedTargetTurnId: string | null = null;
    let matchedTargetBlockId: string | null = null;
    let matchedOrigin: 'selection-anchor' | 'quote-detected' = 'quote-detected';

    // 通道 1：尝试匹配通过划词按钮记录的精确 PendingQuoteAnchor
    for (const quote of candidateQuotes) {
      const normQuote = normalizeForMatch(quote);
      const exactAnchor = pendingAnchors.find(
        (a) =>
          !usedAnchorIds.has(a.id) &&
          a.targetTurnIndex < turn.index &&
          (normalizeForMatch(a.quotedText) === normQuote ||
            computeQuoteBlockScore(quote, a.quotedText) >= 0.85)
      );

      if (exactAnchor) {
        const targetTurn = nextTurns.find(
          (cand) =>
            cand.index === exactAnchor.targetTurnIndex &&
            cand.disposition === 'main'
        );
        const targetBlock = targetTurn?.assistantBlocks.find(
          (b) => b.fingerprint === exactAnchor.targetBlockFingerprint
        );
        if (targetTurn && targetBlock) {
          usedAnchorIds.add(exactAnchor.id);
          matchedTargetTurnId = targetTurn.id;
          matchedTargetBlockId = targetBlock.id;
          matchedOrigin = 'selection-anchor';
          break;
        }
      }
    }

    // 通道 2：向前扫描所有主干轮次的语义块进行最佳文本相似度匹配
    if (!matchedTargetBlockId) {
      let bestScore = 0;
      for (const quote of candidateQuotes) {
        for (let j = i - 1; j >= 0; j--) {
          const earlierTurn = nextTurns[j];
          if (earlierTurn.disposition !== 'main') continue;

          for (const block of earlierTurn.assistantBlocks) {
            const score = computeQuoteBlockScore(quote, block.rawMarkdown);
            if (score > bestScore) {
              bestScore = score;
              matchedTargetTurnId = earlierTurn.id;
              matchedTargetBlockId = block.id;
            }
          }
        }
      }

      if (bestScore < 0.58) {
        matchedTargetTurnId = null;
        matchedTargetBlockId = null;
      }
    }

    if (matchedTargetTurnId && matchedTargetBlockId) {
      turn.disposition = 'mounted';
      mounts.push({
        id: `mount_${turn.id}_${matchedTargetBlockId}`,
        sourceTurnId: turn.id,
        targetTurnId: matchedTargetTurnId,
        targetBlockId: matchedTargetBlockId,
        mode: inferMountModeFromPrompt(turn.cleanUserPrompt),
        applyReplacement: false,
        includeQuestion: true,
        matchOrigin: matchedOrigin,
        order: nextOrderForBlock(matchedTargetBlockId),
      });
    }
  }

  return { turns: nextTurns, mounts };
}
