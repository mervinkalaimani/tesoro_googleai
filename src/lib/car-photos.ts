import { supabase } from "@/integrations/supabase/client";
import { authHeader } from "@/lib/api-auth";

/**
 * Photographs of cars, in Supabase Storage.
 *
 * Every file lives under `<user id>/<random>.jpg`, which is what the bucket's
 * policies key on: the first path segment has to match the caller, so one
 * account cannot overwrite another's pictures. Reads are public, so the URL can
 * go straight into an `<img src>` and keep working — a signed URL would expire
 * and need refreshing for every row of a 1,500-car table.
 */

export const CAR_PHOTOS_BUCKET = "car-photos";

/**
 * Profile pictures. A second bucket rather than a folder in the first: what a
 * picture is for decides how long it lives and who may replace it, and mixing
 * a person's face in with the shelf makes both harder to reason about.
 */
export const AVATARS_BUCKET = "avatars";

/** What the file picker will accept, and what the bucket allows. */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const ACCEPT_ATTR = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";

/**
 * Longest edge, in pixels, after downscaling.
 *
 * A phone camera produces 4000px, 4MB files. Nothing in this app displays a car
 * larger than a dialog's hero image, so the rest is bandwidth on every page
 * that lists cars. 1600 is generous for a 16:9 frame on a high-DPI screen.
 */
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.85;

/** An avatar is never shown larger than a menu, so it is downscaled harder. */
const AVATAR_EDGE = 512;

export type PhotoError = { error: string };
export type PhotoResult = { url: string; path: string };

function isImage(file: File): boolean {
  return ACCEPTED_IMAGE_TYPES.includes(file.type);
}

/** True when any pixel is noticeably see-through. */
export function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  } catch {
    /* tainted canvas: treat as opaque */
  }
  return false;
}

/**
 * Downscale and re-encode to JPEG.
 *
 * Also strips EXIF as a side effect of going through a canvas, which is worth
 * having: phone photographs carry the GPS coordinates of wherever they were
 * taken, and "on my shelf" means someone's home address.
 */
