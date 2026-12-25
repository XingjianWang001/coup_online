import { MAX_PLAYERS, MAX_WATCHERS, type ClaudeLobby, type ClaudeStatus } from '@coup/shared';
import { ClientError } from './errors.ts';
import type { Room, RoomPlayer } from './room.ts';

const SEATS = MAX_PLAYERS - 1;

// 专房只保留上一局入座账号用于轮换与判断换桌。公开状态里只出现本房临时 ID。
export class ClaudeRoom {
  private previous: string[] = [];
  private waiting: string[] = [];
  private completed = 0;
  early = false;
  private interrupted = false;
  private cooldownUntil = 0;
  private hostUntil = 0;
  private timer?: ReturnType<typeof setTimeout>;
  generation = 0;
  reason = '未连接';
  readonly ai: RoomPlayer;

  constructor(private room: Room, private publish: () => void, private toLobby: () => void) {
    this.ai = room.seatAi('Claude', 'Sonnet 5.6', 'claude');
    this.ai.connected = false;
  }

  get online() { return this.ai.connected && !this.reason; }

  private get people() {
    return [...this.room.players.values()].filter(p => !p.model && !p.isComputer);
  }

  status(): ClaudeStatus {
    const { game } = this.room;
    const people = this.people;
    return {
      playing: !!game && game.phase !== 'gameOver',
      full: game ? people.filter(p => this.room.isSpectator(p.id)).length >= MAX_WATCHERS : people.length >= SEATS + MAX_WATCHERS,
      cooldownUntil: this.cooldownUntil,
    };
  }

  view(): ClaudeLobby {
    return {
      online: this.online,
      queue: this.candidates().filter(p => p.watching).map(p => p.id),
      cooldownUntil: this.cooldownUntil,
      hostUntil: this.hostUntil,
      ...(this.early && { early: true }),
    };
  }

  private candidates() {
    const byId = this.room.players;
    const rank = (p: RoomPlayer) => this.previous.indexOf(p.toyOpenId!);
    // 未参加上局的排在最前，同一优先级保持申请顺序。上局房主在 previous 末尾。
    return this.waiting.map(id => byId.get(id)).filter((p): p is RoomPlayer => !!p?.connected)
      .sort((a, b) => rank(a) - rank(b));
  }

  watch(p: RoomPlayer, watching: boolean) {
    if (this.room.game && !this.room.isSpectator(p.id)) throw new ClientError({ code: 'illegalIntent' });
    if (watching) {
      if (!p.watching && this.people.filter(q => q.watching).length >= MAX_WATCHERS && !this.view().queue.length)
        throw new ClientError({ code: 'roomFull', params: { maximum: MAX_WATCHERS } });
      this.waiting = this.waiting.filter(id => id !== p.id);
    } else if (!this.waiting.includes(p.id)) this.waiting.push(p.id);
    this.refresh();
  }

  // 只有冷却归零才按最终报名表交接。调整电脑、别人进出都不能给房主续时。
  refresh() {
    const room = this.room;
    this.waiting = this.waiting.filter(id => room.players.has(id));
    if (room.game) return;
    const candidates = this.candidates();
    const seated = candidates.slice(0, SEATS);
    for (const p of this.people) p.watching = !seated.includes(p);
    const computers = [...room.players.values()].filter(p => p.isComputer);
    for (const p of computers.slice(SEATS - seated.length)) room.players.delete(p.id);
    const host = room.players.get(room.hostId);
    if (this.cooldownUntil && host?.connected) return;
    if (!this.online || !seated.length) {
      clearTimeout(this.timer);
      this.hostUntil = 0;
      room.hostId = seated[0]?.id ?? '';
      return;
    }
    if (!host || !seated.includes(host) || !this.hostUntil) {
      room.hostId = seated[0].id;
      if (!this.cooldownUntil) this.arm();
    }
  }

  private arm() {
    clearTimeout(this.timer);
    this.hostUntil = Date.now() + 30_000;
    this.timer = setTimeout(() => {
      const seated = this.candidates().slice(0, SEATS);
      const index = seated.findIndex(p => p.id === this.room.hostId);
      if (seated.length > 1) {
        this.room.hostId = seated[(index + 1) % seated.length].id;
        this.arm();
      } else this.hostUntil = 0;
      this.publish();
    }, 30_000);
  }

  checkStart(id: string) {
    if (!this.online) throw new ClientError({ code: 'claudeOffline' });
    const host = this.room.players.get(id);
    if (this.cooldownUntil || !host?.connected || host.watching || !host.toyOpenId) throw new ClientError({ code: 'illegalIntent' });
  }

  start() {
    clearTimeout(this.timer);
    this.hostUntil = 0;
    const seated = this.candidates().slice(0, SEATS);
    const i = seated.findIndex(p => p.id === this.room.hostId);
    const accounts = [...seated.slice(i + 1), ...seated.slice(0, i + 1)].map(p => p.toyOpenId!);
    if (!accounts.some(a => this.previous.includes(a))) this.reset();
    this.previous = accounts;
    this.interrupted = false;
    this.waiting = this.waiting.filter(id => !seated.some(p => p.id === id));
    this.waiting.push(...seated.map(p => p.id));
  }

  reset() {
    this.completed = 0;
    this.interrupted = true;
    this.generation++;
  }

  finish(early: boolean) {
    if (this.cooldownUntil) return;
    this.early = early;
    if (early || this.interrupted || ++this.completed === 3) this.reset();
    this.cooldownUntil = Date.now() + 20_000;
    setTimeout(() => {
      this.early = false;
      if (this.room.game) this.toLobby();
      this.refresh();
      this.publish();
    }, 6_000);
    setTimeout(() => {
      this.cooldownUntil = 0;
      this.refresh();
      this.publish();
    }, 20_000);
  }
}
