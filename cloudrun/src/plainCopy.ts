function literalPartCodes(line: string): string {
  if (!/\bHitachi\b/i.test(line)) return line;
  const short = line
    .replace(/\bHitachi(?:[ \t]+[a-z]+){0,3}[ \t]+Parts?[ \t]*\((PS|HPA|HPB)\)/gi, '$1')
    .replace(/\b(PS|HPA|HPB)[ \t]*\(Hitachi(?:[ \t]+[a-z]+){0,3}[ \t]+Parts?\)/gi, '$1');
  if (!short.includes('|')) return short;
  const suffixes = [...short.matchAll(/\d(PS|HPA|HPB)\b/g)];
  if (suffixes.length !== 1) return short;
  return short.replace(/(\|[ \t]*)Hitachi Select(?:ed)? Parts(?=[ \t]*\|)/gi, `$1${suffixes[0][1]}`);
}

export function plainCopy(text: string): string {
  if (/Hitachi/i.test(text) && /(?:PS|HP[AB])\b/i.test(text)) {
    text = text.split(/(```[\s\S]*?(?:```|$))/g).map((block, i) =>
      i % 2 ? block : block.split('\n').map(literalPartCodes).join('\n')).join('');
  }
  if (!/[—✨🚀💡👉🔹🌟🎯]/u.test(text)) return text;
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+)/g).map((part, i) => {
    if (i % 2) return part;
    return part.replace(/[✨🚀💡👉🔹🌟🎯]\uFE0F?[ \t]*/gu, '')
      .replace(/(\|[ \t]*)—(?=[ \t]*\|)/g, '$1-')
      .replace(/(\d[ \t]*)—(?=[ \t]*[+−-]?\d)/g, '$1–')
      .replace(/(:(?:\*\*)?[ \t]*)—+[ \t]*(?=\n|$)/g, '$1-')
      .replace(/(:(?:\*\*)?)[ \t]*—+[ \t]*/g, '$1 ')
      .replace(/[ \t]*—+[ \t]*/g, ': ');
  }).join('');
}
