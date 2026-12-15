declare module 'pokersolver' {
  export class Hand {
    readonly name: string;
    readonly descr: string;
    readonly rank: number;
    static solve(cards: string[]): Hand;
    static winners(hands: Hand[]): Hand[];
  }
}
