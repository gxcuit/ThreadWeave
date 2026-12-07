/**
 * 归一化文本用于跨刷新指纹生成与引用片段模糊匹配（同时兼容中文无空格文本与英文代码）
 */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```\w*\n?/g, ' '))
    .replace(/^[#>*\-+]+\s*/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/[`*_~[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * 为段落块生成紧凑且确定性的文本指纹（FNV-1a 32-bit + 长度后缀）
 */
export function computeFingerprint(text: string): string {
  const norm = normalizeForMatch(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const unsigned = (hash >>> 0).toString(36);
  return `fp_${unsigned}_${norm.length}`;
}

function buildCharBigrams(str: string): Map<string, number> {
  const compact = str.replace(/\s+/g, '');
  const map = new Map<string, number>();
  if (compact.length === 0) return map;
  if (compact.length === 1) {
    map.set(compact, 1);
    return map;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    const bg = compact.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }
  return map;
}

/**
 * 计算「追问中的引用片段」与「前文候选段落块」的匹配得分 (0 ~ 1)
 * 优先精确子串包含，其次采用字符双字组 Sørensen–Dice 覆盖度评估（适配中英文混排）
 */
export function computeQuoteBlockScore(quote: string, blockText: string): number {
  const normQuote = normalizeForMatch(quote);
  const normBlock = normalizeForMatch(blockText);

  if (!normQuote || !normBlock || normQuote.length < 2) {
    return 0;
  }

  // 完整归一化子串命中：剥离 ** / ` 等 Markdown 符号后可直接命中带格式段落
  if (normBlock.includes(normQuote)) {
    const lengthConfidence = Math.min(1, 0.78 + normQuote.length / 120);
    return lengthConfidence;
  }

  if (normQuote.length < 4) {
    return 0;
  }

  if (normQuote.includes(normBlock) && normBlock.length >= 10) {
    return 0.82;
  }

  // 双字组包含率（Quote 中有多少双字特征落在候选段落中，避免长段落稀释短引用分数）
  const quoteBigrams = buildCharBigrams(normQuote);
  const blockBigrams = buildCharBigrams(normBlock);
  if (quoteBigrams.size === 0 || blockBigrams.size === 0) return 0;

  let intersection = 0;
  let quoteTotal = 0;
  for (const [bg, count] of quoteBigrams.entries()) {
    quoteTotal += count;
    const inBlock = blockBigrams.get(bg) ?? 0;
    intersection += Math.min(count, inBlock);
  }

  const containment = quoteTotal > 0 ? intersection / quoteTotal : 0;
  return containment >= 0.65 ? containment * 0.85 : containment * 0.5;
}

/**
 * 将浏览器纯文本选区匹配到归一化得分最高的 ContentBlock（兼容粗体、行内代码、公式等格式符号差异）
 */
export function findBestMatchingBlock<T extends { rawMarkdown: string }>(
  quotedText: string,
  blocks: T[]
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  for (const block of blocks) {
    const score = computeQuoteBlockScore(quotedText, block.rawMarkdown);
    if (score > bestScore) {
      bestScore = score;
      best = block;
    }
  }
  return best;
}
