import { createFileRoute } from "@tanstack/react-router";

// Which sign-in providers are switched on. The login page asks before anyone is signed in,
// and the Data API refuses a request with no token, so this reads that one row for it.
export const Route = createFileRoute("/api/auth/providers")({
  server: {
    handlers: {
      GET: async () => {
        const { adminDb } = await import("@/lib/neon.server");
        const { data } = await adminDb()
          .from("deployment_settings")
          .select("value")
          .eq("key", "oauth_providers")
          .maybeSingle();
        return Response.json((data as { value?: unknown } | null)?.value ?? {});
      },
    },
  },
});
