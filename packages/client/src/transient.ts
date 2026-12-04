// 红色错误提示和牌局提示条的停留时长
export const TRANSIENT_MS = 4000;

export function scheduleAutoDismiss<T extends { id: number }>(
  value: T,
  setValue: (update: (current: T | null) => T | null) => void,
): () => void {
  const timeout = setTimeout(() => {
    setValue((current) => current?.id === value.id ? null : current);
  }, TRANSIENT_MS);
  return () => clearTimeout(timeout);
}
