/// <reference types="vite/client" />
import { influenceOf } from '@coup/shared';
import type { LocaleStorage, MessageKey } from './localization.ts';
import type { Session } from './session.ts';
import jazz from './music/jazz/manifest.json';
import tango from './music/tango/manifest.json';
import duelSongUrl from './easter/rain-love-dj.mp3?url';
import coinUrl from './sounds/fx-coin.mp3?url';
import dealUrl from './sounds/fx-deal.mp3?url';
import flipUrl from './sounds/fx-flip.mp3?url';

// CC0，裁剪后转单声道 MP3。金币来自 Vinrax https://opengameart.org/content/coin-drop
// 发牌和翻牌来自 Kenney https://kenney.nl/assets/casino-audio 的 card-slide-1、card-place-2
const EFFECTS = {
  coin: { url: coinUrl, gain: 0.26 },
  deal: { url: dealUrl, gain: 0.39 },
  flip: { url: flipUrl, gain: 0.55 },
};
type Effect = keyof typeof EFFECTS;

// 背景音乐（CONTEXT.md）。./music/<曲目>/ 各由 game-music-studio 的 `render.py game` 导出：各状态的增益与优先级以那里的 manifest 为准，这里不另抄。
// 一首曲目的所有分轨从同一时刻起同步循环，换状态只调各分轨的增益。
// 状态和优先级各曲目共用，以第一首的 manifest 为准（music.test.ts 核对其余曲目没有另起一套）
export type MusicState = keyof typeof jazz.states;
type Track = string; // 分轨名，各曲目自己起

// 曲目（CONTEXT.md）：键是存进本机的名字，顺序是设置里的顺序，第一首是默认
const MANIFESTS = { jazz, tango };
export type MusicPiece = keyof typeof MANIFESTS;
export const MUSIC_PIECES = Object.keys(MANIFESTS) as MusicPiece[];
export const PIECE_NAMES: Record<MusicPiece, MessageKey> = { jazz: 'musicPieceJazz', tango: 'musicPieceTango' };
const DEFAULT_PIECE = MUSIC_PIECES[0];
const STATE_NAMES = Object.keys(jazz.states) as MusicState[];

interface Manifest {
  loop_seconds: number;
  loop_start_seconds: number;
  beat_seconds: number;
  files: Record<Track, string>;
  loops: Record<Track, number>;
  states: Partial<Record<MusicState, Record<Track, number>>>;
}

// 放在 src/ 下由 Vite 打进带哈希的 assets/，服务端对 assets/ 长期缓存
const URLS = import.meta.glob<string>('./music/*/*.mp3', { eager: true, query: '?url', import: 'default' });

// 一首曲目放得出每个状态所需的全部：自己的 manifest 里没有的状态（探戈没有自己的胜利曲）连同分轨一起借默认曲目的
export interface Piece {
  loopSeconds: number;
  beat: number;
  tracks: Track[]; // 按状态用到的先后：大厅 → 牌局 → … → 胜利
  url: Record<Track, string>;
  loopStart: Record<Track, number>;
  // 自成一曲的分轨（manifest 的 loops 里有自己的循环长度，现在只有胜利曲）：不和其余分轨一起从 origin 循环。
  // 进出都不等，从下一拍起，拍子仍和主循环对齐：
  // - 进：它在那一拍从第 1 小节（crash）整个进来，其余分轨 1 s 退场，小调不在 D 大调底下多拖
  // - 出：主循环在那一拍从第 1 小节重新起，照常 1 s 进场，它照常 2 s 退场
  ownLoop: Record<Track, number>;
  states: Record<MusicState, Record<Track, number>>;
}

export function pieceData(name: MusicPiece): Piece {
  const own: Manifest = MANIFESTS[name];
  const piece: Piece = { loopSeconds: own.loop_seconds, beat: own.beat_seconds, tracks: [], url: {}, loopStart: {}, ownLoop: {}, states: {} as Piece['states'] };
  for (const state of STATE_NAMES) {
    const [from, folder]: [Manifest, MusicPiece] = own.states[state] ? [own, name] : [MANIFESTS[DEFAULT_PIECE], DEFAULT_PIECE];
    piece.states[state] = from.states[state]!;
    for (const track of Object.keys(piece.states[state])) {
      if (track in piece.url) continue;
      piece.tracks.push(track);
      piece.url[track] = URLS[`./music/${folder}/${from.files[track]}`];
      piece.loopStart[track] = from.loop_start_seconds;
      if (track in from.loops) piece.ownLoop[track] = from.loops[track];
    }
  }
  return piece;
}

