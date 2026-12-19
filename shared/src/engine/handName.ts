const handNames = new Map([
  ['royal flush', '皇家同花顺'],
  ['straight flush', '同花顺'],
  ['four of a kind', '四条'],
  ['full house', '葫芦'],
  ['flush', '同花'],
  ['straight', '顺子'],
  ['three of a kind', '三条'],
  ['two pair', '两对'],
  ['pair', '一对'],
  ['one pair', '一对'],
  ['high card', '高牌'],
]);

/** Accept solver names, detailed descriptions and already localized results. */
export function formatHandNameZh(nameOrDescr: string): string {
  const name = nameOrDescr.split(',', 1)[0].trim();
  if (/^[\u4e00-\u9fff]+$/.test(name)) return name;
  // pokersolver describes high cards as "A High", "10 High", etc.
  if (/^(?:[2-9TJQKA]|10) high$/i.test(name)) return '高牌';
  return handNames.get(name.toLowerCase()) ?? '未知牌型';
}

/** Older history rows store one or more "nickname +amount(description)" entries. */
export function formatWinnersTextZh(text: string): string {
  return text.replace(/( \+\d+)\(([^()]+)\)(?=，|$)/g,
    (_, amount: string, hand: string) => `${amount}(${formatHandNameZh(hand)})`);
}
