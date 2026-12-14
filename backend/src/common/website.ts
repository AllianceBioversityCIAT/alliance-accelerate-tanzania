import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, ValidationArguments, registerDecorator } from 'class-validator';

/**
 * The one definition of "valid website" (pabra-display-changes FR-1, NFR-2;
 * design §4 `common/website.ts`, DD-1).
 *
 * Every intake path that takes a website goes through {@link toStoredWebsite}:
 * the admin DTOs and the registration DTO via {@link Website}, and the template
 * import by calling the function directly. The frontend link guard is the second
 * line of defence, never the rule.
 *
 * The value ends up in an `href` on a public page, so the order of the checks is
 * the security property (JD-1): a value that carries ANY scheme is accepted only
 * if it is `http(s)://`, and is rejected at that step, BEFORE a scheme-less value
 * gets `https://` prepended. Prefixing first would turn `mailto:a@b.org` into the
 * valid-looking `https://mailto:a@b.org/`.
 */

/** `Actor.website` is `VARCHAR(255)`; the bound applies to the STORED form (JD-7). */
export const WEBSITE_MAX_LENGTH = 255;

/**
 * Why a value was rejected. A stable code, so a test can tell WHICH check fired
 * (several scheme-bearing values would also fail a later check if the order broke).
 */
export type WebsiteRejectionCode =
  | 'not-text'
  | 'whitespace'
  | 'protocol-relative'
  | 'scheme'
  | 'malformed'
  | 'credentials'
  | 'host'
  | 'ip-host'
  | 'too-long';

export const WEBSITE_REJECTION_MESSAGES: Readonly<Record<WebsiteRejectionCode, string>> = {
  'not-text': 'Website must be text.',
  whitespace: 'Website must not contain spaces, tabs or line breaks.',
  'protocol-relative':
    'Website must start with http:// or https://, or be a plain domain such as www.example.org.',
  scheme:
    'Website must start with http:// or https://, or be a plain domain such as www.example.org.',
  malformed: 'Website is not a valid address. Use a form such as www.example.org or https://example.org.',
  credentials: 'Website must not contain a user name or password.',
  host: 'Website must use a full domain name such as example.org.',
  'ip-host': 'Website must use a domain name, not an IP address.',
  'too-long': `Website must be at most ${WEBSITE_MAX_LENGTH} characters.`,
};

/**
 * `value` is the stored form, or `null` for "no website" (an empty value).
 * `ok: false` carries the rejection `code` and a human-readable `message`.
 */
export type WebsiteResult =
  | { ok: true; value: string | null }
  | { ok: false; code: WebsiteRejectionCode; message: string };

const WHITESPACE_OR_CONTROL = /[\s\p{Cc}]/u;
/** RFC 3986 scheme followed by `:`. Note `example.org:8080` and `localhost:3000` match. */
const HAS_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const HTTP_SCHEME_WITH_AUTHORITY = /^https?:\/\//i;
/** Dotted-quad, after the parser has canonicalized `127.1` and `2130706433` to it. */
const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function reject(code: WebsiteRejectionCode): WebsiteResult {
  return { ok: false, code, message: WEBSITE_REJECTION_MESSAGES[code] };
}

/**
 * Normalize a raw website to its stored form, or say why it is not acceptable.
 *
 * `null` / `undefined` / blank → `{ ok: true, value: null }` (no website).
 * The stored form is the platform parser's `href` — scheme and host lower-cased,
 * an IDN host in punycode, `/` for a bare host — so what is validated is exactly
 * what is stored (JD-6).
 */
export function toStoredWebsite(raw: unknown): WebsiteResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return reject('not-text');

  // (1) Trim; empty means "no website".
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };

  // (2) Whitespace or control characters left inside. The URL parser silently
  // strips tabs and newlines, so without this `https://x.o<TAB>rg` would be stored.
  if (WHITESPACE_OR_CONTROL.test(trimmed)) return reject('whitespace');

  // (3) Protocol-relative.
  if (trimmed.startsWith('//')) return reject('protocol-relative');

  // (4) Scheme check BEFORE any prefix: a value with a scheme must be http(s)://.
  const hasScheme = HAS_SCHEME.test(trimmed);
  if (hasScheme && !HTTP_SCHEME_WITH_AUTHORITY.test(trimmed)) return reject('scheme');

  // (5) Only a value with no scheme gets https:// prepended.
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  // (6) Parse and check what the parser read.
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return reject('malformed');
  }
  // Unreachable while (4) and (5) hold; kept so the scheme rule survives a regression there.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return reject('scheme');
  if (url.username !== '' || url.password !== '') return reject('credentials');
  const { hostname } = url;
  if (hostname.startsWith('[') || IPV4_LITERAL.test(hostname)) return reject('ip-host');
  const labels = hostname.split('.');
  if (labels.length < 2 || labels.some((label) => label === '')) return reject('host');

  // (7) The stored form is the parser's own serialization.
  const stored = url.href;

  // (8) The bound is on the stored form, not on what was typed.
  if (stored.length > WEBSITE_MAX_LENGTH) return reject('too-long');

  return { ok: true, value: stored };
}

/** Fails with the rejection reason for the offending value. `null`/`undefined` are skipped by `IsOptional`. */
function IsStoredWebsite() {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStoredWebsite',
      target: object.constructor,
      propertyName,
      validator: {
        validate(value: unknown): boolean {
          return toStoredWebsite(value).ok;
        },
        defaultMessage(args: ValidationArguments): string {
          const result = toStoredWebsite(args.value);
          return result.ok ? WEBSITE_REJECTION_MESSAGES.malformed : result.message;
        },
      },
    });
  };
}

/**
 * DTO property decorator for an optional website. `@Transform` normalizes to the
 * stored form (an empty value becomes `null`; an omitted one stays omitted, so a
 * partial update never clears the website); on rejection it leaves the raw value
 * in place so the validator reports the reason on the `website` field.
 */
export function Website() {
  return applyDecorators(
    IsOptional(),
    Transform(({ value }: { value: unknown }) => {
      if (value === undefined) return value;
      const result = toStoredWebsite(value);
      return result.ok ? result.value : value;
    }),
    IsStoredWebsite(),
  );
}
