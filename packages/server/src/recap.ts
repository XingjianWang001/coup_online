import type { GameEvent } from '@coup/engine';
import type { RecapLine } from '@coup/shared';

// 本局战报（CONTEXT.md）：从本局的公开事件数出每人的战绩，按名次排：获胜者第一，越晚出局越靠前。
// 只数全场都看得见的事，没被质疑的诈唬谁也不知道，这里也不知道
export function gameRecap(playerIds: readonly string[], events: readonly GameEvent[], winnerId: string): RecapLine[] {
  const lines = new Map(playerIds.map((playerId) => [playerId, { playerId, claims: 0, caughtBluffing: 0, challenges: 0, challengesWon: 0 }]));
  const out: string[] = [];
  let challengerId = '';
  for (const e of events) {
    if (e.type === 'actionChosen' && e.claimedRole) lines.get(e.actorId)!.claims += 1;
    else if (e.type === 'blocked') lines.get(e.blockerId)!.claims += 1;
    else if (e.type === 'challenged') {
      challengerId = e.challengerId;
      lines.get(challengerId)!.challenges += 1;
    } else if (e.type === 'challengeResolved' && !e.truth) {
      lines.get(e.claimantId)!.caughtBluffing += 1;
      lines.get(challengerId)!.challengesWon += 1;
    } else if (e.type === 'eliminated') out.push(e.playerId);
  }
  return [winnerId, ...out.reverse()].map((id) => lines.get(id)!);
}
