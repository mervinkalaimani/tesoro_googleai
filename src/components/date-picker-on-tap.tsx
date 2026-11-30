import { useEffect } from "react";

/**
 * A date in a phone-style row has no calendar glyph (it kept a gap beside the answer), so on its
 * own a tap only selects the day, month or year under the finger. This opens the calendar from
 * a tap anywhere on the field instead. iPhone Safari draws and opens its own, so it is left alone.
 */
export function DatePickerOnTap() {
  useEffect(() => {
    if (/iP(hone|ad|od)/.test(navigator.userAgent)) return;
    const open = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(
        '.ios-row input[type="date"], input[type="date"].ios-date',
      ) as HTMLInputElement | null;
      if (!el || el.disabled || el.readOnly) return;
      try {
        el.showPicker();
      } catch {
        // Not allowed from here (or not supported): the typed segments still work.
      }
    };
    document.addEventListener("click", open);
    return () => document.removeEventListener("click", open);
  }, []);
  return null;
}
