/**
 * The app's small motions, in one place: buttons that give under a press and spring back, primary
 * buttons that lean toward the cursor, a light that follows the cursor across cards, numbers that
 * count to their new value, icons that turn into each other, panels that open from where they are,
 * and lists whose items glide to their new places.
 *
 * Every one of them starts from wherever the thing is right now, so a second tap mid-way carries on
 * from there instead of jumping back to the start. And none of them runs for someone who has asked
 * their system for less motion.
 */
import {
  useLayoutEffect,
  useRef,
  useState,
  type ElementType,
  type ReactNode,
  type TransitionEvent,
} from "react";
import { cn } from "@/lib/utils";

/** A spring as a CSS easing: a quick rise, about 4% past the mark, and a settle. Same as --ease-spring. */
export const SPRING =
  "linear(0, 0.042, 0.143, 0.274, 0.414, 0.549, 0.67, 0.773, 0.856, 0.921, 0.968, 1.001, 1.021, 1.033, 1.038, 1.038, 1.035, 1.031, 1.025, 1.02, 1.015, 1.011, 1.007, 1.004, 1)";

const reduced = () =>
  typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------------------------------------
 * Springs on inline `scale` and `translate`. They keep their velocity when retargeted, which is what
 * makes a press let go mid-squeeze, or a lean that changes direction, carry on smoothly.
 * They use the individual properties, so they stack on whatever `transform` the element already has.
 * ---------------------------------------------------------------------------------------------- */
type Prop = "scale" | "translate";
type Spring = {
  el: HTMLElement;
  prop: Prop;
  x: number[];
  v: number[];
  to: number[];
  k: number;
  c: number;
};
const springs = new WeakMap<HTMLElement, Partial<Record<Prop, Spring>>>();
const running = new Set<Spring>();
let frame = 0;
let last = 0;

function write(s: Spring, done: boolean) {
  const rest = s.prop === "scale" ? s.to[0] === 1 : s.to.every((n) => n === 0);
  s.el.style[s.prop] =
    done && rest
      ? ""
      : s.prop === "scale"
        ? s.x[0].toFixed(4)
        : `${s.x[0].toFixed(2)}px ${s.x[1].toFixed(2)}px`;
}

function tick(now: number) {
  const dt = Math.min(0.032, (now - last) / 1000);
  last = now;
  for (const s of running) {
    const eps = s.prop === "scale" ? 5e-4 : 0.1;
    let done = true;
    for (let i = 0; i < s.x.length; i++) {
      s.v[i] += (-s.k * (s.x[i] - s.to[i]) - s.c * s.v[i]) * dt;
      s.x[i] += s.v[i] * dt;
      if (Math.abs(s.x[i] - s.to[i]) > eps || Math.abs(s.v[i]) > eps * 10) done = false;
    }
    if (done) {
      s.x = [...s.to];
      s.v = s.v.map(() => 0);
      running.delete(s);
    }
    write(s, done);
  }
  frame = running.size ? requestAnimationFrame(tick) : 0;
}

function springTo(el: HTMLElement, prop: Prop, to: number[], k = 500, c = 26) {
  const all = springs.get(el) ?? {};
  springs.set(el, all);
  const s = (all[prop] ??= {
    el,
    prop,
    x: prop === "scale" ? [1] : [0, 0],
    v: prop === "scale" ? [0] : [0, 0],
    to,
    k,
    c,
  });
  Object.assign(s, { to, k, c });
  running.add(s);
  if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}

/** An element whose own CSS already sets this property is left to it: the spring would override it. */
const ownsProp = (el: HTMLElement, prop: Prop) => {
  if (springs.get(el)?.[prop]) return false;
  const v = getComputedStyle(el)[prop];
  return v !== "none" && v !== (prop === "scale" ? "1" : "0px");
};

/* ------------------------------------------------------------------------------------------------
 * Wired once for the whole page, by delegation: every button presses, every primary button leans,
 * every card catches the light. Nothing for a component to opt into.
 * ---------------------------------------------------------------------------------------------- */
