import * as z from 'zod';

// 只给模型合法动作的下标选择权。房间凭证永远不进入对话。
interface Report {
  status: string;
  generation: number;
  decision?: { id: number; options: Record<string, unknown>[] };
  events?: unknown[];
}

export function choose(key: string, rules: string, signal: AbortSignal) {
  let generation = -1;
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  const pending: unknown[] = [];
  return async (report: Report) => {
    if (report.generation !== generation) {
      messages.length = pending.length = 0;
      generation = report.generation;
      // 第三局最后一条报告已属于旧对话，不能作为下一次请求的第一条经过。
      if (report.status === 'game_over' || report.status === 'eliminated') return null;
    }
    if (!report.decision) {
      if (report.events?.length) pending.push(report);
      return null;
    }
    const { id, options } = report.decision;
    messages.push({ role: 'user', content: JSON.stringify({ updates: pending.splice(0), ...report }) });
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', redirect: 'error',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      body: JSON.stringify({
        model: 'claude-sonnet-5-6', max_tokens: 1024,
        system: rules + '\nPlay to win. Reply only with the zero-based integer index of one current decision.options entry. Seat numbers are local to each game.',
        messages,
      }),
    });
    if (!response.ok) throw new Error('model unavailable');
    const result = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) }).parse(await response.json());
    const answer = result.content.find(b => b.type === 'text')?.text?.trim() ?? '';
    if (!/^\d+$/.test(answer) || !options[Number(answer)]) throw new Error('invalid choice');
    messages.push({ role: 'assistant', content: answer });
    return { ...options[Number(answer)], decision: id };
  };
}
