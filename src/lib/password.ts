// Without signs that look alike (0 O, 1 l I): people copy these from paper onto a tablet
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
const ALL = SETS.join('');
const LENGTH = 10;

/** Random password with capital and small letters and digits. */
export function newPassword(): string {
  for (;;) {
    const password = Array.from(crypto.getRandomValues(new Uint32Array(LENGTH)), (n) => ALL[n % ALL.length]).join('');
    if (SETS.every((set) => [...password].some((c) => set.includes(c)))) return password;
  }
}
