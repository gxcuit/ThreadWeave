import { describe, expect, it } from 'vitest';
import { autoMatchTurnAnchors } from '@/utils/core/anchor-matcher';
import {
  curationReducer,
  mergeSavedWithFreshDocument,
} from '@/utils/core/curation-reducer';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ConversationTurn,
  type CuratedDocument,
} from '@/utils/core/models';
import { computeFingerprint } from '@/utils/core/text-fingerprint';

function buildFixtureTurns(): ConversationTurn[] {
  const b0Text = '1. 使用 SET NX PX 保证原子性';
  const b1Text = '2. Watchdog 后台守护线程每隔 1/3 过期时间自动续期';
  const b2Text = '3. Redlock 5 节点至少需要 4 节点加锁成功';

  return [
    {
      id: 'turn_0',
      index: 0,
      userPrompt: '介绍 Redis 分布式锁',
      cleanUserPrompt: '介绍 Redis 分布式锁',
      quotedSnippets: [],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_0_b0',
          type: 'list-item',
          rawMarkdown: '使用 SET NX PX 保证原子性',
          fingerprint: computeFingerprint(b0Text),
          listMeta: { ordered: true, marker: '1.', indent: 3 },
        },
        {
          id: 'turn_0_b1',
          type: 'list-item',
          rawMarkdown: 'Watchdog 后台守护线程每隔 1/3 过期时间自动续期',
          fingerprint: computeFingerprint(b1Text),
          listMeta: { ordered: true, marker: '2.', indent: 3 },
        },
        {
          id: 'turn_0_b2',
          type: 'list-item',
          rawMarkdown: 'Redlock 5 节点至少需要 4 节点加锁成功',
          fingerprint: computeFingerprint(b2Text),
          listMeta: { ordered: true, marker: '3.', indent: 3 },
        },
      ],
    },
    {
      id: 'turn_1',
      index: 1,
      userPrompt: '今天北京天气怎么样？',
      cleanUserPrompt: '今天北京天气怎么样？',
      quotedSnippets: [],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_1_b0',
          type: 'paragraph',
          rawMarkdown: '晴转多云。',
          fingerprint: computeFingerprint('晴转多云。'),
        },
      ],
    },
    {
      id: 'turn_2',
      index: 2,
      userPrompt: '> Watchdog 后台守护线程每隔 1/3 过期时间自动续期\n\n卡死怎么办？',
      cleanUserPrompt: '卡死怎么办？',
      quotedSnippets: ['Watchdog 后台守护线程每隔 1/3 过期时间自动续期'],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_2_b0',
          type: 'paragraph',
          rawMarkdown: '设置最大续期次数上限即可防止无限续期。',
          fingerprint: computeFingerprint('设置最大续期次数上限即可防止无限续期。'),
        },
      ],
    },
    {
      id: 'turn_3',
      index: 3,
      userPrompt: '> Redlock 5 节点至少需要 4 节点加锁成功\n\n这里写错了，应该是 3 节点吧？请修正',
      cleanUserPrompt: '这里写错了，应该是 3 节点吧？请修正',
      quotedSnippets: ['Redlock 5 节点至少需要 4 节点加锁成功'],
      disposition: 'main',
      assistantBlocks: [
        {
          id: 'turn_3_b0',
          type: 'paragraph',
          rawMarkdown: 'Redlock 5 节点至少需要 N/2 + 1 = 3 个节点加锁成功',
          fingerprint: computeFingerprint('Redlock 5 节点至少需要 N/2 + 1 = 3 个节点加锁成功'),
        },
      ],
    },
  ];
}

