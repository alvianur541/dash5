interface GreetingContext {
  name: string;
  date?: Date;
}

const jamWib = (date: Date): number =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(date)) % 24;

export function salamWaktu(date: Date = new Date()): string {
  const jam = jamWib(date);
  if (jam >= 4 && jam < 11) return 'pagi';
  if (jam >= 11 && jam < 15) return 'siang';
  if (jam >= 15 && jam < 18) return 'sore';
  return 'malam';
}

export function getGreeting({ name, date = new Date() }: GreetingContext): string {
  const salam = `Selamat ${salamWaktu(date)}`;
  return name.trim() ? `${salam}, ${name.trim()}` : salam;
}

export const WELCOME_HINT = 'Ketik keluhan, fault code, atau part yang dicari. Bisa juga kirim foto monitor.';
