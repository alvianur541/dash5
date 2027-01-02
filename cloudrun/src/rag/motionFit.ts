export function symptomLabel(doc: string): string {
  const title = doc.split('\n', 1)[0];
  const symptom = doc.match(/^Symptom:\s*([^.]{1,300})/im)?.[1];
  if (symptom) return `${title} ${symptom.replace(/\s+/g, ' ')}`;
  const headings = /^Kategori: ENGINE MANUAL\b/m.test(doc)
    ? [...new Set([...doc.matchAll(/^# ([A-Z][A-Z ]{6,40})\s*$/gm)].map(m => m[1].trim()))].filter(h => !title.includes(h)) : [];
  return headings.length ? `${title} / ${headings.join(' / ')}` : title;
}

const systems = [/\bswing(?:ny|nya)?\b/i, /\b(?:travel|tracks?|crawler)(?:ny|nya)?\b/i, /\b(?:boom|arm|bucket|cylinders?|front attachment)(?:ny|nya)?\b/i];
const tools = [/\bboom(?:ny|nya)?\b/i, /\barm(?:ny|nya)?\b/i, /\bbucket(?:ny|nya)?\b/i];
const single = /\b(?:single(?: operation)?|tunggal|sendirian|tanpa (?:gerakan )?(?:lain|kombinasi))\b/i;
const combined = /\b(?:combined|kombinasi|gabungan|bersamaan|bareng)\b/i;
const side = /\b(?:kiri|kanan|left|right|lh|rh|sebelah|one side)\b/i;
const both = /\b(?:both|keduanya|kedua|dua sisi|kiri (?:dan )?kanan|kanan (?:dan )?kiri)\b/i;
const opposite = [ [/\barm roll[ -]?in\b/i, /\barm roll[ -]?out\b/i], [/\bbucket roll[ -]?in\b/i, /\bbucket roll[ -]?out\b/i], [/\bboom (?:raise|naik|up)\b/i, /\bboom (?:lower|turun|down)\b/i] ];

export function sistemLain(q: string, teks: string): boolean {
  const diminta = systems.filter(re => re.test(q));
  return diminta.length === 1 && !/\b(?:engine|rpm|all actuators?)\b/i.test(q) && !diminta[0].test(teks) && systems.some(re => re.test(teks));
}

export const unevenMotion = /\b(?:(?:ter)?sendat2?|(?:ter)?sentak2?|nyentak2?|patah[- ]patah|jerk(?:y|ing|s)?|intermittent(?:ly)?|stutter\w*|hesitat\w*)\b/i;
const speedOrStop = /\b(?:slow\w*|weak\w*|unmoving|stopped|lambat|lemot|lelet|pelan|lemah|macet|mati|berhenti|(?:tidak|tdk|ga|gak|nggak|ngga|tak)\s+(?:bisa|mau|kuat|jalan|(?:ber)?gerak|berputar)|not\s+(?:operated|mov\w*|rotat\w*))\b/i;

export function unevenOnly(q: string): boolean {
  return unevenMotion.test(q) && !speedOrStop.test(q.replace(/\b(?:bukan|tidak|gak?|nggak?|not)\s+(?:lambat|lemot|pelan|slow|lemah|macet|berhenti)\b/gi, ''));
}

export function motionConflict(q: string, doc: string): boolean {
  if (!/^Section:\s*TROUBLESHOOTING\b/i.test(doc)) return false;
  const label = symptomLabel(doc);
  const active = systems.filter(re => re.test(q));
  const together = combined.test(q.replace(/tanpa (?:gerakan )?kombinasi/gi, ''));
  if (active.length && unevenMotion.test(label) && !speedOrStop.test(label) && speedOrStop.test(q)
    && !unevenMotion.test(q) && !/\b(?:bunyi|berisik|noise|kasar|rough|noisy)\b/i.test(q)) return true;
  if (active.length && (speedOrStop.test(label) || unevenMotion.test(label))) {
    if (unevenOnly(q) && !unevenMotion.test(label)) return true;
    if (combined.test(label) && !single.test(label) && !together) return true;
    if (together && (active.length > 1 || /\b(?:combined|kombinasi|gabungan)\b/i.test(q)) && !single.test(q) && !combined.test(label) && active.some(re => re.test(label))) return true;
  }
  if (active.length !== 1 || /\b(?:engine|rpm|all actuators?)\b/i.test(q)) return false;
  if (!active[0].test(label) && systems.some(re => re.test(label))) return true;
  const functions = tools.filter(re => re.test(q));
  if (functions.length === 1 && tools.some(re => re.test(label)) && !functions[0].test(label)) return true;
  if (/\b(?:melorot|turun sendiri|drift\w*)\b/i.test(q) && !/\b(?:drift\w*|creep\w*|settle\w*|lowers? by itself)\b/i.test(label)
    && /\b(?:slow\w*|weak|unmoving|not operated)\b/i.test(label) && !/\b(?:dan|juga|and|also)\b/i.test(q)) return true;
  if (single.test(q) && !together && combined.test(label) && !single.test(label)) return true;
  if (active[0] === systems[1]) {
    if (side.test(q) && !both.test(q) && !/\b(?:kiri|left|lh)\b.*\b(?:kanan|right|rh)\b|\b(?:kanan|right|rh)\b.*\b(?:kiri|left|lh)\b/i.test(q) && /\bboth (?:right and left )?tracks?\b/i.test(label)) return true;
    if (both.test(q) && /\bone side track\b/i.test(label)) return true;
  }
  return opposite.some(([a,b]) => a.test(q) !== b.test(q) && a.test(label) !== b.test(label) && a.test(q) !== a.test(label));
}
