/// <reference types="vite/client" />
import type { LocaleStorage } from './localization.ts';

export const CARD_STYLES = ['default', 'totem', 'court'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];
export const CARD_STYLE_LABELS = { default: 'cardStyleDefault', totem: 'cardStyleTotem', court: 'cardStyleCourt' } as const;

const STYLE_KEY = 'coup.cardStyle';

// 只预载选中风格的插画，避免第一次亮牌才开始下载。
const ART = import.meta.glob<string>('./card-styles/*/*.webp', { eager: true, query: '?url', import: 'default' });

export function preloadCardStyle(style: CardStyle): void {
  for (const [path, src] of Object.entries(ART)) {
    if (path.startsWith(`./card-styles/${style}/`)) new Image().src = src;
  }
}

export function loadCardStyle(storage: LocaleStorage | null): CardStyle {
  try {
    const saved = storage?.getItem(STYLE_KEY);
    return CARD_STYLES.find(style => style === saved) ?? 'default';
  } catch {
    return 'default';
  }
}

export function persistCardStyle(storage: LocaleStorage | null, style: CardStyle): void {
  try {
    storage?.setItem(STYLE_KEY, style);
  } catch {
    // 存不进就只在这个页面生效
  }
}
