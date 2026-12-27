import { MAX_NICKNAME_CHARACTERS, parseServerError, type Strength, type TutorialStepId } from '@coup/shared';

export const LOCALES = ['zh-CN', 'en'] as const;

export type Locale = (typeof LOCALES)[number];

export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LANGUAGE_OPTIONS: ReadonlyArray<{ locale: Locale; label: string }> = [
  { locale: 'zh-CN', label: '简体中文' },
  { locale: 'en', label: 'English' },
];

const STORAGE_KEY = 'coup.locale';

const english = {
  appTitle: 'Coup',
  settings: 'Settings',
  rules: 'Rules',
  closeRules: 'Close rules',
  leaveRoom: 'Leave room',
  leaveConfirmation: 'Leave the room? Leaving during a game counts as a forfeit.',
  confirmLeave: 'Leave room',
  leaveGame: 'Leave game',
  leaveGameConfirmation: 'Leave the game? Leaving counts as a forfeit.',
  confirmLeaveGame: 'Leave game',
  cancel: 'Cancel',
  settingsTitle: 'Settings',
  credits: 'Credits',
  close: 'Close',
  creditsLoading: 'Loading credits',
  creditsEmpty: 'No contributors listed yet.',
  creditsUnavailable: 'Credits could not be loaded. Please try again later.',
  language: 'Language',
  cardStyle: 'Card style',
  cardStyleDefault: 'Default',
  cardStyleTotem: 'Totem',
  cardStyleCourt: 'Court',
  motionLevel: 'Motion',
  motionFull: 'Full',
  motionLite: 'Lite',
  motionOff: 'Off',
  music: 'Audio',
  musicVolume: 'Master volume',
  effects: 'Table sounds',
  mute: 'Mute',
  musicPiece: 'Piece',
  musicPieceJazz: 'Jazz',
  musicPieceTango: 'Tango',
  musicLoading: 'Loading {piece}…',
  musicLoadFailed: 'Could not load {piece}.',
  duelSong: "Play 'Rain Love' in the final duel",
  shortcuts: 'Shortcuts',
  shortcutsInRules: 'See the keys',
  inviteAi: 'Invite an AI',
  inviteAiHelp: 'How AI Players work',
  copyInvite: 'Copy invite',
  inviteAiTip: 'An AI Player runs in your own AI client. Paste it the invite and it will join.',
  musicCredits: 'Music',
  saxSamples: 'tenor saxophone samples by MTG (freesound.org), SFZ by kinwie',
  rulesTitle: 'Rules',
  quickRules: 'Quick Rules',
  fullRules: 'Full Rules',
  rulesLevel: 'Rules detail',
  rolesTitle: 'Roles and coins',
  nickname: 'Nickname',
  nicknamePlaceholder: 'Your nickname',
  createRoom: 'Create room',
  quickJoin: 'Quick join',
  openRoomCount: '{count} open',
  or: 'or',
  roomCode: 'Room code',
  roomCodePlaceholder: '6-character room code',
  joinRoom: 'Join room',
  soloMode: 'Solo',
  multiplayerMode: 'Multiplayer',
  tutorial: 'Tutorial',
  startTutorial: 'Start tutorial',
  rulesTutorialPitch: 'New to Coup?',
  backToMenu: 'Back to menu',
  continueTutorial: 'Continue',
  tutorialIntro: 'The old king is dead and the throne is empty. Three factions at court, you, Ada and Alan, all want it.\nEach of you has quietly bought allies at court, and nobody knows who backs whom. Coins buy an assassination, and enough of them buy a coup.\nA lie works until someone calls it. The last faction with allies left takes the court.',
  beginTutorial: 'Start',
  tutorialIntroTwo: 'You took the court, but Ada and Alan are still here.\nOvernight each of them bought new allies, and their lies have got better.\nOnce again, nobody knows who backs whom.',
  tutorialNightOne: 'Night 1',
  tutorialNightTwo: 'Night 2',
  gotIt: 'Got it',
  soloSeats: 'Players, including you',
  soloStrength: 'Computer player strength',
  soloName: 'You',
  inviteLink: 'Invite link',
  copied: 'Copied',
  copyFailed: 'Copy failed',
  copy: 'Copy',
  share: 'Share',
  qrCode: 'QR code',
  qrCodeTitle: 'Scan to join',
  qrCodeLoading: 'Generating the QR code',
  qrCodeFailed: 'The QR code could not be generated. Please try again later.',
  qrCodeHint: 'Scan it with the Bilibili app to join Room {code}.',
  tunnelStarting: 'Starting tunnel',
  generateInviteLink: 'Generate invite link',
  playersCount: 'Players {count}/{maximum}',
  previousWinner: 'Previous winner',
  offline: 'Offline',
  startGame: 'Start game',
  notEnoughPlayers: 'Too few players',
  waitingForStart: 'Host {name} has not started the game yet',
  computerPlayer: 'Computer player',
  aiPlayer: 'AI player · {model}',
  roomWins: 'Won {count}',
  strongComputerPlayer: 'Advanced computer player',
  deductiveComputerPlayer: 'Deductive computer player',
  addComputer: 'Add computer player',
  computerStrength: 'Strength of {name}',
  standardStrength: 'Standard',
  strongStrength: 'Advanced',
  deductiveStrength: 'Deductive',
  removeComputer: 'Remove {name}',
  kickPlayer: 'Remove {name} from the room',
  remove: 'Remove',
  blockedAction: '{blocker} blocks {action} with {role}',
  roomVisibility: 'Room visibility',
  privateRoom: 'Private',
  openRoom: 'Open',
  leftRoomNotice: 'You left the room.',
  refreshNotice: 'The game has been updated. Refresh the page to keep playing.',
  updatingNotice: 'The game is being updated. Please come back later.',
  offlineNotice: 'Reconnecting',
  retryEntryNotice: 'Connection lost. Please try again.',
  restoreFailedNotice: 'Your room no longer exists.',
  leftGameNotice: 'You left the game.',
  replacedRoomNotice: 'Your seat was taken over by another tab or device.',
  kickedRoomNotice: 'The host removed you from the room.',
  errorRoomNotFound: 'Room not found.',
  errorGameAlreadyStarted: 'The game has already started.',
  errorHostOnly: 'Only the host can do that.',
  errorMinimumPlayers: 'At least {minimum} players are required to start.',
  errorTunnelUnauthorized: 'Only the host device can start the tunnel.',
  errorTunnelStartup: 'The tunnel could not be started. Check the host connection and try again.',
  errorIllegalIntent: 'Invalid request. Please refresh the page and try again.',
  errorInvalidGameAction: "You can't do that right now.",
  errorGameNotStarted: 'The game has not started yet.',
  errorRoomFull: 'This room is full.',
  errorInvalidName: `Enter a nickname of 1–${MAX_NICKNAME_CHARACTERS} characters.`,
  chooseAction: 'Choose an action',
  errorRateLimited: 'Too many rooms created recently. Try again in a minute.',
  errorServerBusy: 'The server is full. Please try again later.',
  errorUnexpected: 'Something went wrong. Please try again.',
  gameStarted: 'Game started',
  playerEliminated: '{name} was eliminated',
  youEliminated: 'You were eliminated',
  challengeFailed: 'Challenge failed',
  challengeSucceeded: 'Challenge succeeded',
  influenceLostNotice: '{name} lost influence',
  youLostInfluence: 'You lost influence',
  winner: '{name} wins',
  youWin: 'You win',
  winnerMarker: 'Winner',
  yourTurn: 'Your turn',
  waitingForAction: '{name} is choosing an action',
  waitingForChallenge: 'Other players are deciding whether to challenge',
  waitingForBlock: '{name} is deciding whether to block',
  waitingForBlockAny: 'Other players are deciding whether to block',
  waitingForShowdown: '{name} is choosing a card to reveal',
  waitingForLoss: '{name} is choosing an influence to lose',
  waitingForExchange: '{name} is exchanging cards',
  showdownTitle: '{challenger} challenges {claimant}’s',
  showdownTitleYou: '{challenger} challenges your',
  showdownTitleByYou: 'You challenge {claimant}’s',
  revealThis: 'Reveal this card',
  discardThis: 'Discard this card',
  showdownRevealOther: 'You have {role}. Discard the other card anyway?',
  discardAnyway: 'Discard anyway',
  back: 'Back',
  lossTitle: 'Choose an influence to lose',
  lossTitleCoup: '{name}’s coup',
  lossTitleAssassinate: '{name} assassinates you',
  rematch: 'Rematch',
  rematchConfirmation: 'AI players are still playing. A rematch ends this game without a winner.',
  confirmRematch: 'End it and rematch',
  waitingForRematch: 'Host {name} has not started a rematch yet',
  spectating: "You're watching this Game and will get a seat in the next one",
  watchingOnly: "You're watching",
  seatChoice: 'Play or watch',
  takeSeat: 'Play',
  watchOnly: 'Watch',
  spectatorJoined: '{name} is watching',
  selfMarker: ' (you)',
  selfName: 'you',
  eliminatedMarker: 'Out',
  targetedMarker: ', targeted',
  coinCount: '{count} coins',
  coinCountOne: '{count} coin',
  influenceCount: '{count} influence',
  chooseCoupTarget: 'Choose who to Coup',
  chooseAssassinateTarget: 'Choose who to Assassinate',
  chooseStealTarget: 'Choose who to Steal from',
  mandatoryCoup: 'With 10 or more coins, you must Coup.',
  challenge: 'Challenge',
  passChallenge: 'Do not challenge',
  blockWith: 'Block with {role}',
  passBlock: 'Do not block',
  challengeTip: 'Whoever is wrong loses influence',
  passChallengeTip: 'Let the claim stand',
  passBlockTip: 'Let the action go ahead',
  passBlockLosesInfluence: 'you lose an influence',
  passBlockLosesCoins: 'you lose {count} coins',
  challengePrompt: 'Challenge this claim?',
  challengeClaim: 'Challenge {name}’s {role} claim?',
  pickSeat: 'Pick a seat',
  seatTarget: '{action} → {name}',
  blockPrompt: 'Block this action?',
  reactionToggle: 'React',
  reactionTabPhrase: 'Phrases',
  reactionTabAnnouncement: 'Announce',
  reactionTabVerbalClaim: 'Verbal claim',
  reactionTabCallout: 'Call out',
  reactionHasLabel: "I'm the",
  reactionHasNotLabel: "I'm not the",
  reactionPickTarget: 'Choose a target for {action}',
  reactionPickPlayer: 'Choose a player to call out',
  reactionGameOverHint: 'The game is over. Phrases only.',
  reactionEliminatedHint: "You've been eliminated. Phrases only.",
  reactionDismiss: 'Hide',
  reactionLive: '{name}: {text}',
  phraseDoubt: 'Yeah, right.',
  phraseSure: 'You sure?',
  phraseDare: 'Go on, challenge me.',
  phraseHonest: "I'm an honest player.",
  phraseMercy: 'Have mercy.',
  phraseClose: 'That was close.',
  phraseRespect: 'Well played.',
  phraseGotcha: 'Gotcha.',
  announcementTake: "I'll take {action}.",
  announcementPlain: "I'll {action}.",
  announcementTargeted: "I'll {action} {target}.",
  announcementSteal: "I'll {action} from {target}.",
  verbalClaimHas: "I'm the {role}.",
  verbalClaimHasNot: "I'm not the {role}.",
  calloutStop: "Let's stop {target} first.",
  calloutBluff: '{target} is bluffing.',
  exchangePrompt: 'Choose {count} to keep', // 只剩一点影响力时 count 为 1，不写 cards 免得出现「1 cards」
  confirmKeep: 'Keep selected cards',
  cardBack: 'Hidden card',
  cardFace: '{role} card',
  cardRevealed: '{role} card (revealed)',
  cardPostGameHidden: '{role} card, not unveiled. Select it to unveil it to everyone',
  cardPostGameRevealed: '{role} card, unveiled',
  posterOpen: 'Share your win',
  posterTitle: 'Victory poster',
  closePoster: 'Close',
  posterVictory: 'VICTORY',
  posterPlayers: '{count} players',
  posterSolo: 'Solo Mode',
  posterMe: 'Me',
  posterLabel: 'Victory poster: {name} wins',
  creditSpace: '{name} on Bilibili',
  posterShare: 'Share',
  posterAlbum: 'Save to album',
  posterDownload: 'Save image',
  posterSaved: 'Saved',
  posterFailed: 'Could not save it. A screenshot works too.',
  showcaseDeal: 'Your hand',
  confirm: 'Confirm',
  timeToAct: '{time} remaining',
  expandLog: 'Expand details for {action}',
  collapseLog: 'Collapse details for {action}',
  narrationAction: '{actor} uses {action}',
  narrationTake: '{actor} takes {action}',
  narrationClaim: '{actor} claims {role} to {action}',
  narrationTarget: ', targeting {target}',
  narrationSeparator: '; ',
  narrationBlock: '{blocker} blocks with {role}',
  logChallenge: '{challenger} challenges {target}',
  logChallengeFailed: '{claimant} shows {role}; the challenge fails and {loser} loses influence',
  logChallengeSucceeded: 'The challenge succeeds and {loser} loses influence',
  logBlock: '{blocker} blocks with {role}',
  logInfluenceLost: '{player} reveals {role}',
  logEliminated: '{player} is eliminated',
  logGameOver: '{winner} wins',
  logPostGameRevealed: '{player} unveils {role}',
  logCoinsChanged: '{player} now has {coins} coins',
  logCoinsChangedOne: '{player} now has {coins} coin',
  logExchangeDrew: '{player} draws {count} cards',
} as const;

