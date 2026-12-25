import { useEffect, useRef, useState, type Ref } from 'react';
import type { PublicState, Role, Strength } from '@coup/shared';
import { CROWN_GLYPH, ROBOT_GLYPH, ROLE_GLYPHS } from './icons.tsx';
import { COMPUTER_LABEL, translate, type Locale } from './localization.ts';
import { useModalDialog } from './dialog.ts';
import { TITLE, toyPicture } from './edition.ts';

// 战绩图（CONTEXT.md）：获胜者在牌局结束后生成的一张 PNG，用来分享或存相册。先画成 SVG（复用角色图标的几何），
// 预览就是这张 SVG；再栅格化成 PNG。SVG 变成图片后读不到页面的样式和字体，所以颜色、字号都写在 SVG 自己的 <style> 里，字用系统字体

// 一行一位玩家：获胜者在最上面，其余按座位。获胜者的暗牌只有赛后揭晓过的才画正面，其余画牌背；别人画失去的明牌
export interface PosterRow {
  id: string;
  name: string;
  strength?: Strength;
  winner: boolean;
  cards: ({ role: Role; lost: boolean } | null)[];
}

export function posterRows(state: PublicState, computers: ReadonlyMap<string, Strength>): PosterRow[] {
  const rows = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    strength: computers.get(p.id),
    winner: p.id === state.winnerId,
    cards: [
      ...Array.from({ length: p.handCount }, (_, slot) => {
        const shown = p.postGameRevealed.find((r) => r.slot === slot);
        return shown ? { role: shown.role, lost: false } : null;
      }),
      ...p.revealed.map((role) => ({ role, lost: true })),
    ],
  }));
  return [...rows.filter((r) => r.winner), ...rows.filter((r) => !r.winner)];
}

const W = 1080;
const PANEL_Y = 690;
const ROW_H = 124;
const TILE = { w: 72, h: 100, gap: 14 };
const SERIF = "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', STSong, serif";
const SANS = "system-ui, 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
// 取自 style.css 的颜色记号；SVG 变成图片后读不到页面上的变量
const POSTER_CSS = `
.poster { --canvas: oklch(0.16 0.018 155); --felt: oklch(0.22 0.030 152); --line: oklch(0.36 0.025 152); --line-2: oklch(0.30 0.022 152);
  --text: oklch(0.95 0.015 92); --text-2: oklch(0.76 0.025 155); --text-3: oklch(0.70 0.020 155); --gold: oklch(0.83 0.140 90); --gold-dim: oklch(0.52 0.070 90); --gold-pale: oklch(0.86 0.110 90);
  --duke: oklch(0.74 0.090 70); --assassin: oklch(0.66 0.190 22); --captain: oklch(0.72 0.120 245); --ambassador: oklch(0.74 0.130 152); --contessa: oklch(0.66 0.160 315); }
.poster .bg { fill: var(--canvas); }
.poster text { font-family: ${SANS}; }
.poster .title { fill: var(--gold); font: 600 60px ${SERIF}; letter-spacing: 6px; }
.poster .headline { fill: var(--text); font: 700 150px ${SERIF}; letter-spacing: 12px; }
.poster .winner-name { fill: var(--gold); font-size: 52px; font-weight: 600; }
.poster .sub { fill: var(--text-2); font-size: 34px; }
.poster .panel { fill: var(--felt); stroke: var(--line); stroke-width: 2; }
.poster .divider { stroke: var(--line-2); stroke-width: 2; }
.poster .name { fill: var(--text); font-size: 42px; font-weight: 600; }
.poster .name.out { fill: var(--text-2); }
.poster .g.robot { color: var(--text-3); stroke-width: 1.5; }
.poster :is(.robot.strong, .robot.deductive) { color: var(--gold-pale); }
.poster .g { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.poster .g .f { fill: currentColor; }
.poster .robot.deductive rect { fill: currentColor; }
.poster .robot.deductive .f { fill: var(--felt); }
.poster .robot.deductive .mouth { stroke: var(--felt); }
.poster .g .d { stroke: var(--felt); stroke-width: 1.4; }
.poster .crown { color: var(--gold); }
.poster .tile { fill: var(--felt); stroke-width: 3; }
.poster .lost { opacity: 0.45; }
.poster .back { fill: var(--canvas); stroke: var(--gold-dim); stroke-width: 3; }
.poster .back-mark { fill: none; stroke: var(--gold-dim); stroke-width: 2; }
${(Object.keys(ROLE_GLYPHS) as Role[]).map((role) => `.poster .r-${role} { color: var(--${role}); stroke: var(--${role}); }`).join('\n')}
`;