describe('Quote Anchor Matching & Curation Reducer', () => {
  it('automatically mounts follow-ups and detects correction mode onto exact list items', () => {
    const rawTurns = buildFixtureTurns();
    const { turns, mounts } = autoMatchTurnAnchors(rawTurns);

    expect(mounts).toHaveLength(2);
    expect(turns[2].disposition).toBe('mounted');
    expect(mounts[0]).toMatchObject({
      sourceTurnId: 'turn_2',
      targetTurnId: 'turn_0',
      targetBlockId: 'turn_0_b1',
      mode: 'followup',
    });

    expect(turns[3].disposition).toBe('mounted');
    expect(mounts[1]).toMatchObject({
      sourceTurnId: 'turn_3',
      targetTurnId: 'turn_0',
      targetBlockId: 'turn_0_b2',
      mode: 'correction',
    });
  });

  it('supports excluding off-track turns, replacing blocks with corrections, restoring originals, and incremental merge', () => {
    const rawTurns = buildFixtureTurns();
    const matched = autoMatchTurnAnchors(rawTurns);
    let doc: CuratedDocument = {
      conversationKey: 'chatgpt:test-1',
      platform: 'chatgpt',
      title: 'Redis 锁笔记',
      sourceUrl: 'https://chatgpt.com/c/test-1',
      turns: matched.turns,
      mounts: matched.mounts,
      exportOptions: { ...DEFAULT_EXPORT_OPTIONS },
      updatedAt: 1000,
    };

    // 1. 剔除第 2 轮（index=1）跑偏天气问题
    doc = curationReducer(doc, {
      type: 'TOGGLE_TURN_EXCLUDED',
      turnId: 'turn_1',
    });
    expect(doc.turns[1].disposition).toBe('excluded');

    // 2. 将第 4 轮（turn_3）的勘误切换为「直接替换原段落」
    const correctionMount = doc.mounts.find((m) => m.sourceTurnId === 'turn_3')!;
    doc = curationReducer(doc, {
      type: 'UPDATE_MOUNT',
      mountId: correctionMount.id,
      patch: { mode: 'correction', applyReplacement: true },
    });
    expect(doc.turns[0].assistantBlocks[2].editedMarkdown).toContain('N/2 + 1 = 3');
    expect(doc.turns[0].assistantBlocks[2].rawMarkdown).toContain('4 节点');

    // 3. 测试一键恢复原文（不破坏原始提取内容）
    const restored = curationReducer(doc, {
      type: 'RESTORE_ORIGINAL_BLOCK',
      turnId: 'turn_0',
      blockId: 'turn_0_b2',
    });
    expect(restored.turns[0].assistantBlocks[2].editedMarkdown).toBeUndefined();

    // 4. 模拟用户继续对话新增第 5 轮，验证之前的剔除和替换状态无损保留
    const freshTurns: ConversationTurn[] = [
      ...buildFixtureTurns(),
      {
        id: 'turn_4',
        index: 4,
        userPrompt: '> 使用 SET NX PX 保证原子性\n\nPX 的单位是毫秒吗？',
        cleanUserPrompt: 'PX 的单位是毫秒吗？',
        quotedSnippets: ['使用 SET NX PX 保证原子性'],
        disposition: 'main',
        assistantBlocks: [
          {
            id: 'turn_4_b0',
            type: 'paragraph',
            rawMarkdown: '是的，PX 代表毫秒，EX 代表秒。',
            fingerprint: computeFingerprint('是的，PX 代表毫秒，EX 代表秒。'),
          },
        ],
      },
    ];

    const merged = mergeSavedWithFreshDocument(doc, freshTurns);
    expect(merged.turns[1].disposition).toBe('excluded');
    expect(merged.turns[0].assistantBlocks[2].editedMarkdown).toContain('N/2 + 1 = 3');
    expect(merged.turns[4].disposition).toBe('mounted');
    expect(
      merged.mounts.some(
        (m) => m.sourceTurnId === 'turn_4' && m.targetBlockId === 'turn_0_b0'
      )
    ).toBe(true);
  });

  it('upgrades a shifted partial virtualized snapshot to full conversation without misaligning turn states', () => {
    const fullTurns = buildFixtureTurns();
    // 模拟之前仅采集了末尾 2 轮（index 被记为 0, 1）且剔除了其中第 1 轮
    const partialSaved: CuratedDocument = {
      conversationKey: 'chatgpt:virtual-1',
      platform: 'chatgpt',
      title: '长会话测试',
      sourceUrl: 'https://chatgpt.com/c/virtual-1',
      turns: [
        {
          ...fullTurns[2],
          id: 'turn_0',
          index: 0,
          disposition: 'excluded',
        },
        {
          ...fullTurns[3],
          id: 'turn_1',
          index: 1,
          disposition: 'main',
        },
      ],
      mounts: [],
      exportOptions: { ...DEFAULT_EXPORT_OPTIONS },
      updatedAt: 1000,
    };

    const upgraded = mergeSavedWithFreshDocument(partialSaved, fullTurns);
    expect(upgraded.turns).toHaveLength(4);
    expect(upgraded.turns[0].cleanUserPrompt).toBe('介绍 Redis 分布式锁');
    expect(upgraded.turns[0].disposition).toBe('main');
    // 原本在局部快照中被剔除的「卡死怎么办？」映射到真实 index=2 后仍保持 excluded
    expect(upgraded.turns[2].cleanUserPrompt).toBe('卡死怎么办？');
    expect(upgraded.turns[2].disposition).toBe('excluded');
  });
});