export type MessageKey = keyof typeof english;

// 电脑玩家各强度的名字：选项上的，和徽标上的
export const STRENGTH_LABEL = { standard: 'standardStrength', strong: 'strongStrength', deductive: 'deductiveStrength' } as const satisfies Record<Strength, MessageKey>;
export const COMPUTER_LABEL = { standard: 'computerPlayer', strong: 'strongComputerPlayer', deductive: 'deductiveComputerPlayer' } as const satisfies Record<Strength, MessageKey>;

const simplifiedChinese = {
  appTitle: '政变 Coup',
  settings: '设置',
  rules: '规则',
  closeRules: '关闭规则',
  leaveRoom: '离开房间',
  leaveConfirmation: '确认离开房间？牌局中离开将视为弃权。',
  confirmLeave: '确认离开',
  leaveGame: '离开牌局',
  leaveGameConfirmation: '确认离开牌局？离开将视为弃权。',
  confirmLeaveGame: '确认离开',
  cancel: '取消',
  settingsTitle: '设置',
  credits: '制作人员',
  close: '关闭',
  creditsLoading: '正在加载制作人员名单',
  creditsEmpty: '暂无制作人员署名。',
  creditsUnavailable: '制作人员名单加载失败，请稍后重试。',
  language: '语言',
  cardStyle: '牌面风格',
  cardStyleDefault: '默认',
  cardStyleTotem: '图腾',
  cardStyleCourt: '宫廷',
  motionLevel: '动效',
  motionFull: '完整',
  motionLite: '精简',
  motionOff: '关闭',
  music: '声音',
  musicVolume: '总音量',
  effects: '牌桌音效',
  mute: '静音',
  musicPiece: '曲目',
  musicPieceJazz: '爵士',
  musicPieceTango: '探戈',
  musicLoading: '正在加载「{piece}」…',
  musicLoadFailed: '「{piece}」加载失败。',
  duelSong: '决战时播放《雨爱》',
  shortcuts: '快捷键',
  shortcutsInRules: '查看快捷键',
  inviteAi: '邀请 AI',
  inviteAiHelp: '查看 AI 玩家的说明',
  copyInvite: '复制邀请',
  inviteAiTip: 'AI 玩家在你自己的 AI 客户端里运行。把邀请粘贴给它，它就会加入。',
  musicCredits: '音乐素材',
  saxSamples: '次中音萨克斯采样：MTG（freesound.org），SFZ 制作：kinwie',
  rulesTitle: '规则说明',
  quickRules: '简要规则',
  fullRules: '详细规则',
  rulesLevel: '规则详细程度',
  rolesTitle: '角色与金币',
  nickname: '昵称',
  nicknamePlaceholder: '你的昵称',
  createRoom: '创建房间',
  quickJoin: '快速加入',
  openRoomCount: '{count} 个公开',
  or: '或',
  roomCode: '房间码',
  roomCodePlaceholder: '6 位房间码',
  joinRoom: '加入房间',
  soloMode: '单人',
  multiplayerMode: '多人',
  tutorial: '教程',
  startTutorial: '开始教程',
  rulesTutorialPitch: '没玩过政变？',
  backToMenu: '返回菜单',
  continueTutorial: '继续',
  tutorialIntro: '老王驾崩，王位空着。宫里有三方势力：你、Ada 和 Alan，都想趁乱夺权。\n各家都暗中收买了朝臣，谁也不知道别人手里握着谁。金币能买一次刺杀，攒够了能发动政变。\n只要没人拆穿，谎话和真话一样管用。最后还有朝臣撑腰的那一方，拿下宫廷。',
  beginTutorial: '开始',
  tutorialIntroTwo: '你拿下了宫廷，可 Ada 和 Alan 都还在。\n一夜之间，两家又各自收买了新的朝臣，谎也撒得更像了。\n谁手里握着谁，又没人知道了。',
  tutorialNightOne: '第一夜',
  tutorialNightTwo: '第二夜',
  gotIt: '知道了',
  soloSeats: '人数（含你）',
  soloStrength: '电脑玩家强度',
  soloName: '你',
  inviteLink: '加入链接',
  copied: '已复制',
  copyFailed: '复制失败',
  copy: '复制',
  share: '分享',
  qrCode: '二维码',
  qrCodeTitle: '扫码加入',
  qrCodeLoading: '正在生成二维码',
  qrCodeFailed: '二维码生成失败，请稍后重试。',
  qrCodeHint: '用 B站 App 扫一扫，进入房间 {code}',
  tunnelStarting: '正在启动隧道',
  generateInviteLink: '生成加入链接',
  playersCount: '玩家 {count}/{maximum}',
  previousWinner: '上局获胜者',
  offline: '离线',
  startGame: '开始游戏',
  notEnoughPlayers: '人数不足',
  waitingForStart: '房主 {name} 尚未开始游戏',
  computerPlayer: '电脑玩家',
  aiPlayer: 'AI 玩家 · {model}',
  roomWins: '{count} 胜',
  strongComputerPlayer: '进阶电脑玩家',
  deductiveComputerPlayer: '推理电脑玩家',
  addComputer: '添加电脑玩家',
  computerStrength: '{name} 的强度',
  standardStrength: '普通',
  strongStrength: '进阶',
  deductiveStrength: '推理',
  removeComputer: '移除 {name}',
  kickPlayer: '把 {name} 移出房间',
  remove: '移出',
  blockedAction: '{blocker} 用{role}阻挡{action}',
  roomVisibility: '房间可见度',
  privateRoom: '私密',
  openRoom: '公开',
  leftRoomNotice: '你已离开房间。',
  refreshNotice: '游戏已更新，请刷新页面。',
  updatingNotice: '游戏正在更新，请稍后再来。',
  offlineNotice: '正在重连',
  retryEntryNotice: '连接中断了，请再试一次。',
  restoreFailedNotice: '原来的房间已经不在了。',
  leftGameNotice: '你已离开牌局。',
  replacedRoomNotice: '你的座位已由其他标签页或设备接管。',
  kickedRoomNotice: '房主把你移出了房间。',
  errorRoomNotFound: '找不到这个房间。',
  errorGameAlreadyStarted: '牌局已经开始。',
  errorHostOnly: '只有房主可以这样做。',
  errorMinimumPlayers: '至少需要 {minimum} 名玩家才能开始。',
  errorTunnelUnauthorized: '只有主机设备可以启动隧道。',
  errorTunnelStartup: '隧道启动失败，请检查主机网络后重试。',
  errorIllegalIntent: '请求无效，请刷新页面后重试。',
  errorInvalidGameAction: '当前不能这样做。',
  errorGameNotStarted: '牌局尚未开始。',
  errorRoomFull: '房间已满。',
  errorInvalidName: `请输入 1～${MAX_NICKNAME_CHARACTERS} 个字符的昵称。`,
  chooseAction: '选择行动',
  errorRateLimited: '最近创建的房间过多，请一分钟后再试。',
  errorServerBusy: '服务器房间已满，请稍后再试。',
  errorUnexpected: '发生错误，请重试。',
  gameStarted: '牌局开始',
  playerEliminated: '{name} 被淘汰',
  youEliminated: '你被淘汰',
  challengeFailed: '质疑失败',
  challengeSucceeded: '质疑成功',
  influenceLostNotice: '{name} 失去影响力',
  youLostInfluence: '你失去影响力',
  winner: '{name} 获胜',
  youWin: '你获胜',
  winnerMarker: '获胜者',
  yourTurn: '轮到你了',
  waitingForAction: '{name} 正在选择行动',
  waitingForChallenge: '其他玩家正在考虑是否质疑',
  waitingForBlock: '{name} 正在考虑是否阻挡',
  waitingForBlockAny: '其他玩家正在考虑是否阻挡',
  waitingForShowdown: '{name} 正在选择翻开哪张牌',
  waitingForLoss: '{name} 正在选择要失去的影响力',
  waitingForExchange: '{name} 正在交换手牌',
  showdownTitle: '{challenger} 质疑 {claimant} 的',
  showdownTitleYou: '{challenger} 质疑你的',
  showdownTitleByYou: '你质疑 {claimant} 的',
  revealThis: '翻开这张',
  discardThis: '弃掉这张',
  showdownRevealOther: '你有{role}，仍要弃掉另一张？',
  discardAnyway: '仍然弃掉',
  back: '返回',
  lossTitle: '选择要失去的影响力',
  lossTitleCoup: '{name} 发动政变',
  lossTitleAssassinate: '{name} 暗杀你',
  rematch: '再来一局',
  rematchConfirmation: 'AI 玩家还在打。再来一局会中途结束这局牌局，没有获胜者。',
  confirmRematch: '结束并再来一局',
  waitingForRematch: '房主 {name} 尚未发起再来一局',
  spectating: '你在观战，下一局开始时入座',
  watchingOnly: '你在观战',
  seatChoice: '入座或只观战',
  takeSeat: '入座',
  watchOnly: '只观战',
  spectatorJoined: '{name} 进来观战',
  selfMarker: '（你）',
  selfName: '你',
  eliminatedMarker: '出局',
  targetedMarker: '，被针对',
  coinCount: '{count} 金币',
  coinCountOne: '{count} 金币',
  influenceCount: '{count} 影响力',
  chooseCoupTarget: '选择政变目标',
  chooseAssassinateTarget: '选择暗杀目标',
  chooseStealTarget: '选择偷窃目标',
  mandatoryCoup: '金币达到 10 枚，必须政变。',
  challenge: '质疑',
  passChallenge: '不质疑',
  blockWith: '用{role}阻挡',
  passBlock: '不阻挡',
  challengeTip: '说错的一方失去影响力',
  passChallengeTip: '放过这个声称',
  passBlockTip: '让这个行动生效',
  passBlockLosesInfluence: '你会失去一点影响力',
  passBlockLosesCoins: '你会失去 {count} 金币',
  challengePrompt: '质疑此声称？',
  challengeClaim: '质疑{name}的{role}？',
  pickSeat: '点选对手的座位',
  seatTarget: '{action} → {name}',
  blockPrompt: '阻挡此行动？',
  reactionToggle: '表态',
  reactionTabPhrase: '短语',
  reactionTabAnnouncement: '行动预告',
  reactionTabVerbalClaim: '口头声称',
  reactionTabCallout: '点名',
  reactionHasLabel: '我有',
  reactionHasNotLabel: '我没有',
  reactionPickTarget: '预告{action}，选择目标',
  reactionPickPlayer: '选择要点名的玩家',
  reactionGameOverHint: '牌局已结束，只能用短语',
  reactionEliminatedHint: '你已被淘汰，只能用短语',
  reactionDismiss: '收起',
  reactionLive: '{name}：{text}',
  phraseDoubt: '我信你个鬼',
  phraseSure: '你确定？',
  phraseDare: '来质疑我啊',
  phraseHonest: '我是老实人',
  phraseMercy: '手下留情',
  phraseClose: '好险',
  phraseRespect: '佩服',
  phraseGotcha: '抓到你了',
  announcementTake: '我要拿{action}',
  announcementPlain: '我要{action}',
  announcementTargeted: '我要{action} {target}',
  announcementSteal: '我要{action} {target}',
  verbalClaimHas: '我有{role}',
  verbalClaimHasNot: '我没有{role}',
  calloutStop: '先对付 {target}',
  calloutBluff: '{target} 在诈唬',
  exchangePrompt: '选择保留 {count} 张牌',
  confirmKeep: '确认保留',
  cardBack: '暗牌',
  cardFace: '{role}牌',
  cardRevealed: '{role}牌（已翻开）',
  cardPostGameHidden: '{role}牌，未揭晓，选中即向所有人揭晓',
  cardPostGameRevealed: '{role}牌，已揭晓',
  posterOpen: '分享战绩',
  posterTitle: '战绩图',
  closePoster: '关闭',
  posterVictory: '胜利',
  posterPlayers: '{count} 人局',
  posterSolo: '单人模式',
  posterMe: '我',
  posterLabel: '战绩图：{name} 获胜',
  creditSpace: '{name} 的 B站 空间',
  posterShare: '分享',
  posterAlbum: '保存到相册',
  posterDownload: '保存图片',
  posterSaved: '已保存',
  posterFailed: '没能保存，截图也可以',
  showcaseDeal: '你的手牌',
  confirm: '确认',
  timeToAct: '剩余 {time}',
  expandLog: '展开{action}的详情',
  collapseLog: '收起{action}的详情',
  narrationAction: '{actor} 发动{action}',
  narrationTake: '{actor} 拿{action}',
  narrationClaim: '{actor} 声称{role}发动{action}',
  narrationTarget: '，目标 {target}',
  narrationSeparator: '；',
  narrationBlock: '{blocker} 用{role}阻挡',
  logChallenge: '{challenger} 质疑 {target}',
  logChallengeFailed: '{claimant} 出示{role}，质疑失败，{loser} 失去影响力',
  logChallengeSucceeded: '质疑成功，{loser} 失去影响力',
  logBlock: '{blocker} 用{role}阻挡',
  logInfluenceLost: '{player} 翻开{role}',
  logEliminated: '{player} 被淘汰',
  logGameOver: '{winner} 获胜',
  logPostGameRevealed: '{player} 揭晓{role}',
  logCoinsChanged: '{player} 现有 {coins} 金币',
  logCoinsChangedOne: '{player} 现有 {coins} 金币',
  logExchangeDrew: '{player} 抽取 {count} 张牌',
} as const satisfies Record<MessageKey, string>;

