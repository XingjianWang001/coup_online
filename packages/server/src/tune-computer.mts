// 强电脑的自对弈调参（ADR 0014）：(μ/μw, λ) 进化策略在归一化参数空间里找胜率最高的 Tuning，起点是 STANDARD。
// 主进程跑进化，子进程（fork 自己，每核一个）各自打牌评估一个候选。适应度是候选坐在各评测场里相对 STANDARD 的胜率提升。
// 用法：pnpm --filter @coup/server tune；环境变量 GENS 代数（默认 60）、GAMES 每个候选每场的局数（默认 600）、FROM=strong 从现有 STRONG 接着调、SIGMA 起始步长（默认 0.15）。
// TARGET=deductive 调推理电脑（ADR 0023）：从现有 DEDUCTIVE 接着调，换一套参数空间和评测场，结果抄进 DEDUCTIVE。
// 24 核上 GENS=80 GAMES=800 约 20 分钟。最后打印的 JSON 抄进 computer.ts 的 STRONG，再跑 computer.test.ts 的胜率检查
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { createGame, ASSASSINATE_COST, COUP_COST, type GameEvent, type GameState } from '@coup/engine';
import { DEDUCTIVE, STANDARD, STRONG, decideForSeat, drawTemperament, moveForSeat, type ComputerIntent, type ComputerSeat, type Temperament, type Tuning } from './computer.ts';

// ---------- 参数空间 ----------
// [路径, 下界, 上界, 整数?]
type Param = [string, number, number, boolean?];
const RULES: Param[] = [
  ['WORTH.duke', 0, 8], ['WORTH.captain', 0, 8], ['WORTH.assassin', 0, 8], ['WORTH.contessa', 0, 8], ['WORTH.ambassador', 0, 8],
  ['THREAT', 0, 4], ['HARM.foreignAid', 0, 3], ['HARM.steal', 0, 3], ['HARM.assassinate', 0, 4],
  ['BYSTANDER', 0, 1], ['GRATITUDE', 0, 2], ['ALLY', 0, 5], ['RECIPROCITY', 0, 1],
  ['NEW_BLUFF', 0, 1], ['FAKE_BLOCK.foreignAid', 0, 1], ['FAKE_BLOCK.steal', 0, 1], ['FAKE_BLOCK.assassinate', 0, 1],
  ['REPEAT_BLUFF', 0, 4], ['STORY_ROLES', 2, 5, true], ['COUP_EAGERNESS', 0, 1], ['GUARDED', 0, 1], ['SLOWPLAY', 0, 1],
  ['CONTRADICTION', 1, 10], ['PROVEN_FLOOR', 0, 1], ['STRUGGLE', 0, 6], ['COUP_HARM', 0, 4], ['RESTRAINT', 0, 1],
  ['ACTION_WEIGHT.income', 0, 8], ['ACTION_WEIGHT.foreignAid', 0, 8], ['ACTION_WEIGHT.tax', 0, 10], ['ACTION_WEIGHT.steal', 0, 8],
  ['ACTION_WEIGHT.assassinate', 0, 8], ['ACTION_WEIGHT.exchange', 0, 8], ['AGGRESSION_WEIGHT.steal', 0, 8], ['AGGRESSION_WEIGHT.assassinate', 0, 8],
  ['DOUBT_BASE', 0, 0.3], ['DOUBT_SLOPE', 0, 0.3], ['DOUBT_CAP', 0.3, 1], ['DECK_MEMORY', 0, 2],
  ['TEMPERAMENT.bluff.0', 0, 1], ['TEMPERAMENT.bluff.1', 0, 1], ['TEMPERAMENT.suspicion.0', 0, 1], ['TEMPERAMENT.suspicion.1', 0, 1],
  ['TEMPERAMENT.aggression.0', 0, 1], ['TEMPERAMENT.aggression.1', 0, 1],
];
// 推理电脑用推测手牌代替的几项不调；选目标的打分也一起调。随机的下界不到 0，免得目标猜得准
const UNUSED = ['GUARDED', 'CONTRADICTION', 'PROVEN_FLOOR', 'DOUBT_BASE', 'DOUBT_SLOPE', 'NEW_BLUFF'];
const DEDUCING = process.env.TARGET === 'deductive';
const SPACE: Param[] = !DEDUCING ? RULES : [
  ...RULES.filter(([p]) => !UNUSED.includes(p)), ['NEW_BLUFF', 0.05, 1],
  ['TARGET.cards', -4, 6], ['TARGET.coins', 0, 2], ['TARGET.armed', 0, 5], ['TARGET.roles', 0, 3], ['TARGET.noise', 1, 5],
  ['BLUFF_PRIOR', 0.1, 0.6], ['DOUBT_BAR', 0.4, 1], ['DYING_BAR', 0.2, 0.9], ['BLOCK_FEAR', 0, 10],
];
const START = DEDUCING ? DEDUCTIVE : process.env.FROM === 'strong' ? STRONG : STANDARD;
const get = (o: any, path: string) => path.split('.').reduce((a, k) => a[k], o);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function encode(t: Tuning): number[] {
  return SPACE.map(([p, lo, hi]) => clamp((get(t, p) - lo) / (hi - lo)));
}
function decode(x: number[]): Tuning {
  const t: any = structuredClone(DEDUCING ? DEDUCTIVE : STANDARD);
  SPACE.forEach(([p, lo, hi, int], i) => {
    const keys = p.split('.');
    const last = keys.pop()!;
    let v = lo + clamp(x[i]) * (hi - lo);
    if (int) v = Math.round(v);
    keys.reduce((a, k) => a[k], t)[last] = v;
  });
  for (const k of ['bluff', 'suspicion', 'aggression']) t.TEMPERAMENT[k] = [...t.TEMPERAMENT[k]].sort((a: number, b: number) => a - b);
  return t;
}

