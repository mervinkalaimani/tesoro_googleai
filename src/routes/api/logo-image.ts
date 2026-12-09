import { createFileRoute } from "@tanstack/react-router";

import { parseUrl } from "@/routes/api/car-from-url";

/**
 * A logo picked from a web image search, fetched for the browser.
 *
 * Every logo is kept as a 200×72 WebP the browser draws on a canvas, and a
 * canvas will not hand back the pixels of a picture from another site that
 * sends no CORS headers — which is most of them. So the image comes through
 * here, from this origin, and is converted on the page.
 *
 * Admins only (it is the logo editor's), images only, up to 5 MB, and every
 * redirect is checked against the same private-address rule as the first URL.
 */
const MAX = 5 * 1024 * 1024;

async function handler({ request }: { request: Request }) {
  const { json, requireAdmin, tooMany } = await import("@/lib/api-guard");
  const got = await requireAdmin(request);
  if (got.refused) return got.refused;
  const slow = tooMany(`logo-image:${got.caller.uid}`, 60, 60_000);
  if (slow) return slow;

  let url = parseUrl(new URL(request.url).searchParams.get("url"));
  if (!url) return json({ error: "That is not a web address." }, 400);

  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; TesoroBot/1.0)", accept: "image/*" },
    }).catch(() => null);
    if (!res) return json({ error: "That picture could not be reached." }, 502);
    if (res.status >= 300 && res.status < 400) {
      const next = parseUrl(new URL(res.headers.get("location") || "", url).toString());
      if (!next) return json({ error: "That picture redirects somewhere it cannot go." }, 400);
      url = next;
      continue;
    }
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!res.ok || !type.startsWith("image/")) {
      return json({ error: "That link is not a picture the site will hand over." }, 502);
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX) return json({ error: "That picture is over 5 MB." }, 413);
    return new Response(buf, {
      headers: { "content-type": type, "cache-control": "private, max-age=3600" },
    });
  }
  return json({ error: "Too many redirects." }, 400);
}

export const Route = createFileRoute("/api/logo-image")({
  server: { handlers: { GET: handler } },
});