const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  'zh-CN': simplifiedChinese,
  en: english,
};

interface MessageValues {
  musicLoading: { piece: string };
  musicLoadFailed: { piece: string };
  playersCount: { count: number; maximum: number };
  qrCodeHint: { code: string };
  waitingForStart: { name: string };
  errorMinimumPlayers: { minimum: number };
  removeComputer: { name: string };
  kickPlayer: { name: string };
  blockedAction: { blocker: string; role: string; action: string };
  aiPlayer: { model: string };
  roomWins: { count: number };
  computerStrength: { name: string };
  winner: { name: string };
  playerEliminated: { name: string };
  influenceLostNotice: { name: string };
  waitingForAction: { name: string };
  waitingForBlock: { name: string };
  waitingForShowdown: { name: string };
  waitingForLoss: { name: string };
  waitingForExchange: { name: string };
  showdownTitle: { challenger: string; claimant: string };
  showdownTitleYou: { challenger: string };
  showdownTitleByYou: { claimant: string };
  showdownRevealOther: { role: string };
  lossTitleCoup: { name: string };
  lossTitleAssassinate: { name: string };
  waitingForRematch: { name: string };
  spectatorJoined: { name: string };
  openRoomCount: { count: number };
  coinCount: { count: number };
  coinCountOne: { count: number };
  influenceCount: { count: number };
  blockWith: { role: string };
  reactionPickTarget: { action: string };
  reactionLive: { name: string; text: string };
  exchangePrompt: { count: number };
  cardFace: { role: string };
  cardRevealed: { role: string };
  cardPostGameHidden: { role: string };
  cardPostGameRevealed: { role: string };
  posterPlayers: { count: number };
  posterLabel: { name: string };
  creditSpace: { name: string };
  timeToAct: { time: string };
  passBlockLosesCoins: { count: number };
  expandLog: { action: string };
  collapseLog: { action: string };
  narrationAction: { actor: string; action: string };
  narrationTake: { actor: string; action: string };
  narrationClaim: { actor: string; role: string; action: string };
  narrationTarget: { target: string };
  narrationBlock: { blocker: string; role: string };
  challengeClaim: { name: string; role: string };
  seatTarget: { action: string; name: string };
  logChallenge: { challenger: string; target: string };
  logChallengeFailed: { claimant: string; role: string; loser: string };
  logChallengeSucceeded: { loser: string };
  logBlock: { blocker: string; role: string };
  logInfluenceLost: { player: string; role: string };
  logEliminated: { player: string };
  logGameOver: { winner: string };
  logPostGameRevealed: { player: string; role: string };
  logCoinsChanged: { player: string; coins: number };
  logExchangeDrew: { player: string; count: number };
}

