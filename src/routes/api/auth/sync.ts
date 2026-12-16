import { createFileRoute } from "@tanstack/react-router";

type ClerkUser = {
  first_name: string | null;
  last_name: string | null;
  unsafe_metadata: Record<string, unknown>;
  primary_email_address_id: string | null;
  email_addresses: { id: string; email_address: string; verification: { status: string } | null }[];
  primary_phone_number_id: string | null;
  phone_numbers: { id: string; phone_number: string }[];
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * Turns a Clerk sign-in into the app's own user: answers with the uuid every
 * table is keyed on.
 *
 * A migrated person already has a row (import-clerk.mjs linked it), so this is
 * one lookup. A new person has none: the row is created here, which fires the
 * same handle_new_user trigger Supabase signups used to, and their sign-up
 * details (handle, phone, birthday) come from the metadata Clerk holds.
 */
async function handler({ request }: { request: Request }) {
  const { clerkApi, sql, uidForClerk, verifyClerk } = await import("@/lib/neon.server");
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  const sub = token ? await verifyClerk(token) : null;
  if (!sub) return json({ error: "Not signed in." }, 401);

  const known = await uidForClerk(sub);
  if (known) return json({ id: known });

  const u = await clerkApi<ClerkUser>(`/users/${sub}`);
  const email = u.email_addresses.find((e) => e.id === u.primary_email_address_id);
  const phone = u.phone_numbers.find((p) => p.id === u.primary_phone_number_id)?.phone_number;
  const verified = email?.verification?.status === "verified";

  // An account that predates Clerk and has not been linked yet: only by an email
  // Clerk has verified, so nobody can claim an address they merely typed.
  if (email && verified) {
    const r = await sql(
      "update auth.users set clerk_id = $1 where clerk_id is null and lower(email) = lower($2) and deleted_at is null returning id",
      [sub, email.email_address],
    );
    if (r.rows[0]) return json({ id: r.rows[0].id });
  }

  const meta = {
    ...u.unsafe_metadata,
    first_name: u.unsafe_metadata.first_name ?? u.first_name ?? "",
    last_name: u.unsafe_metadata.last_name ?? u.last_name ?? "",
  };
  try {
    await sql(
      `insert into auth.users (clerk_id, email, phone, raw_user_meta_data, email_confirmed_at)
       values ($1, $2, $3, $4::jsonb, case when $5 then now() end)
       on conflict (clerk_id) do nothing`,
      [sub, email?.email_address ?? null, phone ?? null, JSON.stringify(meta), verified],
    );
  } catch (e) {
    // handle_new_user refuses an address that already belongs to another account.
    return json({ error: (e as Error).message }, 409);
  }
  const id = await uidForClerk(sub);
  return id ? json({ id }) : json({ error: "Could not create the account." }, 500);
}

export const Route = createFileRoute("/api/auth/sync")({
  server: { handlers: { POST: handler } },
});
