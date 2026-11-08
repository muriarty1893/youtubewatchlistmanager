import { WlmError } from './errors';

export interface ApisidCookies {
  sapisid: string | null; // SAPISID
  sapisid1p: string | null; // __Secure-1PAPISID
  sapisid3p: string | null; // __Secure-3PAPISID
}

export async function sha1Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Builds the Authorization header YouTube's web client sends for signed-in requests. */
export async function buildAuthorization(c: ApisidCookies, origin: string, nowSec: number): Promise<string> {
  const parts: Array<[string, string | null]> = [
    ['SAPISIDHASH', c.sapisid],
    ['SAPISID1PHASH', c.sapisid1p],
    ['SAPISID3PHASH', c.sapisid3p],
  ];
  const out: string[] = [];
  for (const [label, cookie] of parts) {
    if (cookie === null) continue;
    out.push(`${label} ${nowSec}_${await sha1Hex(`${nowSec} ${cookie} ${origin}`)}`);
  }
  if (out.length === 0) {
    throw new WlmError('NotLoggedIn', 'No YouTube sign-in cookies found. Are you logged in to YouTube in Brave?');
  }
  return out.join(' ');
}
