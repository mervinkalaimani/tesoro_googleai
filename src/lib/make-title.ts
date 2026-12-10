/**
 * A car's title with its make shown as a logo: "'99 Nissan Skyline GT-R"
 * becomes the Nissan logo, "Skyline GT-R", then "'99" at the end. Null when
 * the title does not start with the make, so it is shown as written.
 */
export function splitMakeTitle(title: string, make: string): { text: string; year: string } | null {
  const m = make.trim();
  if (!m) return null;
  const [, year = "", rest = title] = title.trim().match(/^('\d{2}|(?:19|20)\d{2})\s+(.*)$/) ?? [];
  const head = rest.slice(0, m.length);
  const after = rest.slice(m.length);
  if (head.toLowerCase() !== m.toLowerCase() || (after && !/^\s/.test(after))) return null;
  return { text: after.trim(), year };
}
