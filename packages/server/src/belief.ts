import { ROLE_COPIES, ROLE_ORDER, type ActionType, type PublicPlayerView, type Role } from '@coup/engine';

// 推测手牌（CONTEXT.md）：推理电脑从公开事件估算每位对手拿着每种角色的概率。证据由 recall 按发生的先后记下
export type Evidence = { id: string } & (
  | { kind: 'claim'; role: Role; repeat: boolean; block?: ActionType; forced?: boolean } // 声称；repeat：这个角色本来就声称着；block：是在阻挡哪个行动；forced：不这么说就输
  | { kind: 'plain' } // 选了收入或外援：有公爵的人多半会收税
  | { kind: 'noBlock'; roles: readonly Role[]; action: ActionType } // 有资格阻挡却没挡
  | { kind: 'absent'; role: Role } // 被抓到诈唬：没有它
  | { kind: 'proven'; role: Role } // 对质证明有它，随即换成牌堆里的一张
  | { kind: 'lost'; role: Role }
  | { kind: 'exchanged' }
);

// 手里有角色时仍会这么做的可能，相对手里没有时。没挡的各行动：外援常有人藏着公爵，偷窃、暗杀冲着自己来，有牌不挡很少见
const PLAIN = 0.5;
const NO_BLOCK: Partial<Record<ActionType, number>> = { foreignAid: 0.5, steal: 0.15, assassinate: 0.05 };
const ROUNDS = 3; // 各人的推测互相牵制（一个角色只有 3 张），来回算几遍就稳定

const K = ROLE_ORDER.length;
const at = (role: Role) => ROLE_ORDER.indexOf(role);

// 每位对手拿着某角色（至少一张）的概率。unseen：每种角色还有几张不知去向，按 ROLE_ORDER 排。
// bluffRate：这个人没有某角色却声称它的可能，相对有它时
export function inferHands(
  evidence: readonly Evidence[],
  rivals: readonly PublicPlayerView[],
  unseen: readonly number[],
  bluffRate: (id: string) => number,
): (id: string, role: Role) => number {
  // 每位对手各种手牌的似然：两张暗牌是 K×K 的有序对，一张是 K 个。先不管牌还剩几张，最后再乘
  const hands = new Map<string, number[]>();
  const weigh = (id: string, role: Role, has: number, hasNot: number) => {
    const hand = hands.get(id)!;
    const r = at(role);
    for (let i = 0; i < hand.length; i++) hand[i] *= i % K === r || (hand.length > K && Math.floor(i / K) === r) ? has : hasNot;
  };
  for (const p of rivals) hands.set(p.id, Array(K * K).fill(1));
  for (const e of evidence) {
    const hand = hands.get(e.id);
    if (!hand) continue;
    const pair = hand.length > K;
    switch (e.kind) {
      case 'claim': {
        if (e.forced) break; // 有没有都会这么说，说明不了什么。算进去的话两个人能互相偷个没完，越偷越可信
        // 接着演声称过的角色几乎不算新证据；挡暗杀的女伯爵常是不挡就出局时装的，信一半
        const rate = Math.min(1, bluffRate(e.id));
        weigh(e.id, e.role, 1, e.repeat ? 0.9 : e.block === 'assassinate' ? Math.sqrt(rate) : rate);
        break;
      }
      case 'plain':
        weigh(e.id, 'duke', PLAIN, 1);
        break;
      case 'noBlock':
        for (const role of e.roles) weigh(e.id, role, NO_BLOCK[e.action] ?? 1, 1);
        break;
      case 'absent':
        weigh(e.id, e.role, 1e-6, 1);
        break;
      case 'proven': {
        const r = at(e.role);
        hands.set(e.id, pair ? hand.map((_, i) => hand[r * K + (i % K)] + hand[r * K + Math.floor(i / K)]) : Array(K).fill(1));
        break;
      }
      case 'lost':
        if (pair) hands.set(e.id, hand.slice(at(e.role) * K, (at(e.role) + 1) * K));
        break;
      case 'exchanged':
        hand.fill(1);
        break;
    }
  }
  // 乘上各角色还可能剩几张。别人多半拿着的先扣掉：几个人都声称公爵时，各自的可信度都降下来
  const expected = new Map(rivals.map((p) => [p.id, Array<number>(K).fill(0)]));
  const holds = new Map(rivals.map((p) => [p.id, Array<number>(K).fill(0)]));
  for (let round = 0; round < ROUNDS; round++) {
    for (const { id } of rivals) {
      const left = unseen.map((n, r) => Math.max(n > 0 ? 0.05 : 0, n - rivals.reduce((sum, q) => sum + (q.id === id ? 0 : expected.get(q.id)![r]), 0)));
      const hand = hands.get(id)!;
      const count = Array<number>(K).fill(0);
      const has = Array<number>(K).fill(0);
      let total = 0;
      hand.forEach((likelihood, i) => {
        const b = i % K;
        const a = hand.length > K ? Math.floor(i / K) : -1;
        const w = likelihood * left[b] * (a < 0 ? 1 : a === b ? (left[a] * Math.max(0, unseen[a] - 1)) / Math.max(1, unseen[a]) : left[a]);
        total += w;
        count[b] += w;
        has[b] += w;
        if (a >= 0) count[a] += w;
        if (a >= 0 && a !== b) has[a] += w;
      });
      if (!total) continue;
      expected.set(id, count.map((c) => c / total));
      holds.set(id, has.map((h) => h / total));
    }
  }
  return (id, role) => holds.get(id)?.[at(role)] ?? 0;
}

export const unseenRoles = (known: (role: Role) => number) => ROLE_ORDER.map((role) => Math.max(0, ROLE_COPIES - known(role)));