// ---------- 打牌 ----------
type Kind = 'hero' | 'standard' | 'credulous' | 'spammer' | 'honest' | 'strong' | 'rival' | 'human';
// 几种对手的改写作用在电脑的决定上
function seatIntent(kind: Kind, g: GameState, id: string, ev: GameEvent[], seat: ComputerSeat): ComputerIntent | null {
  const i = decideForSeat(g, id, ev, seat);
  if (kind === 'credulous' && i?.type === 'challenge') return { type: 'passChallenge' };
  if (kind === 'spammer' && i?.type === 'chooseAction' && g.players.find((p) => p.id === id)!.coins < COUP_COST) return { type: 'chooseAction', action: 'tax' };
  if (kind === 'human' && i?.type === 'chooseAction') return humanAction(g, id, ev) ?? i;
  return i;
}
// 模仿真人反馈里无伤获胜的打法：前两回合不论手里有什么都收税，先政变残血，用真刺客打两张牌、没露过女伯爵的人，残局用真队长偷最有钱的人
function humanAction(g: GameState, id: string, ev: GameEvent[]): ComputerIntent | null {
  const me = g.players.find((p) => p.id === id)!;
  const rivals = g.players.filter((p) => p.alive && p.id !== id).sort((a, b) => b.coins - a.coins);
  const has = (role: string) => me.hand.some((c) => c.role === role);
  if (me.coins >= COUP_COST) return { type: 'chooseAction', action: 'coup', targetId: (rivals.find((p) => p.hand.length === 1) ?? rivals[0]).id };
  if (ev.filter((e) => e.type === 'actionChosen' && e.actorId === id).length < 2) return { type: 'chooseAction', action: 'tax' };
  const soft = rivals.find((p) => p.hand.length === 2 && !ev.some((e) => e.type === 'blocked' && e.blockerId === p.id && e.role === 'contessa'));
  if (me.coins >= ASSASSINATE_COST && has('assassin') && soft) return { type: 'chooseAction', action: 'assassinate', targetId: soft.id };
  if (rivals.length <= 2 && has('captain') && rivals[0].coins > 0) return { type: 'chooseAction', action: 'steal', targetId: rivals[0].id };
  return null;
}
const HONEST: Temperament = { bluff: 0, suspicion: 0, aggression: 0.5 };
// p0 是 hero 时返回它的胜率；p0 是 human 时其余座位是 hero，返回没让它赢的比例。rival 是上一版的 hero
function arena(kinds: Kind[], games: number, tuning: Tuning, rival: Tuning): number {
  const ids = kinds.map((_, i) => `p${i}`);
  let wins = 0;
  for (let k = 0; k < games; k++) {
    const g = createGame(ids.map((id) => ({ id, name: id })), { startingPlayerId: ids[k % ids.length] });
    const seats = kinds.map((kind): ComputerSeat => {
      const seatTuning = { hero: tuning, rival, strong: STRONG, human: STRONG }[kind as string] ?? STANDARD;
      return { temperament: kind === 'honest' ? HONEST : drawTemperament(Math.random, seatTuning), tuning: seatTuning, random: Math.random, returned: [] };
    });
    const events: GameEvent[] = [];
    let steps = 0;
    while (g.phase !== 'gameOver' && steps++ < 3000) {
      if (!g.players[0].alive) break; // p0 出局，胜负已定
      // 随机挨个问，第一个有事要决定的人出手：等于在要决定的人里均匀抽一个，不必每步问遍全桌
      const order = ids.map((_, i) => i);
      for (;;) {
        const i = order.splice(Math.floor(Math.random() * order.length), 1)[0];
        const it = seatIntent(kinds[i], g, ids[i], events, seats[i]);
        if (!it) continue;
        events.push(...moveForSeat(g, ids[i], events, it, seats[i].returned));
        break;
      }
    }
    if (g.winnerId === 'p0') wins++;
  }
  return kinds[0] === 'hero' ? wins / games : 1 - wins / games;
}
// 评测场：hero 坐 p0
// 推理电脑：对进阶电脑求胜；对会推测手牌的上一版自己求胜，太老实会吃亏；对照真人打法的脚本求守
const DEDUCTIVE_FIELDS: [string, Kind[]][] = [
  ['6p vs strong', ['hero', 'strong', 'strong', 'strong', 'strong', 'strong']],
  ['4p vs strong', ['hero', 'strong', 'strong', 'strong']],
  ['2p vs strong', ['hero', 'strong']],
  ['4p vs rivals', ['hero', 'rival', 'rival', 'rival']],
  ['6p vs mixed', ['hero', 'rival', 'rival', 'human', 'spammer', 'standard']],
  ['6p holding human', ['human', 'hero', 'hero', 'hero', 'hero', 'hero']],
];
const FIELDS: [string, Kind[]][] = DEDUCING ? DEDUCTIVE_FIELDS : [
  ['4p vs standard', ['hero', 'standard', 'standard', 'standard']],
  ['2p vs standard', ['hero', 'standard']],
  ['4p vs mixed exploiters', ['hero', 'credulous', 'spammer', 'standard']],
  ['3p vs honest+standard', ['hero', 'honest', 'standard']],
  ['6p vs standard', ['hero', 'standard', 'standard', 'standard', 'standard', 'standard']],
];