const PRESSABLE =
  'button, [role="button"], [role="tab"], a.glass-btn, a.glass-btn-solid, a.card-elevated';
const MAGNETIC = ".glass-btn-solid";
/** How far a primary button leans toward the cursor, at most. */
const LEAN_PX = 10;

/** The last thing pressed, so whatever it opens can grow out of it. */
let lastPress: { el: Element; at: number } | null = null;

function pressTarget(t: EventTarget | null): HTMLElement | null {
  const el = (t as Element | null)?.closest?.(PRESSABLE) as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true")
    return null;
  // Some already shrink under a press of their own (active:scale-95): they keep theirs.
  if (el.className.includes?.("active:scale") || ownsProp(el, "scale")) return null;
  return el;
}

/** Down to 0.97, or less of a squeeze for something big, so a wide card moves a few pixels, not ten. */
const pressScale = (el: HTMLElement) =>
  Math.max(0.97, 1 - 6 / Math.max(el.offsetWidth, el.offsetHeight, 1));

export function installMotion() {
  const fine = matchMedia("(pointer: fine)");
  let held: HTMLElement | null = null;
  let leaning: HTMLElement | null = null;
  let lit: HTMLElement | null = null;

  const release = () => {
    if (held) springTo(held, "scale", [1], 380, 14);
    held = null;
  };
  const onDown = (e: PointerEvent) => {
    lastPress = { el: e.target as Element, at: performance.now() };
    if (e.button !== 0 || reduced()) return;
    const el = pressTarget(e.target);
    if (!el) return;
    held = el;
    springTo(el, "scale", [pressScale(el)], 900, 40);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== "Enter" && e.key !== " ") || e.repeat || reduced()) return;
    const el = pressTarget(document.activeElement);
    if (!el) return;
    held = el;
    springTo(el, "scale", [pressScale(el)], 900, 40);
  };

  const unlean = () => {
    if (leaning) springTo(leaning, "translate", [0, 0], 260, 18);
    leaning = null;
  };
  const unlight = () => {
    lit?.removeAttribute("data-spot");
    lit = null;
  };
  const onMove = (e: PointerEvent) => {
    if (!fine.matches || e.pointerType !== "mouse") return;
    const t = e.target as Element;

    // A soft light under the cursor, on whichever card it is over.
    const card = t.closest?.(".card-elevated") as HTMLElement | null;
    if (card !== lit) unlight();
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
      card.setAttribute("data-spot", "");
      lit = card;
    }

    if (reduced()) return;
    const mag = t.closest?.(MAGNETIC) as HTMLElement | null;
    if (mag !== leaning) unlean();
    if (
      !mag ||
      (mag as HTMLButtonElement).disabled ||
      (mag !== leaning && ownsProp(mag, "translate"))
    )
      return;
    leaning = mag;
    // Measured without the lean already applied, so it leans toward the cursor and not after itself.
    const r = mag.getBoundingClientRect();
    const [ox, oy] = springs.get(mag)?.translate?.x ?? [0, 0];
    const dx = e.clientX - (r.left - ox + r.width / 2);
    const dy = e.clientY - (r.top - oy + r.height / 2);
    const clamp = (n: number) => Math.max(-LEAN_PX, Math.min(LEAN_PX, n));
    springTo(mag, "translate", [clamp(dx * 0.3), clamp(dy * 0.4)], 260, 18);
  };
  const onLeave = () => {
    unlean();
    unlight();
  };

  document.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", release, true);
  document.addEventListener("pointermove", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  return () => {
    document.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", release, true);
    document.removeEventListener("pointermove", onMove);
    document.documentElement.removeEventListener("pointerleave", onLeave);
  };
}

/**
 * A ref for a panel that opens from a press (the car's card): it grows out of the card that was
 * tapped, its shape and corners turning into the panel's, instead of appearing in the middle.
 * Tablet and up; a phone's sheet rises from the bottom as it always has.
 */
