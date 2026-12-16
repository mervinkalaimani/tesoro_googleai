import { createFileRoute } from "@tanstack/react-router";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const MAX_BYTES = 8_000_000;
const TYPES = /^image\/(jpeg|png|webp|gif|svg\+xml)$/;

/**
 * Writes into R2 on behalf of a signed-in person, but only under their own id —
 * the same rule the storage policies enforced: `<uid>/<file>`.
 */
async function gate(request: Request, bucket: string, path: string) {
  const { BUCKETS } = await import("@/lib/neon.server");
  const { callerFrom } = await import("@/lib/supabase-server");
  if (!(BUCKETS as readonly string[]).includes(bucket)) return json({ error: "No such bucket." }, 404);
  const caller = await callerFrom(request);
  if (!caller) return json({ error: "Sign in to upload." }, 401);
  if (!path.startsWith(`${caller.uid}/`) || path.includes("..")) return json({ error: "Not your folder." }, 403);
  return null;
}

export const Route = createFileRoute("/api/files/$bucket/$")({
  server: {
    handlers: {
      PUT: async ({ request, params }: { request: Request; params: { bucket: string; _splat?: string } }) => {
        const path = params._splat ?? "";
        const refused = await gate(request, params.bucket, path);
        if (refused) return refused;
        const type = (request.headers.get("content-type") || "").split(";")[0].trim();
        if (!TYPES.test(type)) return json({ error: "That is not an image." }, 415);
        const bytes = await request.arrayBuffer();
        if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return json({ error: "That image is empty or too large." }, 413);
        const { files } = await import("@/lib/neon.server");
        await (await files()).put(`${params.bucket}/${path}`, bytes, { httpMetadata: { contentType: type } });
        return json({ path });
      },
      DELETE: async ({ request, params }: { request: Request; params: { bucket: string; _splat?: string } }) => {
        const path = params._splat ?? "";
        const refused = await gate(request, params.bucket, path);
        if (refused) return refused;
        const { files } = await import("@/lib/neon.server");
        await (await files()).delete(`${params.bucket}/${path}`);
        return json({ path });
      },
    },
  },
});
