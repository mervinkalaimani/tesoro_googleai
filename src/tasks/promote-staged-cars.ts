import { defineTask } from "nitro/task";

/**
 * Every ten minutes: the sweep pg_cron used to run inside Supabase
 * (`select public.promote_staged_cars()`), now fired by a Cloudflare Cron Trigger.
 */
export default defineTask({
  meta: { name: "cars:promote", description: "Promote staged cars into collections" },
  async run() {
    const { sql } = await import("../lib/neon.server");
    await sql("select public.promote_staged_cars()");
    return { result: "ok" };
  },
});
