import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { toStoredWebsite, Website, WEBSITE_MAX_LENGTH } from './website';

/**
 * T-2 — `toStoredWebsite` is the single definition of "valid website"
 * (pabra-display-changes FR-1, NFR-2, design §4 `common/website.ts`).
 *
 * Every expected string below is a LITERAL taken from design §13, confirmed once
 * against the platform parser with `node -e "new URL(…).href"` — never computed by
 * calling `toStoredWebsite` (KZ-011). The scheme rows assert WHICH rejection
 * fired (`code`), because most of them would be rejected anyway by a later check
 * if the scheme check were moved after the `https://` prefix (JD-1): the code is
 * what makes "rejected BEFORE any prefix" observable.
 */

function stored(raw: unknown): string | null {
  const result = toStoredWebsite(raw);
  if (!result.ok) throw new Error(`expected accepted, got ${result.code}: ${result.message}`);
  return result.value;
}

/** A path long enough that the stored form is exactly `length` characters. */
function storedFormOfLength(length: number): string {
  const prefix = 'https://x.org/';
  return prefix + 'a'.repeat(length - prefix.length);
}

describe('toStoredWebsite — accepted values and their stored form (Scenarios 1.1, 1.2)', () => {
  it.each<[string, string]>([
    ['https://seeds.example.org', 'https://seeds.example.org/'],
    ['www.seeds.example.org', 'https://www.seeds.example.org/'],
    ['example.org', 'https://example.org/'],
    ['HTTPS://Seeds.Example.org', 'https://seeds.example.org/'],
    ['HTTP://X.ORG', 'http://x.org/'],
    ['  https://seeds.example.org/about?x=1  ', 'https://seeds.example.org/about?x=1'],
    ['www.x.org/a?b=c', 'https://www.x.org/a?b=c'],
    ['https://x.org:8080', 'https://x.org:8080/'],
    // The parser collapses the slashes (Node 22.23.4).
    ['https:////x.org', 'https://x.org/'],
    // A backslash is read as `/`, so there is no user information: the host is x.org.
    ['https://x.org\\@evil.com', 'https://x.org/@evil.com'],
    // An IDN host is stored in punycode.
    ['https://bücher.example', 'https://xn--bcher-kva.example/'],
  ])('%j is stored as %j', (raw, expected) => {
    expect(toStoredWebsite(raw)).toEqual({ ok: true, value: expected });
  });

  it('is idempotent: re-running a stored form returns the same string', () => {
    for (const raw of [
      'https://seeds.example.org',
      'www.seeds.example.org',
      'HTTP://X.ORG',
      'https://bücher.example',
      'https://x.org\\@evil.com',
    ]) {
      const once = stored(raw);
      expect(stored(once)).toBe(once);
    }
  });

  it('accepts a stored form of exactly 255 characters (Scenario 1.4 bound)', () => {
    const raw = storedFormOfLength(WEBSITE_MAX_LENGTH);
    expect(raw).toHaveLength(255);
    expect(toStoredWebsite(raw)).toEqual({ ok: true, value: raw });
  });
});

describe('toStoredWebsite — an empty value is stored as no website (FR-1)', () => {
  it.each<[string, unknown]>([
    ['the empty string', ''],
    ['spaces only', '   '],
    ['tabs and newlines only', '\t\n \r\n'],
    ['null', null],
    ['undefined', undefined],
  ])('%s → null', (_label, raw) => {
    expect(toStoredWebsite(raw)).toEqual({ ok: true, value: null });
  });
});

describe('toStoredWebsite — a scheme other than http(s) is rejected BEFORE any prefix (Scenario 1.3, JD-1)', () => {
  it.each<string>([
    'javascript:alert(1)',
    'javascript:alert(1)@evil.com',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://x.org',
    'mailto:a@b.org',
    // `host:port` reads as a scheme, so such a site must be typed with `https://`.
    'example.org:8080',
    'localhost:3000',
    // `http(s):` must be followed by `//`.
    'https:/x.org',
    'https:x.org',
  ])('%j → code "scheme"', (raw) => {
    expect(toStoredWebsite(raw)).toMatchObject({ ok: false, code: 'scheme' });
  });

  it('never returns a prefixed form for a scheme-bearing value', () => {
    // If the prefix ran first, `mailto:a@b.org` would be read as the userinfo of
    // `https://mailto:a@b.org/`. The rejection reason must be the scheme, not userinfo.
    const result = toStoredWebsite('mailto:a@b.org');
    expect(result.ok).toBe(false);
    expect(result).not.toMatchObject({ code: 'credentials' });
  });
});

