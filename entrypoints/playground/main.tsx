import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import '@/assets/tailwind.css';
import { ExtensionHostApp } from '@/components/ExtensionHostApp';

interface ExtraTurn {
  id: string;
  prompt: string;
}

const PlaygroundMockConversation: React.FC = () => {
  const [composerValue, setComposerValue] = useState('');
  const [extraTurns, setExtraTurns] = useState<ExtraTurn[]>([]);

  const handleAppendSimulatedTurn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composerValue.trim()) return;
    setExtraTurns((prev) => [
      ...prev,
      {
        id: `extra_${Date.now()}`,
        prompt: composerValue.trim(),
      },
    ]);
    setComposerValue('');
  };

  return (
    <div className="cc-root mx-auto max-w-4xl px-6 py-8 pb-36 space-y-6">
      {/* 演练指引横幅 */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              语织 · ThreadWeave 交互演练沙盒
            </span>
            <h1 className="mt-1.5 text-lg font-bold text-slate-900">
              多轮对话场景演练：包含「主干分点回答 + 跑偏提问 + 局部追问 + 参数勘误」
            </h1>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('cc:open-studio'))}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            立即打开编排工作台
          </button>
        </div>
        <ul className="mt-3 list-disc pl-5 text-xs text-slate-700 space-y-1">
          <li>
            <strong>体验划词追问与选择性导出</strong>：用鼠标选中下方任意一段 AI 回答文字，可点击「针对此段追问」填入输入框，或点击「加入导出」仅收录所选内容；将<strong>鼠标移到任意段落/列表项左侧</strong>还可点击「+ 添加此段」按段摘录！
          </li>
          <li>
            <strong>体验自动归位与拖拽编排</strong>：点击右下角「整理并导出」，你会看到带引用的<strong>第 3 轮</strong>与<strong>第 5 轮</strong>已自动挂载回第 1 轮对应的列表项下；你可以把<strong>第 2 轮（CSS 跑偏问题）</strong>一键标记剔除，并把<strong>第 4 轮（无引用追问）</strong>手动拖拽到第 1 点下方！
          </li>
          <li>
            <strong>体验 ✨ AI 纠偏与重构</strong>：在工作台顶部切换到「✨ AI 纠偏与重构」，可调用模型直连生成或一键复制免 Key 重构指令包。
          </li>
        </ul>
      </div>

      {/* 模拟 ChatGPT DOM 结构 (article[data-testid^="conversation-turn-"]) */}
      <div className="space-y-5">
        {/* 第 1 轮：主干核心回答（含段落、有序列表 1/2/3、代码块带按钮噪音、KaTeX 公式、表格） */}
        <article
          data-testid="conversation-turn-1"
          data-turn="user"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div
            data-message-author-role="user"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
          >
            请系统总结高并发场景下基于 Redis 实现分布式锁的核心要点与容灾方案。
          </div>

          <div data-message-author-role="assistant" className="text-sm text-slate-800">
            <div className="markdown space-y-3">
              <p>
                在分布式系统中，基于 Redis 实现可靠互斥锁需要同时满足<strong>互斥性、防死锁与解铃还须系铃人</strong>三大原则，核心设计可分为以下三个递进层次：
              </p>

              <ol className="list-decimal pl-6 space-y-2">
                <li>
                  <strong>原子加锁与唯一归属标识</strong>：使用 <code>SET lock_key unique_token NX PX 30000</code> 保证设置键值与过期时间的原子性；释放锁时必须校验 <code>unique_token</code>，防止误删其他节点的锁。
                </li>
                <li>
                  <strong>Watchdog 自动续期机制</strong>：当业务执行耗时不确定时，Watchdog 后台守护线程每隔锁过期时间的 1/3 自动续期，确保业务未完成前锁不会提前失效。
                </li>
                <li>
                  <strong>Redlock 多节点容灾方案</strong>：部署 5 个独立的 Redis 主节点，客户端依次向全部节点请求加锁，当至少在 4 个节点（法定多数）上加锁成功且总耗时小于锁有效时间时，判定加锁成功。
                </li>
              </ol>

              <p>
                锁租约有效时间需要满足如下安全不等式约束：
              </p>

              <div
                className="katex-display rounded-lg bg-slate-50 p-3 text-center"
                dangerouslySetInnerHTML={{
                  __html: `<span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">T_{\\text{lock}} &gt; T_{\\text{biz}} + \\Delta_{\\text{clock}} + \\Delta_{\\text{net}}</annotation></semantics></math></span><span aria-hidden="true">T_lock &gt; T_biz + Δ_clock + Δ_net</span></span>`,
                }}
              />

              <pre className="rounded-xl bg-slate-900 p-4 text-slate-100 overflow-x-auto">
                <div className="flex items-center justify-between pb-2 text-xs text-slate-400">
                  <span>python</span>
                  <button type="button">Copy code</button>
                </div>
                <code className="language-python">{`UNLOCK_LUA = """
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
"""`}</code>
              </pre>
            </div>
          </div>
        </article>

        {/* 第 2 轮：典型跑偏提问（测试剔除跑偏功能） */}
        <article
          data-testid="conversation-turn-2"
          data-turn="user"
          className="rounded-2xl border border-rose-200/70 bg-white p-5 shadow-xs space-y-3"
        >
          <div
            data-cc-ignore="true"
            className="text-[11px] font-semibold text-rose-600"
          >
            [演示样例：中途跑偏的无关提问]
          </div>
          <div
            data-message-author-role="user"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
          >
            顺便问个前端无关问题，Tailwind CSS 里面怎么写从左上到右下的毛玻璃渐变背景？
          </div>
          <div data-message-author-role="assistant" className="text-sm text-slate-700">
            <div className="markdown">
              <p>
                你可以使用 <code>bg-gradient-to-br from-indigo-500/30 to-purple-500/30 backdrop-blur-md</code> 来实现半透明毛玻璃对角渐变效果。
              </p>
            </div>
          </div>
        </article>

        {/* 第 3 轮：带原生引用气泡的追问（自动匹配到第 1 轮列表项 2. Watchdog） */}
        <article
          data-testid="conversation-turn-3"
          data-turn="user"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <blockquote className="border-l-4 border-indigo-400 bg-indigo-50/60 px-3 py-1.5 text-xs text-slate-600">
            Watchdog 后台守护线程每隔锁过期时间的 1/3 自动续期，确保业务未完成前锁不会提前失效。
          </blockquote>
          <div
            data-message-author-role="user"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
          >
            如果客户端进程本身卡死在死循环里但进程没挂，Watchdog 一直自动续期岂不是会导致永久死锁？怎么防范？
          </div>
          <div data-message-author-role="assistant" className="text-sm text-slate-800">
            <div className="markdown space-y-2">
              <p>
                非常关键的边界问题！进程存活但业务协程卡死时，无限制 Watchdog 确实会延长锁占用。工程上通常采取两道防护：
              </p>
              <ul className="list-disc pl-6 space-y-1">
                <li>设置<strong>最大续期总时长上限</strong>（例如最多续期 5 次或不超过 3 分钟），超时后停止续期并触发告警；</li>
                <li>如果主进程发生 Full GC（STW），Watchdog 守护线程同样会被暂停，无法发出续期请求，锁会在原 TTL 到期后自然释放。</li>
              </ul>
            </div>
          </div>
        </article>

        {/* 第 4 轮：无显式引用的追问（演示手动拖拽或点选挂载到第 1 点） */}
        <article
          data-testid="conversation-turn-4"
          data-turn="user"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div
            data-message-author-role="user"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
          >
            第 1 点释放锁的时候，如果不写 Lua 脚本，在业务代码里先 GET 判断相等再执行 DEL 为什么不行？
          </div>
          <div data-message-author-role="assistant" className="text-sm text-slate-800">
            <div className="markdown">
              <p>
                因为 <code>GET</code> 与 <code>DEL</code> 分成两条网络命令时不具备原子性：若客户端 A 执行完 <code>GET</code> 判断相等后恰好遭遇网络延迟或 GC 停顿，此时锁刚好过期并被客户端 B 成功获取，随后客户端 A 恢复执行发出的 <code>DEL</code> 就会把<strong>客户端 B 刚拿到的锁</strong>误删掉。
              </p>
            </div>
          </div>
        </article>

        {/* 第 5 轮：针对第 3 点错误数字的勘误修正（自动识别为 correction 并匹配到列表项 3.） */}
        <article
          data-testid="conversation-turn-5"
          data-turn="user"
          className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs space-y-3"
        >
          <blockquote className="border-l-4 border-amber-400 bg-amber-50/70 px-3 py-1.5 text-xs text-slate-600">
            部署 5 个独立的 Redis 主节点，客户端依次向全部节点请求加锁，当至少在 4 个节点（法定多数）上加锁成功
          </blockquote>
          <div
            data-message-author-role="user"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
          >
            这里写错了！5 个节点的法定多数（Quorum）应该是 N/2 + 1 = 3 个节点，不是 4 个节点吧？请修正这一条。
          </div>
          <div data-message-author-role="assistant" className="text-sm text-slate-800">
            <div className="markdown">
              <p>
                <strong>Redlock 多节点容灾方案</strong>：部署{' '}
                <span data-math="N=5">N=5</span> 个完全独立的 Redis 主节点，客户端依次向全部节点请求加锁，当至少在{' '}
                <span data-math="\lfloor N/2 \rfloor + 1 = 3">⌊N/2⌋ + 1 = 3</span>{' '}
                个节点（法定多数 Quorum）上加锁成功，且加锁总耗时小于锁有效时间时，判定加锁成功（允许最多 2 个节点宕机）。
              </p>
            </div>
          </div>
        </article>

        {/* 用户在沙盒实时发送的新增追问轮次 */}
        {extraTurns.map((et, idx) => (
          <article
            key={et.id}
            data-testid={`conversation-turn-${6 + idx}`}
            data-turn="user"
            className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-3"
          >
            <div
              data-message-author-role="user"
              className="whitespace-pre-wrap rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800"
            >
              {et.prompt}
            </div>
            <div data-message-author-role="assistant" className="text-sm text-slate-800">
              <div className="markdown">
                <p>
                  针对你刚才划词引用的段落补充说明：在生产环境中建议配合监控埋点记录续期次数，并设置最大续期上限（例如{' '}
                  <code>max_renewals = 10</code>），以防止极端死循环占用锁资源。
                </p>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* 底部模拟输入框（支持接收「💬 针对此段追问」自动填入的引用） */}
      <form
        onSubmit={handleAppendSimulatedTurn}
        className="fixed bottom-0 left-0 right-0 border-t border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur"
      >
        <div className="mx-auto flex max-w-4xl items-end gap-2.5 pr-32">
          <textarea
            id="prompt-textarea"
            rows={2}
            value={composerValue}
            onChange={(e) => setComposerValue(e.target.value)}
            onInput={(e) =>
              setComposerValue((e.target as HTMLTextAreaElement).value)
            }
            placeholder="选中上方任意 AI 回答文字并点击「针对此段追问」，引用将自动填入此处…"
            className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-600"
          >
            发送模拟追问
          </button>
        </div>
      </form>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('playground-page')!).render(
  <React.StrictMode>
    <PlaygroundMockConversation />
  </React.StrictMode>
);

ReactDOM.createRoot(document.getElementById('extension-overlay')!).render(
  <React.StrictMode>
    <ExtensionHostApp />
  </React.StrictMode>
);
