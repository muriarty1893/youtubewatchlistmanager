// Command ids: 16 random bytes as hex. crypto.getRandomValues works in the PhoneBox panel, which is not a
// secure context (crypto.randomUUID is not available there).
export function newCommandId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
