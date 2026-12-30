// Without signs that look alike (0 O, 1 l I): people copy these from paper onto a tablet
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
const ALL = SETS.join('');
const LENGTH = 10;

/** Password with capital and small letters and digits, made from the numbers the source gives on each attempt. */
export function passwordFrom(source: (attempt: number) => Uint32Array): string {
  for (let attempt = 0; ; attempt += 1) {
    const password = Array.from(source(attempt).slice(0, LENGTH), (n) => ALL[n % ALL.length]).join('');
    if (SETS.every((set) => [...password].some((c) => set.includes(c)))) return password;
  }
}

export const newPassword = (): string => passwordFrom(() => crypto.getRandomValues(new Uint32Array(LENGTH)));
