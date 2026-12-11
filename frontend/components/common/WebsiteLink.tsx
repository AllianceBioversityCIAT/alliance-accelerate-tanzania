// WebsiteLink — an actor's website as a safe external link
// (pabra-display-changes FR-2 2.3/2.4/2.5, design.md §5.1, §6 XSS).
//
// A PURE function component — no hooks, no effects, no event handlers, no
// 'use client'. The map popup is built with `renderToString(<ActorPopup/>)`
// and bound into a Leaflet popup as static HTML (LeafletMap.tsx), so anything
// interactive here would silently never run there (P-17).
//
// Second line of defence: the server only stores `http(s)` values on every
// intake path, but a row written before that rule existed (or straight to the
// database) must not become an `href="javascript:…"`. So this renders nothing
// unless the value parses as an `http:`/`https:` URL.
//
// Token-driven: link colour and focus ring match the other in-app text links.
// `!text-primary` — the `!` is load-bearing in the popup: `leaflet.css`'s
// `.leaflet-container a { color: … }` (0,1,1) beats a plain utility (0,1,0),
// the same trap ActorPopup's "View Profile" anchor documents.
//
// `relative` is load-bearing too: the `sr-only` span is absolutely positioned,
// and without a positioned ancestor its containing block is far above the
// anchor, so `truncate`'s overflow clip never reaches it. For a host that
// overflows (a long website) the span then sits past the visible text and
// widens the whole PAGE (measured: /dashboard scrollWidth 694 at a 375px viewport).

/** The parsed URL when `value` is a usable `http(s)` website, else `null`. */
function parseHttpUrl(value: string | null | undefined): URL | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export default function WebsiteLink({ website }: Readonly<{ website: string | null | undefined }>) {
  const url = parseHttpUrl(website);
  if (url === null || typeof website !== 'string') return null;

  const host = url.host.replace(/^www\./i, '');

  return (
    <a
      href={website}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={website}
      className="relative inline-block max-w-full truncate rounded-sm align-bottom !text-primary underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {host}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