async function normalise(file: File, maxEdge = MAX_EDGE): Promise<Blob> {
  // A browser too old for createImageBitmap uploads the original rather than
  // failing; the bucket's size limit is the backstop.
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;

  let bitmap: ImageBitmap;
  try {
    // imageOrientation so a portrait photo does not arrive on its side once the
    // EXIF rotation flag is dropped along with the rest of the metadata.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }

  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  // A PNG/WebP with see-through pixels stays a PNG: JPEG has no alpha, so it
  // would fill the gaps with black.
  if (file.type !== "image/jpeg" && hasAlpha(ctx, w, h)) {
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return png && png.size < file.size ? png : file;
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  // A PNG of a logo can compress worse as JPEG than it did as PNG; keep
  // whichever is smaller.
  if (!blob) return file;
  return blob.size < file.size ? blob : file;
}

/** Uploads one image to a bucket and returns its public URL. */
async function uploadTo(
  bucket: string,
  file: File,
  maxEdge: number,
): Promise<PhotoResult | PhotoError> {
  if (!isImage(file)) {
    return { error: "That file is not a JPG, PNG or WebP." };
  }

  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return { error: "Sign in to upload a photo." };

  const body = await normalise(file, maxEdge);
  const ext = body.type === "image/png" ? "png" : body.type === "image/webp" ? "webp" : "jpg";
  const path = `${uid}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}.${ext}`;

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, body, { contentType: body.type || "image/jpeg", upsert: false });

  if (error) {
    // The bucket not existing is the one failure worth naming precisely: it
    // means the migration has not been run, which is a thing the person can fix.
    const msg = /bucket/i.test(error.message)
      ? `The ${bucket} bucket does not exist yet — run the storage migration.`
      : error.message;
    return { error: msg };
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

/**
 * A file, downscaled, as raw base64 and its type — for sending somewhere that
 * wants bytes rather than a URL.
 *
 * The scanner reads printed text off a card, so it is downscaled less
 * aggressively than a thumbnail would be: 1280 keeps a collector number
 * legible, and past that the extra pixels only cost upload time.
 */
export async function imageToBase64(
  file: File,
  maxEdge = 1280,
): Promise<{ mimeType: string; data: string }> {
  const blob = await normalise(file, maxEdge);
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  // In chunks: String.fromCharCode with a few million arguments overflows the
  // call stack, and a phone photograph is a few million bytes.
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return { mimeType: blob.type || "image/jpeg", data: btoa(binary) };
}

export function uploadCarPhoto(file: File): Promise<PhotoResult | PhotoError> {
  return uploadTo(CAR_PHOTOS_BUCKET, file, MAX_EDGE);
}

export function uploadAvatar(file: File): Promise<PhotoResult | PhotoError> {
  return uploadTo(AVATARS_BUCKET, file, AVATAR_EDGE);
}

/**
 * The payment QR, into the same bucket.
 *
 * Downscaled far less than an avatar: a QR is read by a camera held at arm's
 * length, and the thing that makes one unreadable is losing the fine squares
 * to a resize. 1024 is enough for a full-screen phone view with room over.
 */
export function uploadPaymentQr(file: File): Promise<PhotoResult | PhotoError> {
  return uploadTo(AVATARS_BUCKET, file, 1024);
}

/** SVG on top of the usual three: a logo arrives as any of them. */
export const BRAND_LOGO_ACCEPT = `${ACCEPT_ATTR},.svg,image/svg+xml`;

/** Every logo, brand or make, is this box: one size, so a row of them lines up. */
export const LOGO_W = 200;
export const LOGO_H = 72;

/**
 * Any logo file as a 200×72 WebP, the mark fitted inside and centred.
 *
 * WebP rather than JPEG because it keeps an alpha channel: a transparent logo
 * stays transparent, with no white box behind it. Nothing is painted under the
 * mark, so a logo that arrived on a background keeps that background and one
 * that did not gets none.
 */
async function toLogoWebp(file: File): Promise<Blob | PhotoError> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG with a viewBox and no width or height can report 0×0; drawing it
    // into the whole box then is better than drawing nothing.
    const w = img.naturalWidth || LOGO_W;
    const h = img.naturalHeight || LOGO_H;
    const scale = Math.min(LOGO_W / w, LOGO_H / h);
    const dw = w * scale;
    const dh = h * scale;
    const canvas = document.createElement("canvas");
    canvas.width = LOGO_W;
    canvas.height = LOGO_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "This browser cannot draw the logo." };
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (LOGO_W - dw) / 2, (LOGO_H - dh) / 2, dw, dh);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.92));
    // Safari hands back a PNG when asked for WebP; every logo is one format.
    if (!blob || blob.type !== "image/webp") {
      return { error: "This browser cannot make WebP files — upload the logo from Chrome." };
    }
    return blob;
  } catch {
    return { error: "That file could not be read as an image." };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * A brand's or a make's logo, into the same bucket as the photographs, as a
 * 200×72 WebP whatever it was uploaded as.
 */
export async function uploadBrandLogo(
  file: File,
  kind: "brand" | "make" = "brand",
): Promise<PhotoResult | PhotoError> {
  if (file.type !== "image/svg+xml" && !isImage(file)) {
    return { error: "A logo has to be a PNG, SVG, JPG or WebP." };
  }

  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return { error: "Sign in to upload a logo." };

  const webp = await toLogoWebp(file);
  if ("error" in webp) return webp;

  const path = `${uid}/${kind}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}.webp`;

  const { error } = await supabase.storage
    .from(CAR_PHOTOS_BUCKET)
    .upload(path, webp, { contentType: "image/webp", upsert: false });
  if (error) return { error: error.message };

  const { data } = supabase.storage.from(CAR_PHOTOS_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

/**
 * A logo from somewhere on the web — a search result or a pasted link — saved
 * the same way as an upload. It comes through /api/logo-image, because a
 * canvas cannot read another site's picture without CORS headers.
 */
export async function uploadLogoFromUrl(
  url: string,
  kind: "brand" | "make",
): Promise<PhotoResult | PhotoError> {
  const res = await fetch(`/api/logo-image?url=${encodeURIComponent(url)}`, {
    headers: await authHeader(),
  }).catch(() => null);
  if (!res?.ok) {
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    return { error: body?.error || "That picture could not be fetched." };
  }
  const blob = await res.blob();
  return uploadBrandLogo(new File([blob], "logo", { type: blob.type }), kind);
}

/** The storage path inside a public URL, or null if it is someone else's link. */
export function pathFromPublicUrl(url: string, bucket = CAR_PHOTOS_BUCKET): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const i = (url || "").indexOf(marker);
  return i === -1 ? null : url.slice(i + marker.length);
}

/**
 * There is deliberately no deleteCarPhoto.
 *
 * A car photo does not belong to the row it was uploaded from: saving the car
 * copies its URL onto the catalogue entry and onto every other row of that
 * casting, across every collection. So the uploader is not the only holder and
 * cannot know who else is pointing at the file. Deleting one on replace left
 * fifteen rows and two catalogue entries showing a 400 — invisible to the
 * browser that did it, which still had the bytes cached, and blank everywhere
 * else.
 *
 * Reclaiming an orphan needs to count references across both tables first, and
 * nothing counts them today. Until something does, the bucket keeps them.
 */

export async function deleteAvatar(url: string): Promise<void> {
  const path = pathFromPublicUrl(url, AVATARS_BUCKET);
  if (!path) return;
  await supabase.storage.from(AVATARS_BUCKET).remove([path]);
}