type MessageArguments<Key extends MessageKey> = Key extends keyof MessageValues
  ? [values: MessageValues[Key]]
  : [];

function normalizeLocale(value: string | null | undefined): Locale | null {
  const language = value?.trim().replaceAll('_', '-').split('-')[0]?.toLowerCase();
  if (language === 'zh') return 'zh-CN';
  if (language === 'en') return 'en';
  return null;
}

export function detectLocale(preferredLanguages: readonly string[]): Locale {
  for (const preferredLanguage of preferredLanguages) {
    const locale = normalizeLocale(preferredLanguage);
    if (locale) return locale;
  }
  return 'en';
}

export function loadLocale(storage: LocaleStorage | null, preferredLanguages: readonly string[]): Locale {
  try {
    const stored = storage ? normalizeLocale(storage.getItem(STORAGE_KEY)) : null;
    if (stored) return stored;
  } catch {
    // Browsers may deny storage in private or embedded contexts; detection remains usable.
  }
  return detectLocale(preferredLanguages);
}

export function persistLocale(storage: LocaleStorage | null, locale: Locale): void {
  try {
    storage?.setItem(STORAGE_KEY, locale);
  } catch {
    // The active choice still applies for this page when persistence is unavailable.
  }
}

export function translate<Key extends MessageKey>(
  locale: Locale,
  key: Key,
  ...args: MessageArguments<Key>
): string {
  const values = args[0] as Record<string, string | number> | undefined;
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = values?.[name];
    return value === undefined ? placeholder : String(value);
  });
}

