/**
 * The app's one database handle.
 *
 * It keeps the shape every caller already uses — `supabase.from()`, `.rpc()`,
 * `.auth.getSession()`, `.storage.from()` — but nothing here is Supabase now:
 * queries go to the Neon Data API, sign-in is Clerk, files are in R2. Keeping
 * the shape meant the ~60 call sites did not have to change.
 */
import { getClerk } from "@/lib/clerk";
import { makeRest } from "./rest";

export type User = {
  /** The app's uuid for this person (auth.users.id), not Clerk's id. */
  id: string;
  email?: string;
  phone?: string;
};
export type Session = { access_token: string; expires_at: number; user: User };

const browser = typeof window !== "undefined";

// Clerk id → app uuid, asked of the server once per page load.
const uids = new Map<string, Promise<string>>();

function uidFor(clerkId: string, token: string): Promise<string> {
  let p = uids.get(clerkId);
  if (!p) {
    p = fetch("/api/auth/sync", { method: "POST", headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as { id?: string } | null;
        if (!r.ok || !body?.id) throw new Error("Could not link this sign-in to an account.");
        return body.id;
      })
      .catch((e) => {
        uids.delete(clerkId);
        throw e;
      });
    uids.set(clerkId, p);
  }
  return p;
}

async function currentSession(): Promise<Session | null> {
  if (!browser) return null;
  const clerk = await getClerk();
  if (!clerk.session || !clerk.user) return null;
  const token = await clerk.session.getToken();
  if (!token) return null;
  const id = await uidFor(clerk.user.id, token);
  return {
    access_token: token,
    expires_at: Math.floor((clerk.session.expireAt?.getTime() ?? Date.now() + 3_600_000) / 1000),
    user: {
      id,
      email: clerk.user.primaryEmailAddress?.emailAddress,
      phone: clerk.user.primaryPhoneNumber?.phoneNumber,
    },
  };
}

const rest = makeRest(async () => (browser ? (await currentSession())?.access_token : null));

const auth = {
  async getSession() {
    try {
      return { data: { session: await currentSession() }, error: null };
    } catch (error) {
      return { data: { session: null }, error: error as Error };
    }
  },
  async getUser() {
    const { data } = await auth.getSession();
    return { data: { user: data.session?.user ?? null }, error: null };
  },
  /** Fires once with the current state, then whenever the signed-in session changes. */
  onAuthStateChange(cb: (event: string, session: Session | null) => void) {
    let last: string | null | undefined;
    let stopped = false;
    const emit = async (event: string, key: string | null) => {
      if (stopped || key === last) return;
      last = key;
      cb(event, await currentSession().catch(() => null));
    };
    let off: (() => void) | undefined;
    void getClerk().then((clerk) => {
      if (stopped) return;
      const key = () => (clerk.session ? clerk.session.id : null);
      void emit("INITIAL_SESSION", key());
      off = clerk.addListener(() => void emit(key() ? "SIGNED_IN" : "SIGNED_OUT", key()));
    }).catch(() => void emit("INITIAL_SESSION", "failed"));
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            stopped = true;
            off?.();
          },
        },
      },
    };
  },
  async signOut() {
    await (await getClerk()).signOut();
    return { error: null };
  },
};

const storage = {
  from: (bucket: string) => ({
    async upload(
      path: string,
      body: Blob | ArrayBuffer | Uint8Array,
      opts?: { contentType?: string; upsert?: boolean },
    ) {
      const headers: Record<string, string> = {
        "content-type": opts?.contentType || (body instanceof Blob && body.type) || "image/jpeg",
        ...(await authHeaders()),
      };
      const res = await fetch(`/api/files/${bucket}/${path}`, {
        method: "PUT",
        headers,
        body: body as BodyInit,
      });
      if (res.ok) return { data: { path }, error: null };
      const msg = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
      return { data: null, error: { message: msg || `Upload failed (${res.status})` } };
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: `/files/${bucket}/${path}` } }),
    async remove(paths: string[]) {
      for (const p of paths) {
        await fetch(`/api/files/${bucket}/${p}`, { method: "DELETE", headers: await authHeaders() });
      }
      return { data: paths, error: null };
    },
  }),
};

async function authHeaders(): Promise<Record<string, string>> {
  const s = await currentSession();
  return s ? { Authorization: `Bearer ${s.access_token}` } : {};
}

// The catalogue's realtime channel never delivered an event (see catalog-store),
// so channels are accepted and ignored.
type Channel = {
  on: (...args: unknown[]) => Channel;
  subscribe: (cb?: (status: string) => void) => Channel;
  unsubscribe: () => void;
};
const channel = (_name?: string): Channel => {
  const c: Channel = { on: () => c, subscribe: () => c, unsubscribe: () => {} };
  return c;
};

export const supabase = Object.assign(rest, {
  auth,
  storage,
  channel,
  removeChannel: (_c?: unknown) => {},
});