export function growFromPress(el: HTMLElement | null) {
  // A ref is also called with null (on unmount, and twice over in StrictMode): nothing to do then.
  // An old `grown` is harmless; the close only shrinks while both it and its card are on the page.
  if (!el) return;
  const p = lastPress;
  lastPress = null;
  // Generous: a heavy panel can take a second or two to mount after the tap that asked for it.
  if (!p || performance.now() - p.at > 4000 || reduced() || innerWidth < 640) return;
  const src = (p.el.closest("tr, article, li, .card-elevated, a, button") ?? p.el) as HTMLElement;
  if (!cardShape(el, src)) return;
  // The dialog's own entrance (fade, zoom from 95%) would hide the first, most telling, part of the
  // grow and move the panel while it is measured: the grow is the entrance instead.
  const frame = el.closest('[role="dialog"]');
  frame
    ?.getAnimations()
    .filter((a) => (a.effect as KeyframeEffect | null)?.target === frame)
    .forEach((a) => a.finish());
  const from = cardShape(el, src)!;
  grown = { el, src };
  el.animate(
    [
      from,
      {
        transform: "none",
        clipPath: `inset(0 0 0 0 round ${getComputedStyle(el).borderTopLeftRadius})`,
        opacity: 1,
      },
    ],
    { duration: 520, easing: SPRING },
  );
}

/** The panel that grew from a card, and the card, while it is open. */
let grown: { el: HTMLElement; src: HTMLElement; closing?: boolean } | null = null;

/**
 * Closes a panel that grew from a card by shrinking it back into that card, the dim fading with it,
 * then calls `done`. Anything else — a phone, reduced motion, a card no longer on the page — calls
 * `done` at once.
 */
export function shrinkToPress(done: () => void) {
  const g = grown;
  if (g?.closing) return;
  const to =
    g && g.el.isConnected && g.src.isConnected && !reduced() ? cardShape(g.el, g.src) : null;
  if (!g || !to) return done();
  g.closing = true;
  const timing = {
    duration: 340,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    fill: "forwards",
  } as const;
  g.el.closest('[role="dialog"]')?.previousElementSibling?.animate({ opacity: 0 }, timing);
  g.el.animate([{ ...to, opacity: 0 }], timing).finished.then(done, done);
}

