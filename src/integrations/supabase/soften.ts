/**
 * When the hosting plan blocks the project (egress quota, spend cap), Supabase answers every call
 * with a message meant for the project owner. Every screen shows a request's error as it comes, so
 * it is reworded here, once, for whoever is using the app.
 */
const RESTRICTED = /Service for this project is restricted[^"]*/g;
export async function softenRestricted(res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = await res.clone().text();
  if (!RESTRICTED.test(body)) return res;
  RESTRICTED.lastIndex = 0;
  return new Response(body.replace(RESTRICTED, "Currently unavailable. Please try again later."), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

/** Plain fetch, with that message reworded: for clients that need no other fetch wrapper. */
export const softFetch: typeof fetch = (input, init) => fetch(input, init).then(softenRestricted);
