import { BadgeCheck, ExternalLink } from "lucide-react";

import type { CatalogCar } from "@/lib/catalog";

/**
 * What an admin's verification is filed under in `synced_source`. It shares the
 * columns the maker-site job writes, so the two replace each other: verifying
 * overrides a sync, and the next sync overrides the verification.
 */
export const VERIFIED_BY_ADMIN = "Verified by admin";
export const isVerifiedByAdmin = (source?: string | null) => source === VERIFIED_BY_ADMIN;

/**
 * Who added a catalogue entry, for "Added by …". An entry nobody filed but the
 * maker-site job synced was fetched from the maker's site.
 */
export function addedByName(
  entry: Pick<CatalogCar, "created_by" | "synced_source">,
  resolve: (id: string | null | undefined) => string,
) {
  if (!entry.created_by?.trim() && entry.synced_source && !isVerifiedByAdmin(entry.synced_source))
    return "fetching the car";
  return resolve(entry.created_by);
}

/**
 * Marks a catalogue entry the maker-site job has checked: its photo and number
 * come from the maker's own listing. Nothing renders for an entry that has not
 * been through it, so most of the catalogue stays exactly as it was.
 */
export function SyncedBadge({
  car,
  className = "",
  iconOnly = false,
}: {
  car: Pick<CatalogCar, "synced_at" | "synced_source" | "maker_url">;
  className?: string;
  /** Just the mark, for a card too narrow for the word. */
  iconOnly?: boolean;
}) {
  if (!car.synced_at) return null;
  const when = new Date(car.synced_at).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const admin = isVerifiedByAdmin(car.synced_source);
  // A synced car opens its own page on the maker's site.
  const Tag = car.maker_url && !admin ? "a" : "span";
  return (
    <Tag
      {...(Tag === "a"
        ? { href: car.maker_url!, target: "_blank", rel: "noopener noreferrer" }
        : {})}
      title={
        admin
          ? `${VERIFIED_BY_ADMIN} on ${when}`
          : `Photo and details checked against ${car.synced_source || "the maker's site"} on ${when}` +
            (car.maker_url ? ". Open its page on the maker's site" : "")
      }
      className={
        iconOnly
          ? `grid size-6 shrink-0 place-items-center rounded-full bg-black/70 text-sky-300 backdrop-blur-sm ${className}`
          : `inline-flex shrink-0 items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-xs font-semibold text-sky-300 backdrop-blur-sm ring-1 ring-sky-400/30 ${className}`
      }
    >
      <BadgeCheck
        aria-label={admin ? "Verified" : "Synced"}
        className={iconOnly ? "size-3.5" : "size-3"}
      />
      {!iconOnly && (admin ? " Verified" : " Synced")}
      {Tag === "a" && !iconOnly && <ExternalLink aria-hidden className="size-3" />}
    </Tag>
  );
}

/** The same mark as an icon on a photograph, for tiles with no room for a word. */
export function SyncedMark({
  synced,
  source,
  inline = false,
  small = false,
}: {
  synced?: boolean;
  source?: string | null;
  /** Sits in a row of pills, after the others, rather than in the photograph's corner. */
  inline?: boolean;
  small?: boolean;
}) {
  if (!synced) return null;
  const admin = isVerifiedByAdmin(source);
  return (
    <span
      title={
        admin ? VERIFIED_BY_ADMIN : "Synced: photo and details checked against the maker's site"
      }
      className={
        inline
          ? `pointer-events-auto grid shrink-0 place-items-center rounded-full bg-sky-500 text-white shadow-sm ${small ? "size-5" : "size-6"}`
          : "pointer-events-auto absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-sky-500 text-white shadow-sm"
      }
    >
      <BadgeCheck aria-label={admin ? "Verified" : "Synced"} className="size-3.5" />
    </span>
  );
}
