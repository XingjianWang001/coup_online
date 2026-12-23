import { ACTION_CLAIM, ACTION_TIMEOUT_MS, AI_ACTION_TIMEOUT_MS, AI_IDLE_MS, AI_WINDOW_TIMEOUT_MS, ASSASSINATE_COST, COUP_COST, DISCONNECT_GRACE_MS, needsTarget, ROLE_ORDER, STEAL_AMOUNT, WINDOW_TIMEOUT_MS } from '@coup/shared';
import type { ActionType, Role, TutorialStepId } from '@coup/shared';
import type { Locale } from './localization.ts';
import { ACTION_KEYS, BLOCK_KEYS, CHALLENGE_KEY, PASS_KEY, REMATCH_KEY } from './shortcuts.ts';

export const ROLES = ROLE_ORDER;

const ACTION_TIMEOUT_S = ACTION_TIMEOUT_MS / 1000;
const WINDOW_TIMEOUT_S = WINDOW_TIMEOUT_MS / 1000;
const DISCONNECT_GRACE_S = DISCONNECT_GRACE_MS / 1000;

// 悬浮气泡里的金币图标说明；收入、外援、征税的金额引擎没有导出常量
const ACTION_COINS: Partial<Record<ActionType, string>> = {
  income: '+1',
  foreignAid: '+2',
  coup: `−${COUP_COST}`,
  tax: '+3',
  assassinate: `−${ASSASSINATE_COST}`,
  steal: `+${STEAL_AMOUNT}`,
};

// 行动按钮与行动预告共用，按引擎 ACTION_CLAIM 的顺序排列；claim 是该行动要声称的角色（也决定预告里行动名的颜色）
export const ACTIONS: readonly { type: ActionType; needsTarget: boolean; coins?: string; claim?: Role }[] = (
  Object.keys(ACTION_CLAIM) as ActionType[]
).map((type) => ({ type, needsTarget: needsTarget(type), coins: ACTION_COINS[type], claim: ACTION_CLAIM[type] ?? undefined }));

const ROLE_NAMES: Record<Locale, Record<Role, string>> = {
  'zh-CN': { duke: '公爵', assassin: '刺客', captain: '队长', ambassador: '大使', contessa: '女伯爵' },
  en: { duke: 'Duke', assassin: 'Assassin', captain: 'Captain', ambassador: 'Ambassador', contessa: 'Contessa' },
};

const ACTION_NAMES: Record<Locale, Record<ActionType, string>> = {
  'zh-CN': { income: '收入', foreignAid: '外援', coup: '政变', tax: '征税', assassinate: '暗杀', steal: '偷窃', exchange: '交换' },
  en: { income: 'Income', foreignAid: 'Foreign Aid', coup: 'Coup', tax: 'Tax', assassinate: 'Assassinate', steal: 'Steal', exchange: 'Exchange' },
};

const ROLE_DESCRIPTIONS: Record<Locale, Record<Role, string>> = {
  'zh-CN': {
    duke: '征税：获得 3 金币；可阻挡外援。', assassin: '暗杀：支付 3 金币，指定一人失去 1 影响力。',
    captain: '偷窃：从一名玩家处偷取至多 2 金币；可阻挡偷窃。', ambassador: '交换：从牌堆抽 2 张，再保留与原手牌相同数量的牌；可阻挡偷窃。', contessa: '反暗杀：可阻挡暗杀。',
  },
  en: {
    duke: 'Tax: take 3 coins; may block Foreign Aid.', assassin: 'Assassinate: pay 3 coins to make a player lose 1 influence.',
    captain: 'Steal: take up to 2 coins from a player; may block Steal.', ambassador: 'Exchange: draw 2 cards, then keep as many as you had; may block Steal.', contessa: 'May block Assassinate.',
  },
};

export type RuleLevel = 'quick' | 'full';

// 教程第一次讲到某条规则时弹出的说明（ADR 0018）：发牌时是角色速查，政变取行动里的那一条加十金币规则，其余取简要规则里同 id 的一节
export type RuleTip = 'roles' | 'actions' | 'claims' | 'challenges' | 'blocks' | 'coup';
export const TUTORIAL_RULE_TIPS: Partial<Record<TutorialStepId, RuleTip>> = {
  deal: 'roles',
  income: 'actions',
  blockForeignAid: 'blocks',
  blockStands: 'claims',
  challengeAlan: 'challenges',
  coup: 'coup',
};

