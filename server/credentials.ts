import crypto from 'node:crypto';
import fs from 'node:fs';
import { newPassword, passwordFrom } from '../src/lib/password.ts';

/**
 * Passwords are checked against their hash. The administrator also hands them out on a printed list,
 * so a second copy is kept encrypted; the key stays in its own file and never goes into a backup.
 */
export function createPasswordVault(keyFile: string) {
  let key: Buffer | null = null;
  const loadKey = (): Buffer => {
    if (key) return key;
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    return key;
  };
  return {
    seal(password: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', loadKey(), iv);
      const body = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), body].map((b) => b.toString('hex')).join(':');
    },
    /** Null when there is no copy, or it was made with the key of another server. */
    open(sealed: unknown): string | null {
      if (typeof sealed !== 'string') return null;
      try {
        const [iv, tag, body] = sealed.split(':').map((x) => Buffer.from(x, 'hex'));
        const decipher = crypto.createDecipheriv('aes-256-gcm', loadKey(), iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}

/**
 * First password of somebody on the staff list. It follows from the server's secret, so when the data is lost
 * the same password comes back and the lists already handed out stay valid. Random without a strong secret.
 */
export function staffPassword(secret: string | undefined, uid: string): string {
  if (!secret || secret.length < 32) return newPassword();
  return passwordFrom((attempt) => {
    const digest = crypto.createHmac('sha512', secret).update(`staff-password:${uid}:${attempt}`).digest();
    return Uint32Array.from({ length: 16 }, (_, i) => digest.readUInt32BE(i * 4));
  });
}

/** "Xakimov Obodbek" → "xakimov"; with the first name too when the family name is shared. */
export function newLogin(name: string, others: string[], taken: (login: string) => boolean): string {
  const words = (s: string) => (s.toLowerCase().replace(/[^a-z\s]/g, '').match(/[a-z]{3,}/g) ?? ['xodim']);
  const [family, first] = words(name);
  const shared = others.some((o) => words(o)[0] === family);
  const base = shared && first ? `${family}.${first}` : family;
  let login = base;
  for (let n = 2; taken(login); n += 1) login = `${base}${n}`;
  return login;
}
