export function readChoices(text: string) {
  if (text.length > 600) return null;
  const [heading, ...rows] = text.trim().split(/\r?\n/).filter(line => line.trim());
  const question = /^(?:Klarifikasi|Clarification): ([^<>[\]`*|\n]{4,160}\?)$/i.exec(heading)?.[1];
  if (!question || rows.length < 2 || rows.length > 4) return null;
  const options = rows.map(row => /^- ([\p{L}\p{N}][\p{L}\p{N} /(),'’+-]{1,85})$/u.exec(row.trim())?.[1] ?? '');
  if (options.some(s => !s || /\d{5}/.test(s)) || new Set(options.map(s => s.toLowerCase())).size !== rows.length) return null;
  return { question, options };
}