export interface RuleSection {
  id: string;
  title: string;
  body: string;
  items?: readonly string[]; // 反引号里的是命令
  roleReferenceBefore?: boolean;
  // 每条以角色名开头，规则中心在条目前画该角色的图标
  roleIcons?: boolean;
  onlineOnly?: boolean;
}

// 键盘快捷键（CONTEXT.md）：键从 shortcuts.ts 取，改键这里跟着变。简要和完整规则里是同一节
const KEYBOARD: Record<Locale, RuleSection> = {
  'zh-CN': {
    id: 'keyboard',
    title: '键盘快捷键',
    body: '在设置里打开后，控制区里的按钮都能用电脑键盘按键代替点击；对话框开着时不响应。行动的键也写在悬浮气泡里。',
    onlineOnly: true,
    items: [
      `选行动：${ACTIONS.map((a) => `${ACTION_NAMES['zh-CN'][a.type]} ${ACTION_KEYS[a.type]}`).join('、')}。`,
      '选目标：按目标按钮的先后按 1 到 5；Esc 取消。',
      `问询窗口：质疑 ${CHALLENGE_KEY}；用${(['duke', 'captain', 'ambassador', 'contessa'] as const).map((r) => `${ROLE_NAMES['zh-CN'][r]} ${BLOCK_KEYS[r]}`).join('、')} 阻挡；不质疑、不阻挡都是 ${PASS_KEY}。`,
      `牌局结束后，房主按 ${REMATCH_KEY} 再来一局。`,
    ],
  },
  en: {
    id: 'keyboard',
    title: 'Keyboard shortcuts',
    body: 'Turn shortcuts on in Settings and every button in the Controls gets a key that presses it. Keys do nothing while a dialog is open. Hover an Action to see its key.',
    onlineOnly: true,
    items: [
      `Actions: ${ACTIONS.map((a) => `${ACTION_NAMES.en[a.type]} ${ACTION_KEYS[a.type]}`).join(', ')}.`,
      'Targets: 1 to 5 in the order the target buttons appear; Esc cancels.',
      `Interrogation Windows: Challenge ${CHALLENGE_KEY}; block with ${(['duke', 'captain', 'ambassador', 'contessa'] as const).map((r) => `${ROLE_NAMES.en[r]} ${BLOCK_KEYS[r]}`).join(', ')}; ${PASS_KEY} declines to challenge or block.`,
      `After a Game, the Host presses ${REMATCH_KEY} for a Rematch.`,
    ],
  },
};

export const claudeCodeCommand = (url: string) => `claude mcp add --transport http coup ${url}`;

