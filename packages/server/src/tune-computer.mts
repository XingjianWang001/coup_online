// 强电脑的自对弈调参（ADR 0014）：(μ/μw, λ) 进化策略在归一化参数空间里找胜率最高的 Tuning，起点是 STANDARD。
// 主进程跑进化，子进程（fork 自己，每核一个）各自打牌评估一个候选。适应度是候选坐在各评测场里相对 STANDARD 的胜率提升。
// 用法：pnpm --filter @coup/server tune；环境变量 GENS 代数（默认 60）、GAMES 每个候选每场的局数（默认 600）、FROM=strong 从现有 STRONG 接着调、SIGMA 起始步长（默认 0.15）。
// TARGET=deductive 调推理电脑（ADR 0023）：从现有 DEDUCTIVE 接着调，换一套参数空间和评测场，结果抄进 DEDUCTIVE。
// 它先保做派（MANNER 的区间）再求胜率。12 核上 GENS=30 GAMES=300 约一小时；GENS=0 只评测现有的 DEDUCTIVE。REPORT=1 不调参，只打印做派的统计。
// 24 核上 GENS=80 GAMES=800 约 20 分钟。最后打印的 JSON 抄进 computer.ts 的 STRONG，再跑 computer.test.ts 的胜率检查
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { createGame, ACTION_CLAIM, ASSASSINATE_COST, BLOCK_ROLES, COUP_COST, type ActionType, type GameEvent, type GameState, type Role } from '@coup/engine';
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
// 推理电脑用推测手牌代替的几项不调；选目标的打分也一起调。随机的下界不到 0，免得目标猜得准。
// BLUFF_PRIOR 的下界按它自己的做派定：诈唬占全部声称两三成时，没有某角色却声称它的可能约是有它时的 0.2 倍。
// 不设下界会调到 0.06：对进阶电脑那样老实的对手最划算，可是装出来的阻挡就再也没人质疑
const UNUSED = ['GUARDED', 'CONTRADICTION', 'PROVEN_FLOOR', 'DOUBT_BASE', 'DOUBT_SLOPE', 'NEW_BLUFF'];
const DEDUCING = process.env.TARGET === 'deductive';
const SPACE: Param[] = !DEDUCING ? RULES : [
  ...RULES.filter(([p]) => !UNUSED.includes(p)), ['NEW_BLUFF', 0.05, 1],
  ['TARGET.cards', -4, 6], ['TARGET.coins', 0, 2], ['TARGET.armed', 0, 5], ['TARGET.roles', 0, 3], ['TARGET.kills', 0, 4], ['TARGET.noise', 1, 5],
  ['BLUFF_PRIOR', 0.2, 1], ['DOUBT_BAR', 0.4, 1], ['DOUBT_WIDTH', 0.03, 0.3], ['DYING_BAR', 0.2, 0.9], ['BLOCK_FEAR', 0, 10],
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
type Kind = 'hero' | 'standard' | 'credulous' | 'spammer' | 'honest' | 'strong' | 'rival' | 'human' | 'caller';
// 几种对手的改写作用在电脑的决定上
function seatIntent(kind: Kind, g: GameState, id: string, ev: GameEvent[], seat: ComputerSeat): ComputerIntent | null {
  const i = decideForSeat(g, id, ev, seat);
  if (kind === 'credulous' && i?.type === 'challenge') return { type: 'passChallenge' };
  if (kind === 'spammer' && i?.type === 'chooseAction' && g.players.find((p) => p.id === id)!.coins < COUP_COST) return { type: 'chooseAction', action: 'tax' };
  if (kind === 'caller' && i?.type === 'passChallenge' && Math.random() < 0.3) return { type: 'challenge' };
  if (kind === 'human' && i) return humanIntent(g, id, ev, i);
  return i;
}
// 照真人反馈里赢下 5 个电脑的打法（ADR 0023）：认定电脑不质疑、也不撒谎。
// 前两回合不论手里有什么都收税，第三回合起交换，找女伯爵和刺客；有真刺客就暗杀没声称过女伯爵的人，顺便不攒金币，免得被集火；
// 够政变先打残血；残局用真队长偷最有钱的人，不让他攒够政变。冲着自己来的偷窃、暗杀一律声称能挡，别人的声称一律放过
const KEEP: Role[] = ['contessa', 'assassin', 'captain', 'duke', 'ambassador'];
function humanIntent(g: GameState, id: string, ev: GameEvent[], i: ComputerIntent): ComputerIntent {
  const me = g.players.find((p) => p.id === id)!;
  const has = (role: Role) => me.hand.some((c) => c.role === role);
  if (i.type === 'challenge') return { type: 'passChallenge' };
  if (i.type === 'passBlock' && g.pending!.targetId === id) {
    const roles = BLOCK_ROLES[g.pending!.type];
    return { type: 'block', role: roles.find(has) ?? roles.at(-1)! };
  }
  if (i.type === 'resolveExchange') {
    // 各留一张最要紧的，同角色的第二张排到最后
    const ranked = me.hand.map((c, n) => ({ c, rank: KEEP.indexOf(c.role) + (me.hand.findIndex((d) => d.role === c.role) < n ? KEEP.length : 0) }));
    return { type: 'resolveExchange', keepIds: ranked.sort((a, b) => a.rank - b.rank).slice(0, i.keepIds.length).map(({ c }) => c.id) };
  }
  if (i.type !== 'chooseAction') return i;
  const rivals = g.players.filter((p) => p.alive && p.id !== id).sort((a, b) => b.coins - a.coins);
  const act = (action: ActionType, target?: { id: string }): ComputerIntent => ({ type: 'chooseAction', action, targetId: target?.id });
  if (me.coins >= COUP_COST) return act('coup', rivals.find((p) => p.hand.length === 1) ?? rivals[0]);
  const turns = ev.filter((e) => e.type === 'actionChosen' && e.actorId === id).length;
  if (turns < 2) return act('tax');
  if (turns === 2 || (turns % 2 === 0 && !has('contessa') && !has('assassin'))) return act('exchange');
  const open = rivals.filter((p) => !ev.some((e) => e.type === 'blocked' && e.blockerId === p.id && e.role === 'contessa'));
  const soft = open.find((p) => p.hand.length === 2) ?? open[0];
  if (me.coins >= ASSASSINATE_COST && has('assassin') && soft) return act('assassinate', soft);
  if (rivals.length <= 2 && has('captain') && rivals[0].coins > 0) return act('steal', rivals[0]);
  return act('tax');
}
const HONEST: Temperament = { bluff: 0, suspicion: 0, aggression: 0.5 };
// 返回 p0 的胜率。rival 是上一版的 hero。watch：每个决定落到牌局上之前看一眼，统计用
type Watch = (g: GameState, seat: number, intent: ComputerIntent, events: GameEvent[]) => void;
function arena(kinds: Kind[], games: number, tuning: Tuning, rival: Tuning, watch?: Watch): number {
  const ids = kinds.map((_, i) => `p${i}`);
  let wins = 0;
  for (let k = 0; k < games; k++) {
    const g = createGame(ids.map((id) => ({ id, name: id })), { startingPlayerId: ids[k % ids.length] });
    const seats = kinds.map((kind): ComputerSeat => {
      const seatTuning = { hero: tuning, rival, strong: STRONG, human: STRONG, caller: STRONG }[kind as string] ?? STANDARD;
      return { temperament: kind === 'honest' ? HONEST : drawTemperament(Math.random, seatTuning), tuning: seatTuning, random: Math.random, returned: [] };
    });
    const events: GameEvent[] = [];
    let steps = 0;
    while (g.phase !== 'gameOver' && steps++ < 3000) {
      if (!watch && !g.players[0].alive) break; // p0 出局，胜负已定；统计做派时打完
      // 随机挨个问，第一个有事要决定的人出手：等于在要决定的人里均匀抽一个，不必每步问遍全桌
      const order = ids.map((_, i) => i);
      for (;;) {
        const i = order.splice(Math.floor(Math.random() * order.length), 1)[0];
        const it = seatIntent(kinds[i], g, ids[i], events, seats[i]);
        if (!it) continue;
        watch?.(g, i, it, events);
        events.push(...moveForSeat(g, ids[i], events, it, seats[i].returned));
        break;
      }
    }
    if (g.winnerId === 'p0') wins++;
  }
  return wins / games;
}
// 评测场：[名字, 座位, 权重]。权重为正的场 hero 坐 p0，求胜；权重为 0 的场要守：p0 是照某种规律打的对手，其余都是 hero，
// 它的胜率不该高过平均（1 / 人数）
type Field = [string, Kind[], number];
const versus = (kind: Kind, seats: number): Kind[] => [kind, ...Array<Kind>(seats - 1).fill('hero')];
// 推理电脑（ADR 0023）：human 吃准电脑不质疑、不撒谎，spammer 回回收税；caller 见声称就质疑，罚的是乱诈唬；
// honest 从不诈唬，罚的是乱质疑；rival 是会推测手牌的上一版自己
const DEDUCTIVE_FIELDS: Field[] = [
  ['6p vs strong', ['hero', 'strong', 'strong', 'strong', 'strong', 'strong'], 1],
  ['4p vs strong', ['hero', 'strong', 'strong', 'strong'], 1],
  ['2p vs strong', ['hero', 'strong'], 1],
  ['4p vs rivals', ['hero', 'rival', 'rival', 'rival'], 1],
  ['4p vs standard', ['hero', 'standard', 'standard', 'standard'], 1],
  ['6p human', versus('human', 6), 0],
  ['6p spammer', versus('spammer', 6), 0],
  ['6p caller', versus('caller', 6), 0],
  ['6p honest', versus('honest', 6), 0],
];
const FIELDS: Field[] = DEDUCING ? DEDUCTIVE_FIELDS : [
  ['4p vs standard', ['hero', 'standard', 'standard', 'standard'], 1],
  ['2p vs standard', ['hero', 'standard'], 1],
  ['4p vs mixed exploiters', ['hero', 'credulous', 'spammer', 'standard'], 1],
  ['3p vs honest+standard', ['hero', 'honest', 'standard'], 1],
  ['6p vs standard', ['hero', 'standard', 'standard', 'standard', 'standard', 'standard'], 1],
];

// ---------- 统计 ----------
// 做派：hero 自对弈时，全部角色声称（行动和阻挡）里诈唬占多少、被质疑的占多少，算法同 computer.test.ts 里普通电脑的自对弈检查；
// 再加偷窃和外援被挡下后，行动的人自己质疑的占多少（暗杀被挡本来就多半质疑，不算在里面）
function manner(seats: number, games: number, tuning: Tuning): number[] {
  let [claims, bluffs, challenges, stopped, fought] = [0, 0, 0, 0, 0];
  arena(versus('hero', seats), games, tuning, tuning, (g, seat, it) => {
    const role = it.type === 'chooseAction' ? ACTION_CLAIM[it.action] : it.type === 'block' ? it.role : null;
    if (role) claims++;
    if (role && !g.players[seat].hand.some((c) => c.role === role)) bluffs++;
    if (it.type === 'challenge') challenges++;
    if (g.pending?.type === 'assassinate') return;
    if (it.type === 'block') stopped++;
    if (it.type === 'challenge' && g.challengeSubject === 'block' && g.players[seat].id === g.pending!.actorId) fought++;
  });
  return [bluffs / claims, challenges / claims, fought / stopped];
}
// 推理电脑的做派要落在这些区间里（ADR 0023）：诈唬和质疑都得够多，别人才摸不准；[人数, 诈唬、质疑、被挡后质疑各自的下限和上限]
const MANNER: [number, ...[number, number][]][] = [
  [4, [0.23, 0.37], [0.12, 0.23], [0.3, 0.45]],
  [6, [0.23, 0.37], [0.08, 0.23], [0.3, 0.45]],
];
// REPORT=1：不调参，只打牌，打印 hero 的做派：行动声称和阻挡里诈唬各占多少、p0 的声称有多少被质疑、
// 每人行动两回合后 hero 的暗牌有多少已被自己的声称说出来、政变和暗杀有多少冲着牌最多（一样多看金币）的人去、
// hero 的行动被挡下后他自己和旁人各质疑多少。ADR 0023 的数字从这里来
function report(name: string, kinds: Kind[], games: number, tuning: Tuning) {
  const n = { claims: 0, bluffs: 0, blocks: 0, fakes: 0, asked: 0, challenged: 0, hidden: 0, told: 0, strikes: 0, atLeader: 0 };
  // hero 的行动被挡下几次、他自己质疑几次、旁人质疑几次，按行动分
  const stopped: Record<string, [number, number, number]> = { foreignAid: [0, 0, 0], steal: [0, 0, 0], assassinate: [0, 0, 0] };
  let game: GameState | undefined;
  let measured = false;
  const wins = arena(kinds, games, tuning, tuning, (g, seat, it, ev) => {
    if (g !== game) [game, measured] = [g, false];
    const has = (role: Role) => g.players[seat].hand.some((c) => c.role === role);
    const role = it.type === 'chooseAction' ? ACTION_CLAIM[it.action] : it.type === 'block' ? it.role : null;
    if (role && seat === 0) n.asked++;
    const actor = g.pending && g.players.findIndex((p) => p.id === g.pending!.actorId);
    if (it.type === 'block' && kinds[actor!] === 'hero') stopped[g.pending!.type][0]++;
    if (it.type === 'challenge' && g.challengeSubject === 'block' && kinds[actor!] === 'hero') stopped[g.pending!.type][seat === actor ? 1 : 2]++;
    if (it.type === 'challenge' && (g.challengeSubject === 'action' ? g.pending!.actorId : g.pending!.blockById) === 'p0') n.challenged++;
    if (role && kinds[seat] === 'hero') {
      const [all, false_] = it.type === 'block' ? (['blocks', 'fakes'] as const) : (['claims', 'bluffs'] as const);
      n[all]++;
      if (!has(role)) n[false_]++;
    }
    if (kinds[seat] === 'hero' && it.type === 'chooseAction' && (it.action === 'coup' || it.action === 'assassinate')) {
      const lead = (p: GameState['players'][number]) => p.hand.length * 100 + p.coins;
      const rivals = g.players.filter((p, i) => p.alive && i !== seat);
      n.strikes++;
      if (rivals.length > 1 && lead(g.players.find((p) => p.id === it.targetId)!) === Math.max(...rivals.map(lead))) n.atLeader++;
      if (rivals.length === 1) n.strikes--;
    }
    if (!measured && ev.filter((e) => e.type === 'actionChosen').length >= 2 * kinds.length) {
      measured = true;
      g.players.forEach((p, i) => {
        if (kinds[i] !== 'hero') return;
        const said = new Set(ev.flatMap((e) => (e.type === 'actionChosen' && e.actorId === p.id ? [e.claimedRole] : e.type === 'blocked' && e.blockerId === p.id ? [e.role] : [])));
        n.hidden += p.hand.length;
        n.told += p.hand.filter((c) => said.has(c.role)).length;
      });
    }
  });
  const pct = (a: number, b: number) => `${((100 * a) / (b || 1)).toFixed(1)}%`;
  console.log(`${name}: p0 胜率 ${pct(wins, 1)} | 行动声称里诈唬 ${pct(n.bluffs, n.claims)} | 阻挡里诈唬 ${pct(n.fakes, n.blocks)} | p0 的声称被质疑 ${pct(n.challenged, n.asked)} | 两回合后暗牌被自己说出 ${pct(n.told, n.hidden)} | 政变和暗杀打领先者 ${pct(n.atLeader, n.strikes)} | 行动被挡后自己质疑（旁人质疑）${Object.entries(stopped).map(([action, [all, own, others]]) => ` ${action} ${pct(own, all)}（${pct(others, all)}）`).join('')}`);
}

// ---------- 子进程 ----------
if (process.env.TUNE_WORKER) {
  process.on('message', ({ id, x, y, games, fields }: { id: number; x: number[]; y: number[]; games: number; fields: number[] }) => {
    const tuning = decode(x);
    const rates = fields.map((f) => arena(FIELDS[f][1], games, tuning, decode(y)));
    // 推理电脑：各场胜率后面跟着做派
    if (DEDUCING) rates.push(...MANNER.flatMap(([seats]) => manner(seats, games, tuning)));
    process.send!({ id, rates });
  });
} else if (process.env.REPORT) {
  const games = Number(process.env.GAMES ?? 2000);
  const hero = DEDUCING ? DEDUCTIVE : process.env.FROM === 'strong' ? STRONG : STANDARD;
  report('6 个 hero', versus('hero', 6), games, hero);
  report('4 个 hero', versus('hero', 4), games, hero);
  for (const [name, kinds, weight] of DEDUCTIVE_FIELDS) if (!weight) report(name, kinds, games, hero);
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
    return parts[0].map((_, f) => parts.reduce((s, p) => s + p[f], 0) / chunks);
  }

  let rival = encode(START);
  const base = await evaluate(encode(DEDUCING ? DEDUCTIVE : STANDARD), 4000, N);
  console.log(`baseline (${DEDUCING ? 'DEDUCTIVE' : 'STANDARD'} as hero):`, FIELDS.map(([n], i) => `${n} ${base[i].toFixed(3)}`).join(' | '), base.slice(FIELDS.length).map((v) => v.toFixed(3)).join(' '));
  // 适应度：求胜的各场相对基线的提升按权重取平均，再加最差那场的一半，免得牺牲某一场；
  // 要守的场里 p0 的胜率高过平均多少扣多少；做派出了区间重罚，胜率再高也不要
  const fitness = (r: number[]) => {
    const won = FIELDS.flatMap(([, , weight], i) => (weight ? [{ weight, gain: (r[i] - base[i]) / base[i] }] : []));
    const leaked = FIELDS.reduce((sum, [, kinds, weight], i) => sum + (weight ? 0 : Math.max(0, r[i] * kinds.length - 1)), 0);
    const outside = (v: number, [low, high]: [number, number]) => Math.max(0, low - v, v - high);
    const astray = DEDUCING ? MANNER.flatMap(([, ...bands]) => bands).reduce((sum, band, i) => sum + outside(r[FIELDS.length + i], band), 0) : 0;
    return won.reduce((sum, f) => sum + f.weight * f.gain, 0) / won.reduce((sum, f) => sum + f.weight, 0) + 0.5 * Math.min(...won.map((f) => f.gain)) - leaked - 10 * astray;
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
      console.log(`gen ${gen + 1} sigma ${sigma.toFixed(3)} mean:`, r.map((v) => v.toFixed(3)).join(' '), 'fit', fitness(r).toFixed(3));
      rival = mean; // 上一版自己跟着变强
    }
  }
  const final = await evaluate(mean, 12000, N);
  console.log('FINAL mean:', FIELDS.map(([n], i) => `${n} ${final[i].toFixed(3)} (base ${base[i].toFixed(3)})`).join(' | '), final.slice(FIELDS.length).map((v) => v.toFixed(3)).join(' '));
  console.log(JSON.stringify(decode(mean)));
  for (const wk of workers) wk.kill();
}