// ---------- 子进程 ----------
if (process.env.TUNE_WORKER) {
  process.on('message', ({ id, x, y, games, fields }: { id: number; x: number[]; y: number[]; games: number; fields: number[] }) => {
    const tuning = decode(x);
    const rates = fields.map((f) => arena(FIELDS[f][1], games, tuning, decode(y)));
    process.send!({ id, rates });
  });
} else {
  const N = Math.max(1, cpus().length - 2);
  const workers = Array.from({ length: N }, () => fork(process.argv[1], [], { env: { ...process.env, TUNE_WORKER: '1' } }));
  const idle = [...workers];
  const waiting: (() => void)[] = [];
  let seq = 0;
  const pending = new Map<number, (r: number[]) => void>();
  for (const w of workers) w.on('message', ({ id, rates }: any) => { pending.get(id)!(rates); pending.delete(id); idle.push(w); waiting.shift()?.(); });
  // 一个评估拆成多块并行
  async function job(x: number[], games: number, fields: number[]): Promise<number[]> {
    while (!idle.length) await new Promise<void>((r) => waiting.push(r));
    const w = idle.pop()!;
    const id = seq++;
    return new Promise((r) => { pending.set(id, r); w.send({ id, x, y: rival, games, fields }); });
  }
  async function evaluate(x: number[], games: number, chunks = 1): Promise<number[]> {
    const fields = FIELDS.map((_, i) => i);
    const parts = await Promise.all(Array.from({ length: chunks }, () => job(x, Math.ceil(games / chunks), fields)));
    return fields.map((_, f) => parts.reduce((s, p) => s + p[f], 0) / chunks);
  }

  let rival = encode(START);
  const base = await evaluate(encode(DEDUCING ? DEDUCTIVE : STANDARD), 4000, N);
  console.log(`baseline (${DEDUCING ? 'DEDUCTIVE' : 'STANDARD'} as hero):`, FIELDS.map(([n], i) => `${n} ${base[i].toFixed(3)}`).join(' | '));
  // 适应度：各场相对基线的提升取平均，再加最差那场的一半，免得牺牲某一场
  const fitness = (r: number[]) => {
    const gains = r.map((v, i) => (v - base[i]) / base[i]);
    return gains.reduce((a, b) => a + b, 0) / gains.length + 0.5 * Math.min(...gains);
  };

  const D = SPACE.length;
  const lambda = N * Math.ceil(24 / N); // 核少时每代也要有足够的候选
  const mu = Math.floor(lambda / 3);
  const w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
  const wsum = w.reduce((a, b) => a + b, 0);
  let mean = encode(START);
  let sigma = Number(process.env.SIGMA ?? 0.15);
  const GENS = Number(process.env.GENS ?? 60);
  const GAMES = Number(process.env.GAMES ?? 600);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  for (let gen = 0; gen < GENS; gen++) {
    const pop = Array.from({ length: lambda }, () => mean.map((m) => clamp(m + sigma * gauss())));
    const rates = await Promise.all(pop.map((x) => job(x, GAMES, FIELDS.map((_, i) => i))));
    const ranked = pop.map((x, i) => ({ x, f: fitness(rates[i]), r: rates[i] })).sort((a, b) => b.f - a.f);
    mean = Array.from({ length: D }, (_, d) => ranked.slice(0, mu).reduce((s, c, i) => s + (w[i] / wsum) * c.x[d], 0));
    sigma = Math.max(0.03, sigma * 0.97);
    if (gen % 5 === 4 || gen === GENS - 1) {
      const r = await evaluate(mean, 1200, N);
      console.log(`gen ${gen + 1} sigma ${sigma.toFixed(3)} mean:`, FIELDS.map((_, i) => `${r[i].toFixed(3)}`).join(' '), 'fit', fitness(r).toFixed(3));
      rival = mean; // 上一版自己跟着变强
    }
  }
  const final = await evaluate(mean, 12000, N);
  console.log('FINAL mean:', FIELDS.map(([n], i) => `${n} ${final[i].toFixed(3)} (base ${base[i].toFixed(3)})`).join(' | '));
  console.log(JSON.stringify(decode(mean)));
  for (const wk of workers) wk.kill();
}