// 换一套音色时互相交接的分轨：交出的一方和进来的一方一样快，免得两套叠在一起发闷。各曲目的两套音色都按这个叫法起名
const SWAPS: Track[][] = [['band_a', 'band_b'], ['trem_synth', 'trem_vpo']];
const RISE_SECONDS = 1;
const FALL_SECONDS = 2;
// 换曲目：新的一首从第 1 小节起，两首交叉淡化
const SWITCH_SECONDS = 2;

// 自己出局后音乐不再随场上变化：背景音乐放牌局结束的配器，决战曲也不响。
// 自己出局的那场对质例外，舞台收起后才换（出局的人不会再进别的对质，所以对质里有自己就是那一场）
function benched(s: Session): boolean {
  const me = s.publicState?.players.find((p) => p.id === s.playerId);
  return !!me && !me.alive && s.showdown?.challengerId !== me.id && s.showdown?.claimantId !== me.id;
}

// 几种状态同时成立时按 manifest 的 priority 取第一个。对质跟着对质舞台走：翻牌动画播完舞台收起前，音乐不先退回去
export function musicStateFor(s: Session): MusicState {
  if (benched(s)) return 'over';
  const state = s.publicState;
  const me = state?.players.find((p) => p.id === s.playerId);
  const playing = !!state && state.phase !== 'gameOver';
  // 暗杀从问询窗口起到结算完（pending 清空）；政变不算
  const assassination = playing && state.pending?.action === 'assassinate' ? state.pending : null;
  const involved = !!assassination && (assassination.actorId === s.playerId || assassination.targetId === s.playerId);
  const holds: Record<MusicState, boolean> = {
    sudden_death: !!s.showdown?.suddenDeath,
    tension: !!s.showdown || involved,
    // 这套配器（牌局 + 对质鼓点）用在自己只剩 1 点影响力时，也用在旁观一场与自己无关的暗杀时
    last_influence: playing && ((!!me?.alive && influenceOf(state, me) === 1) || !!assassination),
    game: playing,
    lobby: !state, // 入口页和大厅阶段
    victory: state?.phase === 'gameOver' && state.winnerId === s.playerId, // 只有赢家听胜利曲
    over: true,
  };
  return (jazz.priority as MusicState[]).find((k) => holds[k]) ?? 'over';
}

// 决战曲（CONTEXT.md）：场上只剩两人、都只剩 1 点影响力，到牌局结束为止；
// 决胜的是一场生死对质时，跟着它的舞台收起再停，和背景音乐换胜利曲是同一刻
export function finalDuel(s: Session): boolean {
  const state = s.publicState;
  if (!state || benched(s)) return false;
  if (state.phase === 'gameOver') return !!s.showdown?.suddenDeath;
  const alive = state.players.filter((p) => p.alive);
  return alive.length === 2 && alive.every((p) => influenceOf(state, p) === 1);
}

// 音量与静音分开存：拖到 0 只记作静音，不覆盖之前的音量，取消静音时回到原来的音量
export interface MusicSettings {
  volume: number; // 1–100
  muted: boolean;
  duelSong: boolean; // 决战曲，默认关
  effects: boolean;
  stereo: boolean;
  piece: MusicPiece;
}

const VOLUME_KEY = 'coup.musicVolume';
const MUTED_KEY = 'coup.musicMuted';
const DUEL_SONG_KEY = 'coup.duelSong';
const PIECE_KEY = 'coup.musicPiece';
const DEFAULT_SETTINGS: MusicSettings = { volume: 50, muted: false, duelSong: false, piece: DEFAULT_PIECE, effects: true, stereo: true };

