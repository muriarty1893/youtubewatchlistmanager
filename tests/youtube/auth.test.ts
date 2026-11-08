import { expect, test } from 'vitest';
import { readCookie } from '../../src/youtube/cookies';
import { buildAuthorization } from '../../src/youtube/auth';

const jar = 'a=1; SAPISID=TESTSAPISID/abc; __Secure-3PAPISID=x=y';
const origin = 'https://www.youtube.com';

test('readCookie', () => {
  expect(readCookie(jar, 'SAPISID')).toBe('TESTSAPISID/abc');
  expect(readCookie(jar, '__Secure-3PAPISID')).toBe('x=y');
  expect(readCookie('SAPISIDX=1', 'SAPISID')).toBeNull();
  expect(readCookie('', 'SAPISID')).toBeNull();
});

test('builds all three hashes', async () => {
  expect(
    await buildAuthorization(
      { sapisid: 'TESTSAPISID/abc', sapisid1p: 'TEST1P/abc', sapisid3p: 'TEST3P/abc' },
      origin,
      1700000000,
    ),
  ).toBe(
    'SAPISIDHASH 1700000000_023c6b8ea0fa22f57f2b51573aba7e268ac00e9d ' +
      'SAPISID1PHASH 1700000000_831ee5daddee89e773db08b2917a65934c95edb6 ' +
      'SAPISID3PHASH 1700000000_caa08d140a31019d3c5a5bd12e3cca82db22f33c',
  );
});

test('only present cookies', async () => {
  expect(
    await buildAuthorization({ sapisid: 'TESTSAPISID/abc', sapisid1p: null, sapisid3p: null }, origin, 1700000000),
  ).toBe('SAPISIDHASH 1700000000_023c6b8ea0fa22f57f2b51573aba7e268ac00e9d');
});

test('no cookies → NotLoggedIn', async () => {
  await expect(
    buildAuthorization({ sapisid: null, sapisid1p: null, sapisid3p: null }, origin, 1),
  ).rejects.toMatchObject({ name: 'NotLoggedIn' });
});
