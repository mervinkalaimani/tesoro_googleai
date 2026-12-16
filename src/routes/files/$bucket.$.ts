import { createFileRoute } from "@tanstack/react-router";

/** Public read of an R2 object: /files/<bucket>/<path>, the address photos are stored under. */
export const Route = createFileRoute("/files/$bucket/$")({
  server: {
    handlers: {
      GET: async ({ params }: { params: { bucket: string; _splat?: string } }) => {
        const { BUCKETS, files } = await import("@/lib/neon.server");
        const path = params._splat ?? "";
        if (!(BUCKETS as readonly string[]).includes(params.bucket) || path.includes("..")) {
          return new Response("Not found", { status: 404 });
        }
        const obj = await (await files()).get(`${params.bucket}/${path}`);
        if (!obj) return new Response("Not found", { status: 404 });
        return new Response(obj.body, {
          headers: {
            "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
            // Names are unique per upload (time + random), so a file never changes under its name.
            "cache-control": "public, max-age=31536000, immutable",
            etag: obj.httpEtag,
          },
        });
      },
    },
  },
});
