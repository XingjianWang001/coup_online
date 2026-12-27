// 同名玩家的编号留在省略号外，窄座位上仍能分辨。
export function PlayerName({ name }: { name: string }) {
  if (!/[①-⑳]$/u.test(name)) return name;
  return <span className="numbered-name"><span>{name.slice(0, -1)}</span>{name.slice(-1)}</span>;
}