const dateOf = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

function Tile({ card, x, y }: { card: PosterRow['cards'][number]; x: number; y: number }) {
  if (!card) {
    return (
      <g transform={`translate(${x} ${y})`}>
        <rect className="back" width={TILE.w} height={TILE.h} rx={10} />
        <path className="back-mark" d={`M${TILE.w / 2} 22 L${TILE.w - 16} ${TILE.h / 2} L${TILE.w / 2} ${TILE.h - 22} L16 ${TILE.h / 2} Z`} />
      </g>
    );
  }
  return (
    <g transform={`translate(${x} ${y})`} className={card.lost ? 'lost' : undefined}>
      <rect className={`tile r-${card.role}`} width={TILE.w} height={TILE.h} rx={10} />
      <g className={`g r-${card.role}`} transform={`translate(${(TILE.w - 48) / 2} ${(TILE.h - 48) / 2}) scale(2)`}>{ROLE_GLYPHS[card.role]}</g>
    </g>
  );
}

// 海报本身。高度随人数变：两人局接近方形，六人局竖长
export function PosterSvg(props: { court?: boolean; rows: PosterRow[]; solo: boolean; locale: Locale; at: Date; svgRef?: Ref<SVGSVGElement> }) {
  const { rows, locale } = props;
  const height = PANEL_Y + 2 * 24 + rows.length * ROW_H + 100;
  const winner = rows[0];
  const sub = `${props.solo ? translate(locale, 'posterSolo') : translate(locale, 'posterPlayers', { count: rows.length })} · ${dateOf(props.at)}`;
  // 单人模式里真人的昵称就是「你」，放到要发出去的图上会读成在说看图的人，改称「我」
  const nameOf = (row: PosterRow) => (props.solo && !row.strength ? translate(locale, 'posterMe') : row.name);
  return (
    <svg ref={props.svgRef} xmlns="http://www.w3.org/2000/svg" className="poster" width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={translate(locale, 'posterLabel', { name: nameOf(winner) })}>
      <style>{POSTER_CSS}</style>
      {props.court && <style>{`
        .poster { --canvas: #051913; --felt: #113629; --gold: #ebc780; --gold-dim: #b89559; --text: #f8ebcc; --line: #987947; --line-2: #395242; }
        .poster .tile { fill: #f8ebcc; }
        .poster .tile + .g { filter: brightness(.53); }
        .poster .back { fill: #153c2c; }
      `}</style>}
      <rect className="bg" width={W} height={height} />
      {props.court && (
        <g fill="none" stroke="var(--gold-dim)" strokeWidth={2}>
          <rect x={32} y={32} width={W - 64} height={height - 64} rx={12} />
          <rect x={44} y={44} width={W - 88} height={height - 88} rx={8} />
          <g transform={`translate(${W / 2} 266)`}>
            <circle r={84} strokeDasharray="2 6" />
            <path d="M-290 0H-106l10 -10 10 10 -10 10 -10 -10 M290 0H106l-10 -10 -10 10 10 10 10 -10" />
          </g>
        </g>
      )}
      <text className="title" x={W / 2} y={150} textAnchor="middle">{TITLE ?? translate(locale, 'appTitle')}</text>
      <g className="g crown" transform={`translate(${W / 2 - 66} 200) scale(5.5)`}>{CROWN_GLYPH}</g>
      <text className="headline" x={W / 2} y={480} textAnchor="middle">{translate(locale, 'posterVictory')}</text>
      {!props.solo && <text className="winner-name" x={W / 2} y={580} textAnchor="middle">{winner.name}</text>}
      <text className="sub" x={W / 2} y={props.solo ? 580 : 640} textAnchor="middle">{sub}</text>
      <rect className="panel" x={90} y={PANEL_Y} width={W - 180} height={2 * 24 + rows.length * ROW_H} rx={32} />
      {rows.map((row, i) => {
        const top = PANEL_Y + 24 + i * ROW_H;
        // 名字左边一列图标：获胜者的皇冠、电脑玩家的徽标（颜色和填实随强度），同页面上的 ComputerBadge
        const robotX = row.winner ? 186 : 130;
        const nameX = robotX + (row.strength ? 56 : 0);
        const tilesX = W - 130 - (row.cards.length * TILE.w + (row.cards.length - 1) * TILE.gap);
        return (
          <g key={row.id}>
            {i > 0 && <line className="divider" x1={130} x2={W - 130} y1={top} y2={top} />}
            {row.winner && <g className="g crown" transform={`translate(130 ${top + 38}) scale(1.75)`}>{CROWN_GLYPH}</g>}
            {row.strength && (
              <g className={`g robot ${row.strength}`} transform={`translate(${robotX} ${top + 38}) scale(1.75)`}>
                <title>{translate(locale, COMPUTER_LABEL[row.strength])}</title>
                {ROBOT_GLYPH}
              </g>
            )}
            <text className={`name${row.winner ? '' : ' out'}`} x={nameX} y={top + 76}>{nameOf(row)}</text>
            {row.cards.map((card, j) => <Tile key={j} card={card} x={tilesX + j * (TILE.w + TILE.gap)} y={top + (ROW_H - TILE.h) / 2} />)}
          </g>
        );
      })}
    </svg>
  );
}

