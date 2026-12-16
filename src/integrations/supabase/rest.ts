import { PostgrestClient } from "@supabase/postgrest-js";
import { softenRestricted } from "./soften";
import type { Database } from "./types";

/** The Neon Data API: PostgREST in front of the database, trusting Clerk's JWKS. */
export const DATA_API_URL =
  import.meta.env.VITE_DATA_API_URL ||
  "https://ep-red-hall-bih42pw2.apirest.c-5.ap-southeast-1.aws.neon.tech/tesoro/rest/v1";

/** A query client that sends `getToken()` as the bearer; no token means the anonymous role. */
export function makeRest(getToken: () => Promise<string | null | undefined>) {
  return new PostgrestClient<Database>(DATA_API_URL, {
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      const token = await getToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      else {
        // The Data API has no anonymous role without a JWT, so the two calls the
        // sign-in / sign-up pages make before anyone is signed in go via the server.
        const m = String(input instanceof Request ? input.url : input).match(
          /\/rpc\/(email_for_login|tesoro_handle_available)(?:\?|$)/,
        );
        if (m) return fetch(`/api/auth/anon-rpc?fn=${m[1]}`, { ...init, headers });
      }
      return softenRestricted(await fetch(input, { ...init, headers }));
    },
  });
}