/** 与 translate 相同，但占位符换成调用方给的片段（不转成字符串），让界面能单独给某个词上色 */
export function translateParts<Part>(locale: Locale, key: MessageKey, parts: Record<string, Part>): Array<string | Part> {
  return dictionaries[locale][key]
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((chunk) => {
      const name = /^\{(\w+)\}$/.exec(chunk)?.[1];
      return name !== undefined && Object.hasOwn(parts, name) ? parts[name] : chunk;
    });
}

export function localizeServerError(locale: Locale, value: unknown): string {
  const error = parseServerError(value);
  switch (error.code) {
    case 'roomNotFound': return translate(locale, 'errorRoomNotFound');
    case 'gameAlreadyStarted': return translate(locale, 'errorGameAlreadyStarted');
    case 'hostOnly': return translate(locale, 'errorHostOnly');
    case 'minimumPlayers': return translate(locale, 'errorMinimumPlayers', error.params);
    case 'tunnelUnauthorized': return translate(locale, 'errorTunnelUnauthorized');
    case 'tunnelStartup': return translate(locale, 'errorTunnelStartup');
    case 'illegalIntent': return translate(locale, 'errorIllegalIntent');
    case 'invalidGameAction': return translate(locale, 'errorInvalidGameAction');
    case 'gameNotStarted': return translate(locale, 'errorGameNotStarted');
    case 'roomFull': return translate(locale, 'errorRoomFull');
    case 'toyAuth': return '请重新授权 B站身份后再试';
    case 'claudeOffline': return 'Claude 暂时离线';
    case 'invalidName': return translate(locale, 'errorInvalidName');
    case 'rateLimited': return translate(locale, 'errorRateLimited');
    case 'serverBusy': return translate(locale, 'errorServerBusy');
    case 'unexpected': return translate(locale, 'errorUnexpected');
  }
}

