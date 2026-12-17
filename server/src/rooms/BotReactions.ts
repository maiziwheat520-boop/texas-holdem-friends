import { randomBytes, randomInt } from 'node:crypto';
import {
  evaluateHandHint, type ChatMessage, type DeepStackPro, type InteractionId, type PokerTable,
} from '@texas/shared';

type Mood = 'happy' | 'tilted' | 'impressed' | 'calm';
type Reply = { mood: Mood; text: string };
type Bots = ReadonlyMap<string, DeepStackPro>;

const gifts: Record<InteractionId, Reply> = {
  flower: { mood: 'happy', text: '花收下啦，开心！' },
  egg: { mood: 'tilted', text: '哎哟！谁扔的蛋？' },
  tomato: { mood: 'tilted', text: '番茄糊脸了！😤' },
  cheers: { mood: 'happy', text: '走一个！🍻' },
  clap: { mood: 'happy', text: '谢谢捧场！😎' },
  sweat: { mood: 'calm', text: '呼，擦把汗先。' },
};

function chatReply(text: string, mood: Mood, style: DeepStackPro['style']): Reply {
  if (/偷鸡|诈唬|🤡|🐟/.test(text)) {
    return { mood: 'tilted', text: mood === 'happy' ? '哈哈，抓我试试！' : '谁偷鸡了？来抓！' };
  }
  if (/快点|快些|磨蹭/.test(text)) {
    return { mood: 'tilted', text: mood === 'tilted' ? '别催，正上头呢！' : '别催，让我想想。' };
  }
  if (/🍻|干杯/.test(text)) return gifts.cheers;
  if (/老板|大气|厉害|承让|谢谢|👍|👏|🌹|😄/.test(text)) {
    return { mood: 'happy', text: mood === 'tilted' ? '这话听着消气！' : '哈哈，你也不赖！' };
  }
  if (/手气|破产|😭|🙏/.test(text)) return { mood: 'calm', text: '下一手转运！' };
  if (/稳了|all[- ]?in|🔥|😎/i.test(text)) {
    return { mood: 'tilted', text: style === 'lag' ? '来，谁怕谁！' : '话别说太满哦。' };
  }
  const replies: Record<Mood, string> = {
    happy: '哈哈，接着聊！', tilted: '我还记着呢！', impressed: '刚才那手真硬！',
    calm: style === 'tight' ? '我先看看。' : '听着呢，继续。',
  };
  return { mood, text: replies[mood] };
}

/** Room-local table talk. Never mutate shared bot profiles or influence betting. */
export class BotReactions {
  private moods = new Map<string, { mood: Mood; until: number }>();
  private pending = new Map<NodeJS.Timeout, { id: string; kind: 'chat' | 'show' | 'prop' }>();
  private nextChatAt = 0;

  constructor(
    private table: PokerTable,
    private emit: (roomCode: string, message: ChatMessage) => void,
  ) {}

  private pickBot(bots: Bots) {
    const seated = [...bots].filter(([id]) => this.table.getPlayerById(id)?.connected);
    return seated.length ? seated[randomInt(seated.length)] : undefined;
  }

  chat(bots: Bots, text: string) {
    const now = Date.now();
    if (now < this.nextChatAt) return;
    const bot = this.pickBot(bots);
    if (!bot) return;
    const [id, profile] = bot;
    if ([...this.pending.values()].some(p => p.id === id)) return;
    this.nextChatAt = now + 5000;
    const previous = this.moods.get(id);
    const mood = previous && previous.until > now ? previous.mood : 'calm';
    const reply = chatReply(text, mood, profile.style);
    this.schedule(id, 'chat', reply, mood === reply.mood ? previous?.until : undefined);
  }

  show(bots: Bots, playerId: string) {
    const bot = this.pickBot(bots);
    const cards = this.table.getPlayerById(playerId)?.revealedCards;
    if (!bot || !cards) return;
    const [id, profile] = bot;
    const tier = evaluateHandHint(cards, this.table.communityCards)?.tier;
    const won = this.table.lastWinners.some(pot => pot.winners.some(w => w.playerId === playerId));
    // A voluntary reveal by a winner is only possible after an uncontested pot.
    if (won && tier === 'weak') {
      this.schedule(id, 'show', {
        mood: 'tilted', text: profile.style === 'lag' ? '偷鸡？下次抓你！' : '这手也敢偷鸡？',
      });
    } else if (tier === 'strong' || tier === 'monster') {
      this.schedule(id, 'show', { mood: 'impressed', text: '这牌确实硬！' });
    } else {
      this.schedule(id, 'show', { mood: 'calm', text: won ? '这手打得巧！' : '原来是这手啊。' });
    }
  }

  interaction(id: string, prop: InteractionId) {
    this.schedule(id, 'prop', gifts[prop]);
  }

  private schedule(id: string, kind: 'chat' | 'show' | 'prop', reply: Reply, until = Date.now() + 25000) {
    this.moods.set(id, { mood: reply.mood, until });
    // A personal response takes precedence over incidental chatter.
    this.cancel(p => p.id === id && (p.kind === 'chat' || p.kind === kind));
    const timer = setTimeout(() => {
      this.pending.delete(timer);
      const player = this.table.getPlayerById(id);
      if (!player?.connected) return;
      this.emit(this.table.roomCode, {
        id: randomBytes(8).toString('hex'), playerId: id, nickname: player.nickname,
        text: reply.text, timestamp: Date.now(),
      });
    }, randomInt(700, 1801));
    this.pending.set(timer, { id, kind });
  }

  private cancel(matches: (pending: { id: string; kind: string }) => boolean) {
    for (const [timer, pending] of this.pending) {
      if (!matches(pending)) continue;
      clearTimeout(timer);
      this.pending.delete(timer);
    }
  }

  startHand() {
    this.cancel(p => p.kind === 'show');
  }

  remove(id: string) {
    this.cancel(p => p.id === id);
    this.moods.delete(id);
  }

  reset() {
    this.cancel(() => true);
    this.moods.clear();
    this.nextChatAt = 0;
  }
}