// AI 玩家（CONTEXT.md）：设置里「邀请 AI」的问号打开这一节。简要和完整规则里是同一节
const aiPlayers = (locale: Locale, url: string): RuleSection =>
  locale === 'zh-CN'
    ? {
        id: 'ai-players',
        title: 'AI 玩家',
        body: 'AI 玩家是大模型：你用自己的 AI 客户端连到这台服务器，它凭房间码占一个座位，和其他玩家打同样的牌。模型由你的客户端运行，用的是你自己的账号和额度；服务器不调用任何模型，连接也不用登录。',
        onlineOnly: true,
        items: [
          `连接：在支持远程 MCP 的客户端里添加 ${url}（Streamable HTTP，不用填密钥）。Claude Code 里运行 \`${claudeCodeCommand(url)}\`，然后重新打开它。`,
          '上桌：把房间码告诉 AI，让它加入并打到牌局结束。在房间里点设置里的「复制邀请」，会把地址、房间码和这句话一起复制，直接粘贴给它就行。',
          '看几个模型对打：创建房间，邀请 2 到 6 个 AI。第一个入座后，名单上你那一行会出现「只观战」，改过去就让出座位；到齐后点「开始游戏」。这个页面要一直开着：没有真人在场，牌局会中途结束。',
          `时限：有 AI 玩家的牌局，全桌都放宽，选行动和交换 ${AI_ACTION_TIMEOUT_MS / 1000} 秒，其余 ${AI_WINDOW_TIMEOUT_MS / 1000} 秒。`,
          `离线：AI 停下 ${AI_IDLE_MS / 1000} 秒没有动作就标为离线，再过 ${DISCONNECT_GRACE_S} 秒弃权。看到它离线，到你的客户端里让它继续。`,
          '它看得到公开的局面、自己的暗牌和眼下能选的做法；看不到别人的暗牌，服务器也不给它建议。它只能用预设表态说话。',
          '模型名是它自己报的，没有核实。有 AI 玩家的牌局，赢了会在名单上记一胜，离开房间就清零。',
        ],
      }
    : {
        id: 'ai-players',
        title: 'AI Players',
        body: 'An AI Player is a language model. Your own AI client connects to this server and takes a seat with the room code, then plays the same game as everyone else. The model runs in your client on your own account and usage; the server calls no model, and connecting needs no login.',
        onlineOnly: true,
        items: [
          `Connect: in a client that supports remote MCP servers, add ${url} (Streamable HTTP, no key). In Claude Code, run \`${claudeCodeCommand(url)}\` and reopen it.`,
          'Take a seat: give the AI the room code and ask it to join and play the Game to the end. In a Room, “Copy invite” in Settings copies the address, the room code and that request, ready to paste.',
          'Watch models play each other: create a Room and invite 2 to 6 AIs. Once the first one is in, your roster row offers “Watch”; switch to it to give up your seat, then select “Start game” when everyone is in. Keep this page open: with no Human Player present, the Game ends early.',
          `Time limits: with an AI Player seated, the whole table gets ${AI_ACTION_TIMEOUT_MS / 1000} seconds for Actions and Exchanges and ${AI_WINDOW_TIMEOUT_MS / 1000} seconds for everything else.`,
          `Offline: an AI that does nothing for ${AI_IDLE_MS / 1000} seconds is marked offline and forfeits ${DISCONNECT_GRACE_S} seconds later. If yours goes offline, tell it to continue in your client.`,
          'It sees the public table, its own Hidden Cards and its legal choices. It never sees other Hidden Cards, and the server gives it no advice. It can only speak in preset Reactions.',
          'The model name is what the AI reports; nobody checks it. Winning a Game with an AI Player seated adds a win on the roster, which is cleared when the winner leaves the Room.',
        ],
      };

// 「复制邀请」复制的文字，粘贴给 AI 用。在多人房间里带上房间码，别处只有地址和用法
export const aiInvite = (locale: Locale, url: string, roomCode: string | null): string =>
  (locale === 'zh-CN'
    ? [
        roomCode ? `加入我的 Coup Online 房间，把这局牌打到结束。房间码：${roomCode}` : '你可以在 Coup Online 上打政变（Coup）。我会给你房间码，拿到后加入房间，把牌局打到结束。',
        `用这个 MCP 服务器的工具（Streamable HTTP，不用登录）：${url}`,
        `还没连接的话，先告诉我怎么在你的客户端里添加它。Claude Code 的命令：${claudeCodeCommand(url)}`,
      ]
    : [
        roomCode ? `Join my Coup Online room and play this game to the end. Room code: ${roomCode}` : 'You can play the card game Coup on Coup Online. I will give you a room code; then join the room and play the game to the end.',
        `Use the tools of this MCP server (Streamable HTTP, no login): ${url}`,
        `If it is not connected yet, tell me how to add it in your client. The Claude Code command: ${claudeCodeCommand(url)}`,
      ]
  ).join('\n');

