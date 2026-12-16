import { createFileRoute } from "@tanstack/react-router";

// The only database functions a signed-out visitor may call.
const ALLOWED = new Set(["email_for_login", "tesoro_handle_available"]);

export const Route = createFileRoute("/api/auth/anon-rpc")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const fn = new URL(request.url).searchParams.get("fn") ?? "";
        if (!ALLOWED.has(fn)) return Response.json({ message: "not allowed" }, { status: 403 });
        const { adminDb } = await import("@/lib/neon.server");
        const args = await request.json().catch(() => ({}));
        const { data, error } = await adminDb().rpc(fn, args);
        if (error) return Response.json({ message: error.message }, { status: 400 });
        return Response.json(data ?? null);
      },
    },
  },
});
