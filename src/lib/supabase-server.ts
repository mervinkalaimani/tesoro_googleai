import { adminDb } from "@/lib/neon.server";
import type { PostgrestClient } from "@supabase/postgrest-js";
import { makeRest } from "@/integrations/supabase/rest";

/**
 * The server's two ways to reach the database, and the question "who is asking".
 *
 * (The file keeps its old name so the routes importing it need no edits; the
 * database behind it is Neon now.)
 */

/** Acts as the deployment: owner connection, row-level security does not apply. */
export function serverSupabase() {
  return adminDb();
}

export type Caller = {
  uid: string;
  /** Whether this account is on Pro today, straight from the database. */
  isPro: boolean;
  /** Their own session token, for anything that must be written as them. */
  token: string;
};

/**
 * A client that acts as the caller rather than as the deployment.
 *
 * Needed by anything that writes through a security definer function keyed on
 * auth.uid(): the server's own client has no session, so auth.uid() there is
 * null. Goes through the Neon Data API with the caller's own Clerk token.
 */
// Untyped on purpose: it also calls functions newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function callerSupabase(token: string): PostgrestClient<any> {
  return makeRest(async () => token) as unknown as PostgrestClient<any>;
}

/**
 * Who sent this request, from the bearer token they sent with it.
 *
 * Null for no token, a token that does not verify, or an account the users
 * table does not know. The tier is read through `is_tesoro_pro`, the same
 * function the RLS policies use, so there is one answer to "is this account Pro".
 */
export async function callerFrom(request: Request): Promise<Caller | null> {
  const header = request.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const db = adminDb();
  const { data, error } = await db.auth.getUser(token);
  const uid = data.user?.id;
  if (error || !uid) {
    console.warn(`[caller] token not accepted: ${error?.message ?? "no user returned"}`);
    return null;
  }

  const { data: pro } = await db.rpc("is_tesoro_pro", { _uid: uid });
  return { uid, isPro: pro === true, token };
}