const RULES: Record<Locale, Record<RuleLevel, readonly RuleSection[]>> = {
  'zh-CN': {
    quick: [
      { id: 'objective', title: '目标', body: '成为最后仍有影响力的玩家。' },
      { id: 'influence-and-turns', title: '影响力与回合', body: '你以 2 张暗牌开始；每张暗牌代表 1 影响力。每回合必须选择一个行动，不能跳过。失去影响力时，自选一张暗牌公开翻开；没有暗牌即被淘汰。' },
      {
        id: 'actions',
        title: '七种行动',
        // 征税、暗杀、偷窃、交换写在紧挨着的角色速查上（roleReferenceBefore），这里不再重复
        body: '征税、暗杀、偷窃、交换见上面的角色卡，其余三种如下。',
        roleReferenceBefore: true,
        items: [
          '收入：获得 1 金币；不能被质疑或阻挡。',
          '外援：获得 2 金币；不能被质疑，但任何对手都可声称公爵阻挡。',
          '政变：支付 7 金币，令一名对手失去 1 影响力；不能被质疑或阻挡。',
        ],
      },
      { id: 'claims', title: '声称', body: '征税、暗杀、偷窃、交换与所有阻挡都包含角色声称。声称可以属实，也可以虚张声势。' },
      { id: 'challenges', title: '质疑', body: '任何其他存活玩家都可质疑角色声称。声称属实：质疑者失去 1 影响力，声称者把出示的牌洗回牌堆并抽取替代牌；声称不实：声称者失去 1 影响力，行动或阻挡失败。' },
      { id: 'blocks', title: '阻挡', body: '公爵阻挡外援；女伯爵阻挡对自己的暗杀；队长或大使阻挡对自己的偷窃。阻挡也是可被质疑的声称。' },
      { id: 'mandatory-coup', title: '十金币规则', body: '回合开始时若有 10 枚或更多金币，该回合必须发动政变。' },
      { id: 'online-play', title: '线上牌局', body: '行动与问询窗口有倒计时；超时会自动选择行动或放弃回应。短暂断线可凭本机身份重连，超过宽限时间或主动离开牌局会弃权。', onlineOnly: true },
      KEYBOARD['zh-CN'],
    ],
    full: [
      { id: 'setup', title: '准备', body: '五种角色各有 3 张牌。洗牌后每人获得 2 张暗牌和 2 枚金币，其余牌组成牌堆。确定一名起始玩家；标准两人局中，起始玩家以 1 枚金币开局，另一位玩家仍以 2 枚金币开局。' },
      { id: 'influence', title: '影响力', body: '你的暗牌就是影响力。除非规则要求，不得向他人展示。每次失去影响力时，自选一张暗牌公开翻开；明牌始终可见且不再提供影响力。没有暗牌时立即被淘汰，最后仍有影响力的玩家获胜。' },
      { id: 'turn-flow', title: '回合流程', body: '玩家依次行动。当前玩家必须选择一个负担得起的行动，不能跳过。宣布行动后，先处理角色声称的质疑，再处理可能的阻挡及其质疑；未被成功质疑或阻挡的行动随后结算。' },
      {
        id: 'general-actions',
        title: '通用行动',
        body: '这些行动不需要声称角色。',
        roleReferenceBefore: true,
        items: [
          '收入：获得 1 金币；不能被质疑或阻挡。',
          '外援：获得 2 金币；不能被质疑，但任何对手都可声称公爵阻挡。',
          '政变：支付 7 金币，令一名对手失去 1 影响力；必定成功，不能被质疑或阻挡。',
        ],
      },
      {
        id: 'role-actions',
        title: '角色行动',
        body: '使用时声称相应角色；无需预先展示暗牌。',
        roleIcons: true,
        items: [
          '公爵 — 征税：获得 3 金币。',
          '刺客 — 暗杀：支付 3 金币，令目标失去 1 影响力。',
          '队长 — 偷窃：从目标处拿取至多 2 金币。',
          '大使 — 交换：从牌堆抽 2 张，与自己的暗牌一起选择保留原有数量，再将其余牌洗回牌堆。',
          '女伯爵没有角色行动。',
        ],
      },
      { id: 'blocks', title: '阻挡', body: '阻挡会抵消行动，但本身是角色声称。任何对手可用公爵阻挡外援；只有目标可用女伯爵阻挡暗杀，或用队长／大使阻挡偷窃。收入、政变、征税和交换不能被阻挡。' },
      { id: 'challenges', title: '质疑', body: '任何其他存活玩家都可质疑行动或阻挡中的角色声称。机会只存在于声称刚宣布后；继续流程后不能追溯质疑。质疑失败的一方立即失去 1 影响力。' },
      { id: 'truthful-claim', title: '属实的声称', body: '若被质疑者持有相应角色，则出示该牌，把它放回牌堆并洗牌，再抽取一张替代牌。质疑者失去 1 影响力，之后原行动或阻挡继续结算。' },
      { id: 'successful-challenge', title: '成功的质疑', body: '若被质疑者无法或不愿出示相应角色，其失去 1 影响力。被成功质疑的行动或阻挡失败；若该行动已支付费用，费用退还。对不实暗杀声称的成功质疑会退还 3 枚金币。' },
      { id: 'assassination-danger', title: '暗杀的双重风险', body: '暗杀目标若错误质疑了真实的刺客，会先因质疑失败失去 1 影响力，再因暗杀结算失去 1 影响力。若以不实的女伯爵阻挡并被成功质疑，也会先失去 1 影响力，再承受暗杀。一次回合可能因此失去两点影响力。' },
      { id: 'negotiation', title: '交涉', body: '玩家可以讨论、承诺或结盟，但任何协议都没有约束力。不得向其他玩家展示暗牌，也不得赠送或借出金币。' },
      { id: 'mandatory-coup', title: '十金币规则', body: '回合开始时若有 10 枚或更多金币，只能发动政变。' },
      {
        id: 'online-play',
        title: '线上牌局规则',
        body: '以下是本线上版本的流程，不属于桌游基础规则。',
        onlineOnly: true,
        items: [
          '每局由系统随机选择起始玩家。',
          `行动阶段限时 ${ACTION_TIMEOUT_S} 秒；超时自动选择收入。若玩家已有至少 10 枚金币，则自动对随机合法目标发动政变。`,
          `问询窗口限时 ${WINDOW_TIMEOUT_S} 秒；无论当前等待质疑还是阻挡，超时都视为所有尚未回应的玩家放弃。`,
          `有人质疑即进入对质：被质疑者在 ${WINDOW_TIMEOUT_S} 秒内从自己的暗牌中选一张公开翻开，全场都能看到，被质疑者正对准哪张牌也会同步给所有人。翻出被声称的角色则质疑失败：这张牌洗回牌堆、在原位换一张新牌，质疑者失去 1 影响力；翻出其他牌则质疑成功，翻开的这张就是被质疑者失去的影响力。持有被声称的角色也可以故意翻开另一张，按质疑成功处理。超时时，持有被声称的角色就自动翻开它，否则随机翻开一张。`,
          `因政变、暗杀或质疑失败需要失去影响力时，玩家在 ${WINDOW_TIMEOUT_S} 秒内私下选择翻开哪张暗牌，其他玩家只看到等待提示和最终的明牌；超时随机翻开一张。`,
          `交换时，行动者在 ${ACTION_TIMEOUT_S} 秒内私下选择保留哪些牌；超时保留原来的手牌，摸到的牌全部放回牌堆。`,
          `刷新或短暂断线后，本机可凭保存的临时身份回到原座位。断线宽限为 ${DISCONNECT_GRACE_S} 秒。`,
          '宽限期内未重连会自动弃权；牌局中主动离开也会立即弃权。弃权会公开全部剩余暗牌并淘汰该玩家；该玩家尚未结算的声称与行动作废，其他玩家已欠下的失去影响力照常结算。',
        ],
      },
      KEYBOARD['zh-CN'],
    ],
  },
  en: {
    quick: [
      { id: 'objective', title: 'Objective', body: 'Be the last player who still has influence.' },
      { id: 'influence-and-turns', title: 'Influence and turns', body: 'You begin with 2 Hidden Cards—the face-down character cards of the tabletop rulebook. Each is 1 Influence. You must choose one Action on every turn and may not pass. When you lose Influence, choose a Hidden Card to reveal. With none left, you are eliminated.' },
      {
        id: 'actions',
        title: 'Seven actions',
        body: 'Tax, Assassinate, Steal, and Exchange are on the Role cards above. The other three:',
        roleReferenceBefore: true,
        items: [
          'Income: take 1 coin; it cannot be Challenged or Blocked.',
          'Foreign Aid: take 2 coins; it cannot be Challenged, but any opponent may claim Duke to Block it.',
          'Coup: pay 7 coins; the target loses 1 influence. It cannot be Challenged or Blocked.',
        ],
      },
      { id: 'claims', title: 'Claims', body: 'Tax, Assassinate, Steal, Exchange, and every Block include a Role Claim. A Claim may be truthful or a bluff.' },
      { id: 'challenges', title: 'Challenges', body: 'Any other living player may Challenge a Role Claim. If it is true, the challenger loses 1 Influence and the claimant shuffles the shown card into the Deck before drawing a replacement. If it is false, the claimant loses 1 Influence and the Action or Block fails.' },
      { id: 'blocks', title: 'Blocks', body: 'Duke Blocks Foreign Aid; Contessa Blocks an Assassination against herself; Captain or Ambassador Blocks a Steal against themselves. A Block is a Claim and may be Challenged.' },
      { id: 'mandatory-coup', title: 'The ten-coin rule', body: 'If you start your turn with 10 or more coins, you must Coup that turn.' },
      { id: 'online-play', title: 'Online play', body: 'Actions and Interrogation Windows use timers; a timeout automatically chooses an Action or passes. A short disconnect can reconnect with the identity stored on that device. Leaving a Game or exceeding the grace period causes a Forfeit.', onlineOnly: true },
      KEYBOARD.en,
    ],
    full: [
      { id: 'setup', title: 'Setup', body: 'The Deck, called the Court deck in the tabletop rulebook, holds 3 copies of each of the five Roles, the rulebook’s characters. Shuffle it, deal 2 face-down Hidden Cards and 2 coins to every player, and leave the rest as the Deck. Choose a starting player. In the standard two-player game, the starting player begins with 1 coin while the other player still begins with 2.' },
      { id: 'influence', title: 'Influence', body: 'Your Hidden Cards are your Influence. Do not show them unless a rule tells you to. Whenever you lose Influence, choose one to reveal; Revealed Cards stay visible and no longer count as Influence. You are eliminated when none remain. The last Player with Influence wins.' },
      { id: 'turn-flow', title: 'Turn flow', body: 'Players take turns in order. The current player must choose one action they can afford and may not pass. After an action is declared, resolve any Challenge to its Claim first, then any Block and Challenge to that Block. An action that survives these responses resolves.' },
      {
        id: 'general-actions',
        title: 'General actions',
        body: 'These Actions do not Claim a Role.',
        roleReferenceBefore: true,
        items: [
          'Income: take 1 coin; it cannot be Challenged or Blocked.',
          'Foreign Aid: take 2 coins; it cannot be Challenged, but any opponent may claim Duke to Block it.',
          'Coup: pay 7 coins and make one opponent lose 1 Influence. It always succeeds and cannot be Challenged or Blocked.',
        ],
      },
      {
        id: 'role-actions',
        title: 'Role Actions',
        body: 'The tabletop rulebook calls these character actions. Claim the named Role when using one; you do not show a Hidden Card unless Challenged.',
        roleIcons: true,
        items: [
          'Duke — Tax: take 3 coins.',
          'Assassin — Assassinate: pay 3 coins; the target loses 1 influence.',
          'Captain — Steal: take up to 2 coins from the target.',
          'Ambassador — Exchange: draw 2 cards, choose your original number of Hidden Cards to keep, and shuffle the rest into the Deck.',
          'Contessa has no Role Action.',
        ],
      },
      { id: 'blocks', title: 'Blocks', body: 'The tabletop rulebook calls these counteractions. A Block cancels an Action but is itself a Role Claim. Any opponent may claim Duke to Block Foreign Aid. Only the target may claim Contessa against Assassinate, or Captain or Ambassador against Steal. Income, Coup, Tax, and Exchange cannot be Blocked.' },
      { id: 'challenges', title: 'Challenges', body: 'Any other living Player may Challenge the Role Claim in an Action or Block. The opportunity exists immediately after the Claim; once play continues, it cannot be Challenged retroactively. Whoever loses the Challenge immediately loses 1 Influence.' },
      { id: 'truthful-claim', title: 'A truthful Claim', body: 'If the challenged Player has the named Role, they show it, return it to the Deck, shuffle, and draw a replacement. The challenger loses 1 Influence, then the original Action or Block continues.' },
      { id: 'successful-challenge', title: 'A successful Challenge', body: 'If the challenged Player cannot or will not show the named Role, they lose 1 Influence. Their Action or Block fails. Any cost already paid for the failed Action is refunded; successfully Challenging a false Assassin Claim returns its 3 coins.' },
      { id: 'assassination-danger', title: 'Assassination’s double danger', body: 'A target who incorrectly Challenges a truthful Assassin loses 1 influence for the Challenge and another when the Assassination resolves. A false Contessa Block that is successfully Challenged has the same sequence. One turn can therefore cost both influence.' },
      { id: 'negotiation', title: 'Negotiation', body: 'Players may discuss, promise, and form alliances, but no deal is binding. You may not reveal Hidden Cards to another Player, and coins may not be given or lent.' },
      { id: 'mandatory-coup', title: 'The ten-coin rule', body: 'If you start a turn with 10 or more coins, Coup is your only legal action.' },
      {
        id: 'online-play',
        title: 'Online-play rules',
        body: 'These are procedures of this online version, not rules of the tabletop base game.',
        onlineOnly: true,
        items: [
          'The system chooses a starting player at random for each game.',
          `The action phase lasts ${ACTION_TIMEOUT_S} seconds. A timeout chooses Income automatically, or a Coup against a random legal target when the player has at least 10 coins.`,
          `An Interrogation Window lasts ${WINDOW_TIMEOUT_S} seconds. Whether it is waiting for a Challenge or a Block, a timeout passes for everyone who has not responded.`,
          `A Challenge starts a Showdown: within ${WINDOW_TIMEOUT_S} seconds the challenged Player reveals one of their Hidden Cards for everyone to see, and the card they are pointing at is shown to all Players as they decide. Revealing the claimed Role fails the Challenge: that card is shuffled into the Deck and replaced in the same position, and the challenger loses 1 Influence. Revealing any other card makes the Challenge succeed, and the revealed card is the Influence the challenged Player loses. A Player who holds the claimed Role may still reveal the other card on purpose; the Challenge then succeeds. On timeout, the claimed Role is revealed if held, otherwise a random card.`,
          `When a Player must lose Influence to a Coup, an Assassination, or a failed Challenge, they privately choose which Hidden Card to reveal within ${WINDOW_TIMEOUT_S} seconds; others see a waiting line and then the Revealed Card. A timeout reveals a random card.`,
          `During an Exchange, the actor privately chooses which cards to keep within ${ACTION_TIMEOUT_S} seconds. A timeout keeps their original cards and returns the drawn cards to the Deck.`,
          `After a refresh or brief disconnect, the device can use its saved temporary identity to reclaim the same seat. The disconnect grace period is ${DISCONNECT_GRACE_S} seconds.`,
          'Failing to reconnect within the grace period causes an automatic Forfeit. Leaving during a Game Forfeits immediately. A Forfeit reveals all remaining Hidden Cards and eliminates that Player; that Player\'s unresolved Claims and Actions are void, while Influence other Players already owe is still lost.',
        ],
      },
      KEYBOARD.en,
    ],
  },
};

