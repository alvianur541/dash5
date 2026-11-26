interface GreetingContext {
  name: string;
  date?: Date;
}

export function getGreeting({ name }: GreetingContext): string {
  return `Halo ${name}, mau cek apa?`;
}

export function splitLastWord(text: string): [string, string] {
  const trimmed = text.trimEnd();
  const i = trimmed.lastIndexOf(' ');
  return i < 0 ? ['', trimmed] : [trimmed.slice(0, i + 1), trimmed.slice(i + 1)];
}
