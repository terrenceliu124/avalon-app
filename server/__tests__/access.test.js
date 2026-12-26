const { issueToken, validToken, validPasskey } = require('../access');

test('tokens are scoped to a room and player and excluded from room serialization', () => {
  const room = { code: 'TEST' };
  const token = issueToken(room, 'Ada');
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(JSON.stringify(room)).toEqual('{"code":"TEST"}');
  expect(validToken(room, 'Ada', token)).toBe(true);
  expect(validToken(room, 'Ben', token)).toBe(false);
  expect(validToken({ ...room }, 'Ada', token)).toBe(false);
  expect(validToken(room, 'Ada', undefined)).toBe(false);
  expect(validToken(room, 'Ada', {})).toBe(false);
});

test('replacing a credential invalidates only that seat’s previous token', () => {
  const room = {};
  const oldToken = issueToken(room, 'Ada');
  const other = issueToken(room, 'Ben');
  const newToken = issueToken(room, 'Ada');
  expect(validToken(room, 'Ada', oldToken)).toBe(false);
  expect(validToken(room, 'Ada', newToken)).toBe(true);
  expect(validToken(room, 'Ben', other)).toBe(true);
});

describe('administrator passkey', () => {
  const original = process.env.DEV_PASSKEY;
  afterEach(() => {
    if (original === undefined) delete process.env.DEV_PASSKEY;
    else process.env.DEV_PASSKEY = original;
  });

  test('fails closed when missing or blank', () => {
    delete process.env.DEV_PASSKEY;
    expect(validPasskey(undefined)).toBe(false);
    process.env.DEV_PASSKEY = '  ';
    expect(validPasskey('  ')).toBe(false);
    expect(validPasskey('')).toBe(false);
  });

  test('accepts only matching strings', () => {
    process.env.DEV_PASSKEY = 'test-value';
    expect(validPasskey('test-value')).toBe(true);
    expect(validPasskey('test-valüe')).toBe(false);
    expect(validPasskey(['test-value'])).toBe(false);
  });
});

test('only a matching retry can recover repeated lost rotations until acknowledged', () => {
  const { credentials, confirmReceipt } = require('../access');
  const room = {};
  const initial = credentials(room, 'Ada');
  const id = 'a'.repeat(48);
  credentials(room, 'Ada', id);
  const last = credentials(room, 'Ada', id);
  expect(validToken(room, 'Ada', initial.rejoinToken)).toBe(false);
  expect(validToken(room, 'Ada', initial.rejoinToken, 'b'.repeat(48))).toBe(false);
  expect(validToken(room, 'Ada', initial.rejoinToken, id)).toBe(true);
  confirmReceipt(room, 'Ada', last.rejoinToken);
  expect(validToken(room, 'Ada', initial.rejoinToken, id)).toBe(false);
});

test('persistent recovery credentials cannot be used as live tokens and expire', () => {
  const { credentials } = require('../access');
  const room = {};
  const { resumeToken, expiresAt } = credentials(room, 'Ada');
  expect(validToken(room, 'Ada', resumeToken)).toBe(false);
  expect(validToken(room, 'Ada', resumeToken, undefined, true)).toBe(true);
  jest.useFakeTimers();
  try {
    jest.setSystemTime(expiresAt);
    expect(validToken(room, 'Ada', resumeToken, undefined, true)).toBe(false);
  } finally { jest.useRealTimers(); }
});
