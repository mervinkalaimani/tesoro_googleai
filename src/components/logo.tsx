import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Where the visible mark sits inside a logo file, in that file's pixels. */
type Box = { x: number; y: number; w: number; h: number; W: number; H: number };

const boxes = new Map<string, Promise<Box | null>>();

/** Measured once per file: the bounding box of every pixel that is not see-through. */
function measure(src: string): Promise<Box | null> {
  let p = boxes.get(src);
  if (!p) {
    p = fetch(src)
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bm) => {
        const W = bm.width;
        const H = bm.height;
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const g = c.getContext("2d");
        if (!g) return null;
        g.drawImage(bm, 0, 0);
        const d = g.getImageData(0, 0, W, H).data;
        let x0 = W;
        let y0 = H;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++)
            if (d[(y * W + x) * 4 + 3] > 16) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
        return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, W, H };
      })
      .catch(() => null); // Not readable (another site): the whole file is the mark.
    boxes.set(src, p);
  }
  return p;
}

/**
 * A make or brand logo sized by its mark rather than its file: every logo is a
 * 200×72 frame, and a wide wordmark only fills a strip of it. The mark is fitted
 * into `h` tall and `maxW` wide (any CSS lengths), and the empty frame around
 * it is cut away, so a wordmark stands as tall as its width allows.
 */
export function Logo({
  src,
  alt,
  h,
  maxW,
  className,
}: {
  src: string;
  alt: string;
  h: string;
  maxW: string;
  className?: string;
}) {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    let live = true;
    setBox(null);
    void measure(src).then((b) => live && setBox(b));
    return () => {
      live = false;
    };
  }, [src]);
  const b = box ?? { x: 0, y: 0, w: 200, h: 72, W: 200, H: 72 };
  const ratio = b.w / b.h;
  const height = `min(${h}, ${maxW} / ${ratio})`;
  // The mark's centre, as a share of the frame, from the frame's centre.
  const dx = ((b.W / 2 - (b.x + b.w / 2)) / b.W) * 100;
  const dy = ((b.H / 2 - (b.y + b.h / 2)) / b.H) * 100;
  return (
    <span
      className={cn("relative inline-block shrink-0 overflow-hidden align-middle", className)}
      style={{ height, width: `calc(${height} * ${ratio})` }}
    >
      <img
        src={src}
        alt={alt}
        className="absolute left-1/2 top-1/2 h-auto max-w-none"
        style={{
          width: `calc(${height} * ${ratio} * ${b.W / b.w})`,
          transform: `translate(calc(-50% + ${dx}%), calc(-50% + ${dy}%))`,
        }}
      />
    </span>
  );
}