/** The keyframe that draws `el` (a centred panel) in the shape and place of the card `src`. */
function cardShape(el: HTMLElement, src: HTMLElement): Keyframe | null {
  const a = src.getBoundingClientRect();
  if (!a.width || !a.height || a.width > innerWidth * 0.8) return null;
  // Where the panel is: its own size, around the centre it is drawn at.
  const b = el.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  // Scaled just enough to cover the card, then trimmed to its outline and corners.
  const k = Math.max(a.width / w, a.height / h);
  const cutX = Math.max(0, (w - a.width / k) / 2);
  const cutY = Math.max(0, (h - a.height / k) / 2);
  const round = getComputedStyle(src).borderTopLeftRadius;
  const dx = a.left + a.width / 2 - (b.left + b.width / 2);
  const dy = a.top + a.height / 2 - (b.top + b.height / 2);
  return {
    transform: `translate(${dx}px, ${dy}px) scale(${k})`,
    clipPath: `inset(${cutY}px ${cutX}px round ${parseFloat(round) / k}px)`,
    opacity: 0.6,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Components.
 * ---------------------------------------------------------------------------------------------- */

/**
 * A number that counts to its new value rather than switching to it, in tabular figures so the
 * width holds still while it does. A change mid-count counts on from where it had got to.
 */
export function CountUp({
  value,
  format = (n) => n.toLocaleString(),
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useLayoutEffect(() => {
    const text = ref.current?.firstChild;
    const from = shown.current;
    if (!text || from === value || reduced()) {
      shown.current = value;
      return;
    }
    // Written into React's own text node, so React's next update still lands on it.
    const put = (n: number) =>
      (text.nodeValue = format(Number.isInteger(value) ? Math.round(n) : n));
    put(from);
    const t0 = performance.now();
    const dur = Math.min(900, 350 + Math.log10(Math.abs(value - from) + 1) * 120);
    let raf = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      shown.current = from + (value - from) * (1 - Math.pow(1 - p, 3));
      put(shown.current);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(raf);
      put(value);
    };
    // `format` is a fresh function most renders; only the value starts a count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {format(value)}
    </span>
  );
}

/** Two icons for one control's two states (copy and copied, shown and hidden): one turns into the other. */
export function MorphIcon({
  on,
  off,
  onIcon,
  className,
}: {
  on: boolean;
  off: ReactNode;
  onIcon: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("morph-icon", className)} data-on={on || undefined} aria-hidden>
      <span>{off}</span>
      <span>{onIcon}</span>
    </span>
  );
}

/**
 * Content that opens out of the thing above it, growing to its height, rather than appearing.
 * It is drawn only while open or closing.
 */
export function Expand({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  return (
    <div
      className={cn("expand", className)}
      data-open={open || undefined}
      inert={!open}
      onTransitionEnd={(e: TransitionEvent) => {
        if (e.target === e.currentTarget && !open) setDrawn(false);
      }}
    >
      <div>{drawn && children}</div>
    </div>
  );
}

/**
 * Which way a step moved: 1 forward, -1 back, 0 before it has moved. Put it on the content as
 * `data-slide` (with a `key` of the step) and it comes in from the side it was travelling toward.
 */
export function useDirection(index: number) {
  const prev = useRef(index);
  const dir = useRef(0);
  if (index !== prev.current) {
    dir.current = index > prev.current ? 1 : -1;
    prev.current = index;
  }
  return dir.current || undefined;
}

const flips = new WeakMap<Element, Animation>();

/**
 * A list whose items glide to their new places when it re-sorts, close up when one goes, and make
 * room when one comes back (an undo slides it back in). `ids` names the container's children in
 * order, one each; anything after them is left alone.
 */
export function FlipList({
  ids,
  as: Tag = "div",
  className,
  children,
}: {
  ids: string[];
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const key = ids.join("\u0000");
  const prevKey = useRef(key);
  const prevIds = useRef(ids);
  const before = useRef<Map<string, DOMRect> | null>(null);

  // Read while the old list is still on the page (React has not committed yet), where each item
  // is drawn now — mid-glide included, so a second sort carries on from there.
  if (key !== prevKey.current && root.current && !reduced()) {
    const m = new Map<string, DOMRect>();
    const kids = root.current.children;
    prevIds.current.forEach((id, i) => kids[i] && m.set(id, kids[i].getBoundingClientRect()));
    before.current = m;
  }
  prevKey.current = key;
  prevIds.current = ids;

  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was || !root.current) return;
    const kids = root.current.children;
    // A few new ones are an undo or an add, and slide in; a page of them is a filter or a load, and just appear.
    const fresh = ids.filter((id) => !was.has(id)).length;
    const vh = innerHeight;
    ids.forEach((id, i) => {
      const el = kids[i] as HTMLElement | undefined;
      if (!el) return;
      flips.get(el)?.cancel();
      const now = el.getBoundingClientRect();
      const then = was.get(id);
      let anim: Animation | undefined;
      if (then) {
        const dx = then.left - now.left;
        const dy = then.top - now.top;
        const offscreen = (now.bottom < 0 || now.top > vh) && (then.bottom < 0 || then.top > vh);
        if ((Math.abs(dx) < 1 && Math.abs(dy) < 1) || offscreen) return;
        anim = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
          duration: 520,
          easing: SPRING,
          composite: "add",
        });
      } else if (fresh <= 3 && was.size) {
        anim = el.animate(
          [
            { translate: "-24px 0", opacity: 0 },
            { translate: "0 0", opacity: 1 },
          ],
          { duration: 520, easing: SPRING },
        );
      }
      if (anim) flips.set(el, anim);
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Tag ref={root} className={className}>
      {children}
    </Tag>
  );
}
