const TRAVEL = /\b(?:trafel|travel(?:ling|ing)?|tracks?|crawler)(?:nya|ny)?\b/i;
const LEFT = /\b(?:kiri|lh|left)\b/i;
const RIGHT = /\b(?:kanan|rh|right)\b/i;
const OTHER = /\b(?:sebelahnya|sisi lain|satunya|other|opposite)\b/i;
const SINGLE = /\b(?:satu|one|single|only (?:the )?(?:left|right))\s+(?:travel\s+)?(?:tuas|handle|pedal|lever|sisi|side|track)\b/i;
const TOGETHER = /\b(?:ikut(?:an)?(?:\s+(?:ber)?(?:gerak|jalan|putar|muter|maju|mundur)|(?=\s*[?.!]*$))|(?:juga|jg)\s+(?:bergerak|jalan|gerak)|(?:bergerak|jalan|gerak|maju|mundur)\s+(?:juga|jg|bareng|bersamaan|sendiri)|(?:moves?|travels?|runs?)\s+(?:too|also)|also\s+(?:moves?|travels?|runs?))\b/i;
const BOTH = /\b(?:both (?:sides|tracks|travel motors|crawlers) (?:move|travel|run|operate|rotate)|(?:opposite|other) (?:track|side|travel motor) (?:moves|travels|runs|rotates)|kedua (?:sisi|track) (?:bergerak|jalan))\b/i;

export function travelEvidence(content: string): 'match' | 'context' | undefined {
  const heading = content.trimStart().split('\n', 1)[0];
  if (crossTravel(heading) && !/\b(?:slow\w*|mistrack\w*|stopped|lambat)\b/i.test(heading)) return 'match';
  if (/troubleshoot|mistrack|\bT-\d+\b|slow|stop|weak|fault|test|inspection/i.test(heading)) return;
  if (TRAVEL.test(heading) && /\b(?:lever|pedal|control|pilot|circuit|operation|valve)\b/i.test(heading)) return 'context';
}

export function crossTravel(text: string): boolean {
  if (!TRAVEL.test(text) || /\b(?:tidak|tdk|ngga?k?|gak?|gk|tak|not|never)\s+(?:ikut\w*|move\w*|gerak|bergerak|jalan)\b/i.test(text)) return false;
  if (/\b(?:kedua|dua|both) (?:travel )?(?:tuas|handle|pedal|lever)s?\b/i.test(text)) return false;
  const paired = (LEFT.test(text) && RIGHT.test(text)) || OTHER.test(text) || SINGLE.test(text);
  return (paired && TOGETHER.test(text)) || (SINGLE.test(text) && BOTH.test(text));
}
