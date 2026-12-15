interface GreetingContext {
  name: string;
}

export function getGreeting({ name }: GreetingContext): string {
  return `Welcome back, ${name}`;
}
