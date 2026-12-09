import { pmPost } from "../pages/clients/api";

/** PUT a file to a one-time Supabase signed upload URL, reporting percent done. */
export function putToSignedUrl(url: string, file: File, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", file);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Upload was rejected. Try again.")));
    xhr.onerror = () => reject(new Error("Upload was interrupted. Check your connection and try again."));
    xhr.send(form);
  });
}

export const MAX_UPLOAD_BYTES = 25_000_000;

/** Ask the server for a signed URL and upload straight to storage. Returns the temporary path, or null when direct upload isn't available. */
export async function uploadDirect(file: File, onProgress?: (pct: number) => void): Promise<string | null> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`That file is ${(file.size / 1_000_000).toFixed(1)} MB. The limit is 25 MB.`);
  const ticket = await pmPost<{ direct?: boolean; path?: string; signedUrl?: string }>("contracts", {
    op: "upload_url",
    filename: file.name,
  });
  if (!ticket.direct || !ticket.path || !ticket.signedUrl) return null;
  await putToSignedUrl(ticket.signedUrl, file, onProgress);
  return ticket.path;
}