describe('toStoredWebsite — other rejections (Scenario 1.4)', () => {
  it.each<[string, string]>([
    ['//evil.com', 'protocol-relative'],
    ['//', 'protocol-relative'],
    ['https://google.com@evil.com', 'credentials'],
    ['google.com@evil.com', 'credentials'],
    ['https://user:pw@x.org', 'credentials'],
    ['https://', 'malformed'],
    ['https://x.org:abc', 'malformed'],
    ['not a url', 'whitespace'],
    ['https://x .org', 'whitespace'],
    ['https://x.o\trg', 'whitespace'],
    ['https://x.org/a\nb', 'whitespace'],
    ['https://x.org/\u0000', 'whitespace'],
    ['https://x.org/a b', 'whitespace'],
    ['https://./', 'host'],
    ['https://a..b', 'host'],
    ['https://x.', 'host'],
    ['localhost', 'host'],
    ['https://localhost', 'host'],
    ['notaurl', 'host'],
    ['http://127.0.0.1', 'ip-host'],
    ['127.0.0.1', 'ip-host'],
    ['https://127.1', 'ip-host'],
    ['https://2130706433', 'ip-host'],
    ['https://[::1]', 'ip-host'],
  ])('%j → code %j', (raw, code) => {
    expect(toStoredWebsite(raw)).toMatchObject({ ok: false, code });
  });

  it('rejects a stored form of 256 characters', () => {
    expect(toStoredWebsite(storedFormOfLength(WEBSITE_MAX_LENGTH + 1))).toMatchObject({
      ok: false,
      code: 'too-long',
    });
  });

  it('counts the stored form, not the typed value (JD-7)', () => {
    // A typed bare host of 247 characters is under 255, but its stored form is
    // `https://` + 247 + `/` = 256 characters, so it is rejected. At 246 typed
    // characters the stored form is exactly 255 and is accepted.
    const typed247 = `${'a'.repeat(243)}.org`;
    const typed246 = `${'a'.repeat(242)}.org`;
    expect(typed247).toHaveLength(247);
    expect(typed246).toHaveLength(246);
    expect(toStoredWebsite(typed247)).toMatchObject({ ok: false, code: 'too-long' });
    expect(stored(typed246)).toHaveLength(255);
  });

  it.each<[string, unknown]>([
    ['a number', 5],
    ['an object', {}],
    ['an array', ['https://x.org']],
    ['a boolean', true],
  ])('rejects %s as not text', (_label, raw) => {
    expect(toStoredWebsite(raw)).toMatchObject({ ok: false, code: 'not-text' });
  });

  it('carries a human-readable message for every rejection', () => {
    for (const raw of ['mailto:a@b.org', '//evil.com', 'https://a@b.org', 'https://', 'x', '127.0.0.1', 'a b', 5]) {
      const result = toStoredWebsite(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message.length).toBeGreaterThan(10);
    }
  });
});

describe('@Website() — the DTO decorator (Scenarios 1.1–1.4 at the field boundary)', () => {
  class Probe {
    @Website()
    website?: string | null;
  }

  const run = (body: Record<string, unknown>) => {
    const instance = plainToInstance(Probe, body);
    return { instance, errors: validateSync(instance) };
  };

  it('normalizes a bare domain to the stored form and passes validation', () => {
    const { instance, errors } = run({ website: 'Www.Seeds.Example.org' });
    expect(errors).toHaveLength(0);
    expect(instance.website).toBe('https://www.seeds.example.org/');
  });

  it('turns an empty value into null (no website) without an error', () => {
    const { instance, errors } = run({ website: '   ' });
    expect(errors).toHaveLength(0);
    expect(instance.website).toBeNull();
  });

  it('leaves an omitted value omitted, so a partial update does not clear the website', () => {
    const { instance, errors } = run({});
    expect(errors).toHaveLength(0);
    expect(instance.website).toBeUndefined();
  });

  it('keeps an explicit null as null', () => {
    const { instance, errors } = run({ website: null });
    expect(errors).toHaveLength(0);
    expect(instance.website).toBeNull();
  });

  it('on rejection leaves the raw value in place and reports the reason on the field', () => {
    const { instance, errors } = run({ website: 'javascript:alert(1)@evil.com' });
    expect(instance.website).toBe('javascript:alert(1)@evil.com');
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('website');
    const rejection = toStoredWebsite('javascript:alert(1)@evil.com');
    expect(rejection.ok).toBe(false);
    if (!rejection.ok) expect(Object.values(errors[0].constraints ?? {})).toEqual([rejection.message]);
  });

  it('rejects a non-string value', () => {
    const { errors } = run({ website: 5 });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('website');
  });
});
