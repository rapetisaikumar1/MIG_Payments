/** Same rules as `passwordSchema` in src/lib/validators.ts (kept client-side for live hints). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_RULES_HINT = "At least 10 characters, with a letter and a number.";

export type PasswordRule = { id: string; label: string; met: boolean };

export function passwordRules(value: string): PasswordRule[] {
  return [
    { id: "length", label: `${PASSWORD_MIN_LENGTH}+ characters`, met: value.length >= PASSWORD_MIN_LENGTH },
    { id: "letter", label: "A letter", met: /[A-Za-z]/.test(value) },
    { id: "number", label: "A number", met: /[0-9]/.test(value) },
  ];
}

export function isValidPassword(value: string): boolean {
  return value.length <= 200 && passwordRules(value).every((rule) => rule.met);
}

// No look-alike characters (0/O, 1/l/I) so the password survives being read aloud or retyped.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Random password from the browser CSPRNG (rejection sampling, no modulo bias). Always has a letter and a digit. */
export function generatePassword(length = 16): string {
  const limit = 256 - (256 % ALPHABET.length);
  for (;;) {
    let value = "";
    while (value.length < length) {
      const bytes = new Uint8Array(length * 2);
      crypto.getRandomValues(bytes);
      for (const byte of bytes) {
        if (byte < limit && value.length < length) value += ALPHABET[byte % ALPHABET.length];
      }
    }
    if (/[A-Za-z]/.test(value) && /[0-9]/.test(value)) return value;
  }
}
