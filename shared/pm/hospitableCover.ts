/**
 * Use the listing's hero shot (first image in Hospitable's gallery, which mirrors the Airbnb listing order) as the
 * property's cover photo. Runs when a property is imported or linked; never replaces a cover that's already there.
 */
import { getHospitablePat } from "./clientStore.js";
import { hospitableFetch } from "./hospitableClient.js";
import { getPmPropertyDetail, uploadPropertyCover } from "./propertyStore.js";

type HospitableImage = { url?: string; thumbnail_url?: string; order?: number };

/** Only download from Hospitable's or Airbnb's image hosts. */
function allowedImageUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    return h === "hospitable.com" || h.endsWith(".hospitable.com") || h.endsWith(".muscache.com") ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function heroImageUrl(pat: string, hospitableId: string): Promise<string | null> {
  const json = (await hospitableFetch(pat, `/properties/${encodeURIComponent(hospitableId)}/images`)) as { data?: unknown };
  const list = (Array.isArray(json?.data) ? json.data : []) as HospitableImage[];
  const sorted = list
    .filter((i) => typeof i?.url === "string" && i.url)
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  for (const img of sorted) {
    const ok = allowedImageUrl(img.url!);
    if (ok) return ok;
  }
  return null;
}

export async function pullHospitableCover(
  propertyId: string,
): Promise<{ pulled: boolean; reason: string }> {
  const detail = await getPmPropertyDetail(propertyId);
  if (!detail) return { pulled: false, reason: "Property not found." };
  const hid = (detail.hospitable_property_id || "").trim();
  if (!hid) return { pulled: false, reason: "Not linked to Hospitable." };
  if ((detail.cover_image_path || "").trim()) return { pulled: false, reason: "Already has a cover photo." };

  const pat = await getHospitablePat();
  if (!pat) return { pulled: false, reason: "Hospitable isn't connected." };
  const url = await heroImageUrl(pat, hid);
  if (!url) return { pulled: false, reason: "The Hospitable listing has no photos." };

  const res = await fetch(url);
  if (!res.ok) return { pulled: false, reason: `Couldn't download the listing photo (${res.status}).` };
  const mime = (res.headers.get("content-type") || "image/jpeg").split(";")[0]!.trim().toLowerCase();
  if (!mime.startsWith("image/")) return { pulled: false, reason: "The listing photo isn't an image." };
  const buffer = Buffer.from(await res.arrayBuffer());
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  await uploadPropertyCover({ property_id: propertyId, filename: `airbnb-hero.${ext}`, mime, buffer });
  return { pulled: true, reason: "Cover photo set from the listing's hero shot." };
}
