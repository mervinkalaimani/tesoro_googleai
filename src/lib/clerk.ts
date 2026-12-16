import type { Clerk } from "@clerk/clerk-js";

/** Public by design — it only names the Clerk instance. */
export const PUBLISHABLE_KEY =
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ||
  "pk_live_Y2xlcmsudmlpdi5zaSQ";

let loading: Promise<Clerk> | undefined;

/** The loaded Clerk client. Browser only; one instance for the page's life. */
export function getClerk(): Promise<Clerk> {
  loading ??= (async () => {
    const { Clerk } = await import("@clerk/clerk-js");
    const clerk = new Clerk(PUBLISHABLE_KEY);
    await clerk.load();
    return clerk;
  })();
  return loading;
}