export function loadMusicSettings(storage: LocaleStorage | null): MusicSettings {
  try {
    const volume = Number(storage?.getItem(VOLUME_KEY));
    return {
      volume: Number.isInteger(volume) && volume >= 1 && volume <= 100 ? volume : DEFAULT_SETTINGS.volume,
      muted: storage?.getItem(MUTED_KEY) === '1',
      duelSong: storage?.getItem(DUEL_SONG_KEY) === '1',
      effects: storage?.getItem('coup.effects') !== '0',
      stereo: storage?.getItem('coup.stereo') !== '0',
      piece: MUSIC_PIECES.find((piece) => piece === storage?.getItem(PIECE_KEY)) ?? DEFAULT_PIECE,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function persistMusicSettings(storage: LocaleStorage | null, settings: MusicSettings): void {
  try {
    storage?.setItem(VOLUME_KEY, String(settings.volume));
    storage?.setItem(MUTED_KEY, settings.muted ? '1' : '0');
    storage?.setItem(DUEL_SONG_KEY, settings.duelSong ? '1' : '0');
    storage?.setItem('coup.effects', settings.effects ? '1' : '0');
    storage?.setItem('coup.stereo', settings.stereo ? '1' : '0');
    storage?.setItem(PIECE_KEY, settings.piece);
  } catch {
    // 存不进就只在这个页面生效
  }
}

// 滑块拖到 value；startVolume 是这次拖动（或聚焦）开始时的音量，拖到 0 时留着它
export function slideVolume(startVolume: number, value: number): Pick<MusicSettings, 'volume' | 'muted'> {
  return value === 0 ? { volume: startVolume, muted: true } : { volume: value, muted: false };
}

export interface MusicEvents {
  // 选中的曲目响起
  onReady(): void;
  // 选中的曲目起头要用的分轨下载失败；playing 是仍在放的那一首，没有就是 null
  onFailed(piece: MusicPiece, playing: MusicPiece | null): void;
}

export interface Music {
  playEffect(name: Effect, playerId?: string): void;
  setState(state: MusicState): void;
  setSettings(settings: MusicSettings): void;
  setFinalDuel(on: boolean): void;
  // 选中的曲目是不是已经在放；静音时没有可等的，也算
  ready(): boolean;
  listen(events: MusicEvents): void;
}

// 一首曲目的一套分轨：载入、同步循环、按状态换配器。start 之前不出声
interface Deck {
  name: MusicPiece;
  load(): Promise<void>;
  canStart(): boolean;
  broken(): boolean;
  start(at: number, fadeSeconds: number): void;
  apply(): void;
  retire(at: number, fadeSeconds: number): void;
}

// 决战曲的母带约 -12.0 LUFS，牌局配器混出来约 -21.7 LUFS：压低约 10 dB 才一样响
const DUEL_SONG_GAIN = 0.33;
const DUEL_FADE_SECONDS = 2;

// 浏览器要等用户第一次操作页面才允许出声：在此之前 AudioContext 停在 suspended，分轨照常载入、排好，第一次点按时一起响起
export function createMusic(): Music {
  let ctx: AudioContext | null = null;
  let compressor: DynamicsCompressorNode;
  let output: GainNode;
  let presence: GainNode;
  let stems: GainNode; // 全部分轨的总线，决战曲放着时降到 0
  let duelGain: GainNode;
  let wanted: MusicState = 'lobby';
  let settings = DEFAULT_SETTINGS;
  let playing: Deck | null = null; // 正在响的曲目
  let loading: Deck | null = null; // 选中了、起头的分轨还没到的曲目
  let events: MusicEvents | null = null;

  function context(): AudioContext {
    if (ctx) return ctx;
    ctx = new AudioContext();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.ratio.value = 3;
    output = ctx.createGain();
    presence = ctx.createGain();
    stems = ctx.createGain();
    compressor.connect(stems).connect(output).connect(presence).connect(ctx.destination);
    duelGain = ctx.createGain();
    duelGain.gain.value = 0;
    duelGain.connect(output); // 母带已经压过，不再进压缩器
    output.gain.value = level();
    return ctx;
  }

  // 平方曲线：听感上每一格的变化差不多大
  const level = () => (settings.muted ? 0 : (settings.volume / 100) ** 2);

  // 不等下载，错过动作就跳过，避免补播。失败的样本下次开启声音时再试。
  const samples = new Map<Effect, AudioBuffer | null>();
  async function preload(name: Effect) {
    if (samples.has(name)) return;
    samples.set(name, null);
    try {
      const res = await fetch(EFFECTS[name].url);
      if (!res.ok) throw new Error(res.statusText);
      samples.set(name, await context().decodeAudioData(await res.arrayBuffer()));
    } catch {
      samples.delete(name);
    }
  }

  function playEffect(name: Effect, playerId?: string) {
    const buffer = samples.get(name);
    if (!buffer || !settings.effects || settings.muted || document.hidden || ctx?.state !== 'running') return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = EFFECTS[name].gain;
    source.connect(gain);
    const seat = settings.stereo && playerId
      ? document.querySelector(`[data-seat="${CSS.escape(playerId)}"]`)?.getBoundingClientRect()
      : null;
    if (seat && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      const x = (seat.left + seat.width / 2) / window.innerWidth;
      pan.pan.value = (2 * x - 1) * 0.68;
      gain.connect(pan).connect(output);
    } else gain.connect(output);
    source.start();
  }

  function createDeck(name: MusicPiece): Deck {
    const piece = pieceData(name);
    const c = context();
    const bus = c.createGain();
    bus.connect(compressor);
    const gains: Record<Track, GainNode> = {};
    for (const track of piece.tracks) {
      gains[track] = c.createGain();
      gains[track].gain.value = 0;
      gains[track].connect(bus);
    }
    const buffers: Partial<Record<Track, AudioBuffer>> = {};
    const sources: Partial<Record<Track, AudioBufferSourceNode>> = {};
    const failed = new Set<Track>();
    // 起头要用的分轨：第一个状态（大厅）的那一套。它们到了这首就能响，其余状态的随后补上
    const opening = Object.keys(piece.states[STATE_NAMES[0]]);
    const ownLoop = (t: Track) => t in piece.ownLoop;
    let origin = 0;
    let started = false;
    let retired = false;
    let current: MusicState | null = null; // 增益已经排到的状态

    // 一条一条按用到的先后载入，不并行：服务器带宽小（实测约 400 KB/s），并行时牌局要的那一条得和胜利曲等一起等到差不多全部下完
    async function load() {
      for (const track of piece.tracks) {
        if (retired) return;
        await fetchTrack(track);
      }
    }

    async function fetchTrack(track: Track) {
      try {
        const response = await fetch(piece.url[track], { priority: 'low' });
        if (!response.ok) throw new Error(String(response.status));
        const buffer = await c.decodeAudioData(await response.arrayBuffer());
        if (retired) return;
        buffers[track] = buffer;
        if (started && !ownLoop(track)) play(track);
      } catch {
        // 这一条放不了：需要它的状态维持之前的配器，其余照常
        failed.add(track);
      }
      progress(deck);
    }

    // 每个文件首尾多带了 loop_start_seconds 的循环内容，从那里起循环，解码器留下的补零碰不到接缝。
    // 同步循环的分轨在 when 放到 origin 起算的位置（origin 可以在 when 之后：主循环重新起头前载入的，正好在那时转回第 1 小节）；
    // 自成一曲的从头放。替下这一条之前的声源
    function play(track: Track, at?: number) {
      const source = c.createBufferSource();
      source.buffer = buffers[track]!;
      const loop = piece.ownLoop[track] ?? piece.loopSeconds;
      source.loop = true;
      source.loopStart = piece.loopStart[track];
      source.loopEnd = piece.loopStart[track] + loop;
      source.connect(gains[track]);
      const when = at ?? c.currentTime + 0.05;
      const position = ownLoop(track) ? 0 : (((when - origin) % loop) + loop) % loop;
      source.start(when, piece.loopStart[track] + position);
      sources[track]?.stop(when);
      sources[track] = source;
    }

    // 从下一拍起换配器：进场 1 s，退场 2 s。目标状态有分轨还没到时先维持当前配器，到了再换；
    // 刚起头还没有配器时先放开头那一套。进出胜利曲见 Piece.ownLoop
    function apply() {
      if (!started || retired) return;
      const loaded = (state: MusicState) => Object.keys(piece.states[state]).every((t) => buffers[t]);
      const target = loaded(wanted) ? wanted : current ?? STATE_NAMES[0];
      if (target === current) return;
      const to = piece.states[target];
      const from = current ? piece.states[current] : {};
      const now = c.currentTime;
      const rising = new Set(piece.tracks.filter((t) => (to[t] ?? 0) > (from[t] ?? 0)));
      const changed = piece.tracks.filter((t) => (from[t] ?? 0) !== (to[t] ?? 0));
      const leaving = current ? changed.find((t) => ownLoop(t) && !to[t]) : undefined;
      const entering = !leaving && changed.some(ownLoop);
      const at = current ? origin + Math.ceil((now + 0.02 - origin) / piece.beat) * piece.beat : Math.max(now, origin);
      if (leaving) {
        origin = at; // 主循环从这一拍重新数起：全部同步分轨在 at 回到第 1 小节
        for (const track of piece.tracks) if (!ownLoop(track) && buffers[track]) play(track, at);
        sources[leaving]?.stop(at + FALL_SECONDS);
      }
      for (const track of changed) {
        const [a, b] = [from[track] ?? 0, to[track] ?? 0];
        const g = gains[track].gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        if (ownLoop(track) && b > a) {
          play(track, at); // 从第 1 小节的强拍整个进来
          g.setValueAtTime(0, at);
          g.linearRampToValueAtTime(b, at + 0.02);
        } else {
          const handsOver = entering || SWAPS.some((pair) => pair.includes(track) && pair.some((t) => t !== track && rising.has(t)));
          g.setValueAtTime(g.value, at);
          g.linearRampToValueAtTime(b, at + (b > a || handsOver ? RISE_SECONDS : FALL_SECONDS));
        }
      }
      current = target;
    }

    const deck: Deck = {
      name,
      load,
      canStart: () => opening.every((t) => buffers[t]),
      broken: () => opening.some((t) => failed.has(t)),
      // 从第 1 小节起；接替上一首时总线随交叉淡化升上来
      start(at, fadeSeconds) {
        started = true;
        origin = at;
        if (fadeSeconds) {
          bus.gain.value = 0;
          bus.gain.setValueAtTime(0, at);
          bus.gain.linearRampToValueAtTime(1, at + fadeSeconds);
        }
        for (const track of piece.tracks) if (!ownLoop(track) && buffers[track]) play(track, at);
        apply();
      },
      apply,
      // 淡出后拆掉。解码后的分轨每条几十 MB，同时只留一首
      retire(at, fadeSeconds) {
        retired = true;
        bus.gain.cancelScheduledValues(at);
        bus.gain.setValueAtTime(bus.gain.value, at);
        bus.gain.linearRampToValueAtTime(0, at + fadeSeconds);
        for (const source of Object.values(sources)) source?.stop(at + fadeSeconds);
        setTimeout(() => {
          bus.disconnect();
          for (const track of piece.tracks) {
            delete buffers[track];
            delete sources[track];
          }
        }, (fadeSeconds + 0.5) * 1000);
      },
    };
    return deck;
  }

  // 一条分轨到了或放不了：在载入的那首起头的分轨齐了就接替正在放的；正在放的那首看看能不能换到要的状态
  function progress(deck: Deck) {
    if (deck === playing) return deck.apply();
    if (deck !== loading) return;
    const at = context().currentTime + 0.05;
    if (deck.canStart()) {
      playing?.retire(at, SWITCH_SECONDS);
      deck.start(at, playing ? SWITCH_SECONDS : 0);
      playing = deck;
      loading = null;
      events?.onReady();
    } else if (deck.broken()) {
      deck.retire(at, 0);
      loading = null;
      events?.onFailed(deck.name, playing?.name ?? null);
    }
  }

  // 选中的曲目没在放也没在载入：建一套去载入。本机静音时一条都不下，取消静音后才开始
  function choose() {
    if (playing?.name === settings.piece) {
      // 改回了正在放的那首：还在载入的另一首不要了
      loading?.retire(context().currentTime, 0);
      loading = null;
      return;
    }
    if (loading?.name === settings.piece || settings.muted) return;
    loading?.retire(context().currentTime, 0);
    loading = createDeck(settings.piece);
    void loading.load();
  }

  // 决战曲盖过背景音乐：两边 2 s 交叉淡化，每次从头放、放完循环。分轨在底下照常换状态，淡回来时已是当时该有的配器。
  // 只在开着它的时候下载；没下好之前背景音乐照常
  let inDuel = false;
  let duelBuffer: AudioBuffer | null = null;
  let duelLoading = false;
  let duelSource: AudioBufferSourceNode | null = null;
  let duelPlaying = false;

  async function loadDuelSong() {
    if (duelLoading) return;
    duelLoading = true;
    try {
      const response = await fetch(duelSongUrl, { priority: 'low' });
      if (!response.ok) return;
      duelBuffer = await context().decodeAudioData(await response.arrayBuffer());
      applyDuel();
    } catch {
      // 放不了就只放背景音乐
    }
  }

  function applyDuel() {
    const on = inDuel && settings.duelSong && !!duelBuffer;
    if (!ctx || on === duelPlaying) return;
    const now = ctx.currentTime;
    const fade = (param: AudioParam, to: number) => {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(to, now + DUEL_FADE_SECONDS);
    };
    fade(stems.gain, on ? 0 : 1);
    fade(duelGain.gain, on ? DUEL_SONG_GAIN : 0);
    if (on) {
      duelSource?.stop(now); // 上一次还在淡出的那条
      duelSource = ctx.createBufferSource();
      duelSource.buffer = duelBuffer;
      duelSource.loop = true;
      duelSource.connect(duelGain);
      duelSource.start(now);
    } else {
      duelSource?.stop(now + DUEL_FADE_SECONDS);
    }
    duelPlaying = on;
  }

  // 调音量时 50 ms 内跟上，拖得再快也没有咔嗒声
  function applySettings() {
    if (!ctx) return;
    output.gain.cancelScheduledValues(ctx.currentTime);
    output.gain.setTargetAtTime(level(), ctx.currentTime, 0.015);
  }

  // 用户激活只认这几种事件（触屏上 pointerdown 不算，pointerup 才算）；一直听着，iOS 打断后也能在下一次点按时恢复
  // 静音时也建好 AudioContext：点「取消静音」的这一下就能放行，不用再点一次
  const unlock = () => {
    if (document.hidden) return;
    const c = context();
    if (c.state !== 'running') void c.resume();
  };
  for (const type of ['pointerdown', 'pointerup', 'keydown']) document.addEventListener(type, unlock, true);

  // 切到后台：0.3 s 淡出后暂停；切回来从暂停处接着放，0.5 s 淡入
  document.addEventListener('visibilitychange', () => {
    if (!ctx || ctx.state === 'closed') return;
    const c = ctx;
    const g = presence.gain;
    g.cancelScheduledValues(c.currentTime);
    g.setValueAtTime(g.value, c.currentTime);
    if (document.hidden) {
      g.linearRampToValueAtTime(0, c.currentTime + 0.3);
      setTimeout(() => document.hidden && void c.suspend(), 350);
    } else {
      void c.resume().then(() => {
        g.cancelScheduledValues(c.currentTime);
        g.setValueAtTime(0, c.currentTime);
        g.linearRampToValueAtTime(1, c.currentTime + 0.5);
      });
    }
  });

  return {
    playEffect,
    setState(state) {
      wanted = state;
      playing?.apply();
    },
    setSettings(next) {
      if (!next.muted && next.effects && (!samples.size || settings.muted || !settings.effects)) {
        for (const name of Object.keys(EFFECTS) as Effect[]) void preload(name);
      }
      settings = next;
      applySettings();
      choose();
      if (!next.muted && next.duelSong) void loadDuelSong();
      applyDuel();
    },
    setFinalDuel(on) {
      inDuel = on;
      applyDuel();
    },
    ready: () => settings.muted || playing?.name === settings.piece,
    listen(next) {
      events = next;
    },
  };
}
