// Server-side database client that bypasses row-level security (Neon owner role).
// Only for trusted server code — never import from client code.
import { adminDb } from "@/lib/neon.server";

let _admin: ReturnType<typeof adminDb> | undefined;

export const supabaseAdmin = new Proxy({} as ReturnType<typeof adminDb>, {
  get(_, prop, receiver) {
    _admin ??= adminDb();
    return Reflect.get(_admin, prop, receiver);
  },
});