export const roleName = (locale: Locale, role: Role): string => ROLE_NAMES[locale][role];
export const actionName = (locale: Locale, action: ActionType): string => ACTION_NAMES[locale][action];
// 大牌放不下全名时的缩写；中文名都放得下，不需要
const ROLE_SHORT_NAMES: Partial<Record<Locale, Partial<Record<Role, string>>>> = {
  en: { assassin: 'Assn.', captain: 'Capt.', ambassador: 'Amb.', contessa: 'Ctss.' },
};

export const roleShortName = (locale: Locale, role: Role): string | undefined => ROLE_SHORT_NAMES[locale]?.[role];

// 规则中心图标对照里的银元一行：座位上只显示图标与数字
const COIN_LEGEND: Record<Locale, { name: string; description: string }> = {
  'zh-CN': { name: '金币', description: '座位上银元旁的数字即该玩家持有的金币数。' },
  en: { name: 'Coins', description: 'The number beside the coin on each seat is how many coins that player holds.' },
};

export const coinLegend = (locale: Locale) => COIN_LEGEND[locale];
export const roleDescription = (locale: Locale, role: Role): string => ROLE_DESCRIPTIONS[locale][role];
// 给了 mcpUrl 才有「AI 玩家」一节：Toy 版没有
export const rulesFor = (locale: Locale, level: RuleLevel = 'quick', mcpUrl?: string): readonly RuleSection[] =>
  mcpUrl ? [...RULES[locale][level], aiPlayers(locale, mcpUrl)] : RULES[locale][level];