// 失去影响力 / 被淘汰点名到人；丢的是哪个角色，座位上翻开的牌已经看得到
export type NoticeDescriptor =
  | { key: 'gameStarted' | 'challengeFailed' | 'challengeSucceeded' }
  | { key: 'playerEliminated' | 'influenceLostNotice'; playerId: string }
  // 观战的人不在牌局里，按 id 查不到名字，直接带名字
  | { key: 'spectatorJoined'; name: string };

export function localizeNotice(locale: Locale, notice: NoticeDescriptor, me: string | undefined, nameOf: (id: string) => string): string {
  if (notice.key === 'spectatorJoined') return translate(locale, notice.key, { name: notice.name });
  if (!('playerId' in notice)) return translate(locale, notice.key);
  if (notice.playerId === me) return translate(locale, notice.key === 'playerEliminated' ? 'youEliminated' : 'youLostInfluence');
  return translate(locale, notice.key, { name: nameOf(notice.playerId) });
}

export function localizeCoinCount(locale: Locale, count: number): string {
  return translate(locale, count === 1 ? 'coinCountOne' : 'coinCount', { count });
}

// 讲解（ADR 0018）：教程每一步一条，按服务器给的步骤取。{角色} 换成按角色上色的角色名（narration.ts 的 describeLesson）。
// 只讲眼下发生了什么、背后的规则，锁定的选择讲为什么；该按哪个由金色按钮说，讲解不写「点某某」
const LESSONS: Record<Locale, Record<TutorialStepId, string>> = {
  'zh-CN': {
    deal: '你的两张暗牌{duke}和{assassin}就是影响力，两张都失去就出局。开局每人 2 金币，暗牌只有自己看得到。',
    income: '收入拿 1 金币，不用声称角色，所以没人能质疑或阻挡。',
    adaForeignAid: '行动按座位轮流，下一个是 Ada。每一招都写在牌桌中央和记录里。',
    blockForeignAid: 'Ada 用外援拿 2 金币，任何人都能声称{duke}来阻挡外援。你手里正好有{duke}，挡下它不必冒险。',
    blockStands: '阻挡也是一次声称，别人可以质疑你有没有{duke}。没人质疑，阻挡就成立，Ada 拿不到这 2 金币。',
    challengeAlan: 'Alan 声称{duke}征税拿 3 金币，任何人都可以质疑这个声称。质疑中说错的一方失去一点影响力。',
    alanCaught: 'Alan 要翻开一张牌证明自己有{duke}。翻开的不是{duke}，质疑就成功，那张牌成为明牌，他失去一点影响力。',
    assassinateAda: '暗杀要声称{assassin}、花 3 金币，让目标失去一点影响力，你正好有 3 金币。声称了角色，别人就可以质疑。',
    adaChallenges: '你声称了{assassin}，Ada 和 Alan 都可以质疑你。你真有这张牌，被质疑也不怕。',
    revealAssassin: 'Ada 质疑你的{assassin}，而你真有，翻开它就证明了声称。质疑失败，失去影响力的是 Ada。',
    adaLosesTwo: '质疑失败的 Ada 失去一点影响力，暗杀随后再让她失去一点，她就此出局。你翻开的{assassin}洗回牌堆，补摸了一张。',
    exchange: '你补到了{ambassador}。声称{ambassador}可以交换：先从牌堆摸两张，再留下和原来手牌一样多的牌。',
    exchangeAllowed: '交换也是声称，Alan 可以质疑你有没有{ambassador}。没人质疑，你就从牌堆摸两张。',
    keepCards: '你摸到{assassin}和{duke}，留下{duke}和{assassin}，后面征税和暗杀都用得上。另两张洗回牌堆，别人看不到你留了什么。',
    alanIncome: '你手里换成了{duke}和{assassin}，只有你知道。下一个行动的是 Alan。',
    stealBluff: '你没有{captain}，也可以诈称它偷窃 Alan 2 金币，这就是诈唬。诈唬没被质疑，就和真的一样生效。',
    alanChallengesSteal: '诈唬一旦被质疑就会露馅。Alan 可以质疑你有没有{captain}。',
    bluffCaught: 'Alan 质疑了你，你没有{captain}，要失去一点影响力。留下{duke}还能继续征税，所以失去的是{assassin}。',
    alanAssassinates: '诈唬失败，你失去{assassin}只剩{duke}，偷窃也没有生效。下一个行动的是 Alan。',
    allowAssassination: 'Alan 声称{assassin}暗杀你，你只剩一点影响力。想保住它只能质疑或阻挡，两条路输了都会出局，这里选择阻挡。',
    contessaBluff: '{contessa}能阻挡暗杀。你没有{contessa}，但阻挡也可以诈唬，没人质疑就成立。',
    bluffStands: '你诈称{contessa}阻挡了暗杀。Alan 若质疑，你没有{contessa}就会出局。',
    tax: 'Alan 没有质疑，诈唬成功，暗杀被挡下。征税要声称{duke}，拿 3 金币，攒到 7 金币就能政变。',
    taxAllowed: '你真有{duke}，被质疑也不怕。Alan 可以质疑，也可以放过。',
    taxAgain: '每个人的金币都公开，大家都看得到你有 3 金币，离政变还差多少。',
    taxAgainAllowed: '征税、偷窃、暗杀和交换要声称角色，收入、外援和政变不用。Alan 仍可以质疑你的{duke}。',
    taxForCoup: '政变要 7 金币，你有 6 金币，还差 1 金币。',
    taxForCoupAllowed: '回合开始时有 10 金币或更多，就必须政变。你现在有 9 金币，下回合就能政变。',
    coup: '政变花 7 金币让目标失去一点影响力，不能质疑也不能阻挡。Alan 只剩一点影响力，政变就能让他出局。',
    alanOut: 'Alan 失去最后一点影响力，就此出局。',
    won: '只剩你还有影响力，你赢了这局。接下来可以打单人或多人模式，也可以接着打第二夜。',
    nightTwoDeal: '你两张暗牌都是{assassin}，而整副牌里每个角色只有 3 张。',
    foreignAidRead: '外援不用声称角色，但任何人都能声称{duke}挡下它。',
    adaBlocksAid: '你拿外援，Ada 和 Alan 都可以声称{duke}来阻挡。',
    trustAdaDuke: 'Ada 声称{duke}阻挡，你手里没有任何反证。质疑输了丢一点影响力，赢了也只拿回 2 金币，不划算。',
    adaStealsAlan: '阻挡成立，Ada 这一局声称过{duke}。每个人声称过什么，后面都用得上。',
    watchSteal: 'Ada 声称{captain}偷 Alan 的金币。目标不是你，挡不挡由 Alan 决定。',
    alanLetsSteal: 'Alan 是目标，可以声称{captain}或{ambassador}挡下偷窃。',
    challengeAmbassador: 'Alan 刚才眼看金币被偷也没挡，多半没有{captain}和{ambassador}，现在却声称{ambassador}交换，前后对不上。',
    alanCaughtLying: 'Alan 要翻开一张牌证明自己有{ambassador}。',
    countAssassins: 'Alan 翻出的是{assassin}，诈唬被抓。你手里两张，加上他亮出的这张，3 张{assassin}都有了下落。',
    adaAssassinates: '下一个是 Ada，她有 4 金币，够一次暗杀。',
    challengeCertain: 'Ada 声称{assassin}暗杀你，可 3 张{assassin}都有了下落，她手里不可能还有。',
    adaCaughtLying: 'Ada 要翻开一张牌证明自己有{assassin}，她翻不出来。',
    finishAda: 'Ada 失去{captain}，暗杀作废，金币退还。她只剩一张牌，声称过的只有{duke}，而{duke}挡不了暗杀。',
    alanChallengesYou: '你声称了{assassin}，Ada 和 Alan 都可以质疑你。',
    revealForAlan: 'Alan 只剩一点影响力，没有任何根据就赌你没有{assassin}。你真有，质疑失败的是他。',
    bothOut: 'Alan 出局，你的{assassin}洗回牌堆、补摸一张。暗杀照常结算，Ada 挡不了。',
    nightTwoWon: '只剩你还有影响力，你赢了。Ada 和 Alan 这回都没留下朝臣，宫廷还是你的。',
  },
  en: {
    deal: 'Your hidden cards, {duke} and {assassin}, are your influence; lose both and you are out. Everyone starts with 2 coins, and only you see your cards.',
    income: 'Income takes 1 coin without claiming a role, so nobody can challenge or block it.',
    adaForeignAid: 'Turns go around the table, and Ada is next. Every move shows in the middle of the table and in the log.',
    blockForeignAid: 'Ada takes Foreign Aid for 2 coins, and anyone claiming {duke} can block it. You really hold the {duke}, so blocking is safe.',
    blockStands: 'A block is a claim too, so others may challenge your {duke}. If nobody does, the block stands and Ada gets nothing.',
    challengeAlan: 'Alan claims {duke} to Tax for 3 coins, and anyone may challenge the claim. In a challenge, whoever turns out wrong loses one influence.',
    alanCaught: 'Alan must reveal a card to prove the {duke}. If it is not a {duke}, the challenge succeeds and he loses that card.',
    assassinateAda: 'Assassinate claims {assassin} and costs 3 coins to make a player lose one influence; you have exactly 3. Like every role claim, it can be challenged.',
    adaChallenges: "You claimed {assassin}, so Ada or Alan may challenge you. You hold the real card, so a challenge can't hurt you.",
    revealAssassin: 'Ada challenges your {assassin}, and you really hold it, so revealing it proves the claim. Her challenge fails and she loses influence instead.',
    adaLosesTwo: 'Ada loses one influence for the failed challenge and one to the assassination, so she is out. Your {assassin} went back to the Deck for a new card.',
    exchange: 'You drew an {ambassador}. Claiming it lets you Exchange: draw two cards from the Deck, then keep as many as you had.',
    exchangeAllowed: 'Exchange is a claim too, so Alan may challenge your {ambassador}. If he lets it pass, you draw two cards.',
    keepCards: 'You drew an {assassin} and a {duke}; keeping {duke} and {assassin} sets up Tax and Assassinate. The other two go back unseen.',
    alanIncome: 'Your hand is now {duke} and {assassin}, and only you know it. Alan moves next.',
    stealBluff: 'You have no {captain}, but you may still claim one to Steal 2 coins from Alan; that is a bluff. Unchallenged, a bluff works like the truth.',
    alanChallengesSteal: 'A challenged bluff is exposed. Alan may now challenge your {captain}.',
    bluffCaught: 'Alan challenged and you have no {captain}, so you lose one influence. Keeping the {duke} lets you go on taxing, so the {assassin} goes.',
    alanAssassinates: 'The bluff failed: you lost the {assassin}, keep only the {duke}, and the Steal did nothing. Alan moves next.',
    allowAssassination: 'Alan claims {assassin} to take your last influence. Only a challenge or a block can save it, and both are risky; here you block.',
    contessaBluff: 'The {contessa} blocks an assassination. You have none, but a block can be a bluff too, and it stands unless challenged.',
    bluffStands: 'You bluffed the {contessa} to block the assassination. If Alan challenges, you have none to reveal and you are out.',
    tax: 'Alan let it stand, so the bluff worked and the assassination is blocked. Tax claims {duke} for 3 coins, and 7 coins pay for a Coup.',
    taxAllowed: "You really hold the {duke}, so a challenge can't hurt you. Alan may challenge or let it pass.",
    taxAgain: 'Coins are public, so everyone can see you have 3 and how far you are from a Coup.',
    taxAgainAllowed: 'Tax, Steal, Assassinate and Exchange need a claim; Income, Foreign Aid and Coup do not. Alan may still challenge your {duke}.',
    taxForCoup: 'A Coup costs 7 coins and you have 6, one short.',
    taxForCoupAllowed: 'Starting a turn with 10 or more coins, you must Coup. You have 9, enough for a Coup next turn.',
    coup: 'A Coup costs 7 coins and makes a player lose one influence; nobody can challenge or block it. Alan has one influence left, so this puts him out.',
    alanOut: 'Losing his last influence puts Alan out.',
    won: 'You are the only player with influence left, so you win. Try Solo or Multiplayer next, or go on to Night 2.',
    nightTwoDeal: 'Both your hidden cards are {assassin}, and the Deck has only 3 of each role.',
    foreignAidRead: 'Foreign Aid claims no role, but anyone claiming {duke} can block it.',
    adaBlocksAid: 'You take Foreign Aid, and Ada or Alan may claim {duke} to block it.',
    trustAdaDuke: 'Ada claims {duke} to block, and nothing so far says otherwise. A wrong challenge costs influence; a right one only wins back 2 coins.',
    adaStealsAlan: 'The block stands, and Ada has now claimed {duke}. What each player has claimed will matter later.',
    watchSteal: "Ada claims {captain} to Steal from Alan. The coins aren't yours, so blocking is Alan's call.",
    alanLetsSteal: 'Alan is the target and could block by claiming {captain} or {ambassador}.',
    challengeAmbassador: 'Alan just let his coins go without blocking, so he likely holds no {captain} or {ambassador}. Now he claims {ambassador}.',
    alanCaughtLying: 'Alan must reveal a card to prove the {ambassador}.',
    countAssassins: "Alan revealed an {assassin}, so he was bluffing. You hold two and his is face up: that's all three {assassin}.",
    adaAssassinates: 'Ada is next, and with 4 coins she can afford an assassination.',
    challengeCertain: "Ada claims {assassin} to assassinate you, but all three are accounted for, so she can't hold one.",
    adaCaughtLying: "Ada must reveal a card to prove the {assassin}, and she can't.",
    finishAda: "Ada loses her {captain}; the assassination is off and refunded. She has one card left, and {duke}, her only claim, can't block an assassination.",
    alanChallengesYou: 'You claimed {assassin}, so Ada or Alan may challenge you.',
    revealForAlan: 'Alan bets his last influence, with no evidence, that you have no {assassin}. You do, so his challenge fails.',
    bothOut: "Alan is out, and your {assassin} goes back for a new card. The assassination still resolves, and Ada can't block it.",
    nightTwoWon: 'You are the only player with influence left, so you win. Ada and Alan have no allies left this time, and the court stays yours.',
  },
};

export const lessonText = (locale: Locale, step: TutorialStepId): string => LESSONS[locale][step];