// SVG → PNG。SVG 里没有外部资源和 foreignObject，画进画布不会污染画布
export async function posterPng(svg: SVGSVGElement): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = svg.width.baseVal.value;
    canvas.height = svg.height.baseVal.value;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// 图片能往哪儿去：B站 App 里交给 SDK 分享、存相册；别处能分享文件就分享（手机浏览器），总能下载
type Outlet = { kind: 'share' | 'album' | 'download'; run: () => Promise<void> };

async function outletsFor(png: Blob, fileName: string): Promise<Outlet[]> {
  const toy = await toyPicture(window.toy);
  if (toy.share || toy.save) {
    const outlets: Outlet[] = [];
    if (toy.share) outlets.push({ kind: 'share', run: async () => toy.share!(await dataUrl(png)) });
    if (toy.save) outlets.push({ kind: 'album', run: async () => toy.save!(await dataUrl(png)) });
    return outlets;
  }
  const file = new File([png], fileName, { type: 'image/png' });
  const outlets: Outlet[] = [];
  if (navigator.canShare?.({ files: [file] })) outlets.push({ kind: 'share', run: () => navigator.share({ files: [file] }) });
  outlets.push({
    kind: 'download',
    run: async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(png);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    },
  });
  return outlets;
}

const OUTLET_LABELS = { share: 'posterShare', album: 'posterAlbum', download: 'posterDownload' } as const;

export function PosterDialog(props: { court: boolean; state: PublicState; computers: ReadonlyMap<string, Strength>; solo: boolean; locale: Locale; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  useModalDialog(props.onClose, dialogRef, closeRef);
  const [at] = useState(() => new Date());
  const [ready, setReady] = useState<{ png: string; outlets: Outlet[] } | null>(null);
  const [status, setStatus] = useState<'saved' | 'failed' | null>(null);

  // 打开就先画好 PNG：分享要在点击的那一下里调起，等不起现画
  useEffect(() => {
    let live = true;
    let url = '';
    posterPng(svgRef.current!)
      .then(async (png) => {
        url = URL.createObjectURL(png);
        const outlets = await outletsFor(png, `coup-${dateOf(at)}.png`);
        if (live) setReady({ png: url, outlets });
      })
      .catch(() => live && setStatus('failed'));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [at]);

  const run = async (outlet: Outlet) => {
    setStatus(null);
    try {
      await outlet.run();
      if (outlet.kind !== 'share') setStatus('saved');
    } catch (error) {
      // 分享面板被关掉不算失败
      if (outlet.kind !== 'share' && !(error instanceof DOMException && error.name === 'AbortError')) setStatus('failed');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="overlay"
      aria-labelledby="poster-title"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="panel poster-panel">
        <div className="panel-heading">
          <h2 id="poster-title">{translate(props.locale, 'posterTitle')}</h2>
          <button ref={closeRef} className="ghost" onClick={props.onClose}>{translate(props.locale, 'closePoster')}</button>
        </div>
        {/* 画好之前预览 SVG；画好后换成同一张 PNG，手机浏览器里长按也能存 */}
        <div className="poster-frame">
          <PosterSvg court={props.court} svgRef={svgRef} rows={posterRows(props.state, props.computers)} solo={props.solo} locale={props.locale} at={at} />
          {ready && <img src={ready.png} alt={translate(props.locale, 'posterTitle')} />}
        </div>
        <div className="poster-actions">
          {(ready?.outlets ?? [{ kind: 'download' as const }]).map((outlet, i) => (
            <button key={outlet.kind} className={i === 0 ? 'primary' : undefined} disabled={!ready} onClick={() => 'run' in outlet && run(outlet)}>
              {translate(props.locale, OUTLET_LABELS[outlet.kind])}
            </button>
          ))}
        </div>
        <p className="poster-status" role="status">{status && translate(props.locale, status === 'saved' ? 'posterSaved' : 'posterFailed')}</p>
      </div>
    </dialog>
  );
}
