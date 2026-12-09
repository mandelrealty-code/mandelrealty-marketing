import { getSupabaseAdmin } from "../supabase.js";
import { opsCancelAwaiting, opsContract, opsContractSource, opsContracts, opsCreateContract } from "../copilot/parity/opsState.js";
import { downloadTemplateBuffer, getTemplateDownloadUrl } from "./contractTemplateStore.js";
import { mergeHostFieldValues, normalizeSignFields, type SignField } from "./signFields.js";
import { stampSignedPdf } from "./stampSignedPdf.js";

export const MAX_CONTRACT_BYTES = 25_000_000;

/** One-time signed URL so the browser can upload a big PDF straight to storage (skips Vercel's 4.5MB body limit). */
export async function createContractUploadUrl(filename: string): Promise<{ path: string; signedUrl: string } | null> {
  if (opsContracts()) return null;
  const safeName = filename.replace(/[^\w.-]+/g, "_") || "contract.pdf";
  const path = `incoming/${crypto.randomUUID()}/${safeName}`;
  const { data, error } = await db().storage.from("pm-contracts").createSignedUploadUrl(path);
  if (error || !data) throw new Error(`Could not start upload: ${error?.message ?? "no URL"}`);
  return { path, signedUrl: data.signedUrl };
}

/** Pull a browser-uploaded file back out of storage, then delete the temporary copy. */
export async function takeIncomingUpload(path: string): Promise<Buffer> {
  if (!/^incoming\/[\w-]+\/[\w.-]+$/.test(path)) throw new Error("Invalid upload path.");
  const { data, error } = await db().storage.from("pm-contracts").download(path);
  if (error || !data) throw new Error("The uploaded file was not found. Try uploading again.");
  const buffer = Buffer.from(await data.arrayBuffer());
  await db().storage.from("pm-contracts").remove([path]).catch(() => undefined);
  return buffer;
}

function sourcePath(id: string) {
  return `${id}/source.pdf`;
}

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type PmContractStatus = "draft" | "awaiting_signature" | "signed" | "expired";

export type PmContract = {
  id: string;
  created_at: string;
  client_id: string | null;
  property_id: string | null;
  title: string;
  filename: string;
  mime: string;
  storage_path: string;
  signed_on: string | null;
  effective_from: string | null;
  effective_to: string | null;
  status: PmContractStatus;
  note: string;
  template_id?: string | null;
  signature_name?: string;
  signature_image_path?: string;
  signed_storage_path?: string;
  signed_at?: string | null;
  sign_fields?: import("./signFields.js").SignField[];
  /** One-time CRM magic-link token (null for OPS portal contracts). */
  sign_token?: string | null;
  sign_token_used_at?: string | null;
};

export async function listContracts(input: {
  client_id?: string;
  property_id?: string;
}): Promise<PmContract[]> {
  const parity = opsContracts(input.client_id);
  if (parity) {
    if (!input.property_id) return parity;
    // A client's own contract (no property chosen) also shows on that client's properties.
    return parity.filter((row) => row.property_id === input.property_id || (Boolean(input.client_id) && !row.property_id));
  }
  let q = db().from("pm_contracts").select("*").order("created_at", { ascending: false });
  if (input.client_id) q = q.eq("client_id", input.client_id);
  if (input.property_id) {
    // On a client's property: this property's contracts plus the client's own contracts not tied to a property.
    q = input.client_id ? q.or(`property_id.eq.${input.property_id},property_id.is.null`) : q.eq("property_id", input.property_id);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as PmContract[];
}

export async function createContract(input: {
  client_id?: string | null;
  property_id?: string | null;
  title: string;
  filename: string;
  mime: string;
  buffer: Buffer;
  signed_on?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
  status?: PmContractStatus;
  note?: string;
  template_id?: string | null;
  sign_fields?: SignField[];
  /** Unstamped PDF so later edits can re-place fields without double-stamping MRG signatures. */
  sourceBuffer?: Buffer;
  /** CRM magic-link token only — leave unset for OPS portal invites. */
  sign_token?: string | null;
}): Promise<PmContract> {
  const parityOn = opsContracts();
  if (parityOn) return opsCreateContract(input);
  const title = input.title.trim() || input.filename.trim() || "Contract";
  if (!input.client_id && !input.property_id) {
    throw new Error("client_id or property_id required.");
  }
  if (!input.buffer.length) throw new Error("Empty file.");
  if (input.buffer.length > MAX_CONTRACT_BYTES) throw new Error("File too large (max 25MB).");

  const insert: Record<string, unknown> = {
    client_id: input.client_id || null,
    property_id: input.property_id || null,
    title,
    filename: input.filename.trim() || "contract.pdf",
    mime: input.mime || "application/pdf",
    signed_on: input.signed_on || null,
    effective_from: input.effective_from || null,
    effective_to: input.effective_to || null,
    status: input.status || "signed",
    note: (input.note ?? "").trim(),
    template_id: input.template_id || null,
    sign_fields: normalizeSignFields(input.sign_fields),
    storage_path: "",
  };
  if (input.sign_token) insert.sign_token = input.sign_token;

  const { data: row, error } = await db()
    .from("pm_contracts")
    .insert(insert)
    .select("*")
    .single();
  if (error) {
    const msg = error.message || "Could not create contract.";
    if (/sign_token/i.test(msg) && /does not exist|Could not find|schema cache/i.test(msg)) {
      throw new Error("Magic signing needs a DB column. Run supabase/crm_sign_token_v1.sql in Supabase, then retry.");
    }
    throw new Error(msg);
  }

  const contract = row as PmContract;
  const safeName = input.filename.replace(/[^\w.-]+/g, "_") || "contract.pdf";
  const storagePath = `${contract.id}/${safeName}`;

  const { error: upErr } = await db()
    .storage.from("pm-contracts")
    .upload(storagePath, input.buffer, {
      contentType: input.mime || "application/pdf",
      upsert: true,
    });
  if (upErr) {
    await db().from("pm_contracts").delete().eq("id", contract.id);
    throw new Error(`Storage upload failed: ${upErr.message}`);
  }

  if (input.sourceBuffer?.length) {
    const { error: srcErr } = await db()
      .storage.from("pm-contracts")
      .upload(sourcePath(contract.id), input.sourceBuffer, {
        contentType: input.mime || "application/pdf",
        upsert: true,
      });
    if (srcErr) {
      await db().storage.from("pm-contracts").remove([storagePath]).catch(() => undefined);
      await db().from("pm_contracts").delete().eq("id", contract.id);
      throw new Error(`Source PDF upload failed: ${srcErr.message}`);
    }
  }

  const { data: updated, error: updErr } = await db()
    .from("pm_contracts")
    .update({ storage_path: storagePath })
    .eq("id", contract.id)
    .select("*")
    .single();
  if (updErr) throw updErr;
  return updated as PmContract;
}

export async function deleteContract(id: string): Promise<void> {
  const { data, error } = await db()
    .from("pm_contracts")
    .select("storage_path, signed_storage_path, signature_image_path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  const { data: files } = await db().storage.from("pm-contracts").list(id);
  const listed = (files ?? []).map((f) => `${id}/${f.name}`);
  const extra = [
    typeof data?.storage_path === "string" ? data.storage_path : "",
    typeof data?.signed_storage_path === "string" ? data.signed_storage_path : "",
    typeof data?.signature_image_path === "string" ? data.signature_image_path : "",
    sourcePath(id),
  ];
  const paths = [...new Set([...listed, ...extra].filter(Boolean))];
  if (paths.length) {
    await db().storage.from("pm-contracts").remove(paths).catch(() => undefined);
  }
  const { error: delErr } = await db().from("pm_contracts").delete().eq("id", id);
  if (delErr) throw delErr;
}

export async function getContract(id: string): Promise<PmContract | null> {
  const parity = opsContract(id);
  if (parity) return parity;
  if (opsContracts()) return null;
  const { data, error } = await db()
    .from("pm_contracts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as PmContract | null) ?? null;
}

export async function getContractDownloadUrl(id: string): Promise<string> {
  const contract = await getContract(id);
  if (!contract) throw new Error("Contract not found.");
  const path =
    (contract.status === "signed" && contract.signed_storage_path) ||
    contract.storage_path ||
    "";
  if (!path) throw new Error("No file on this contract.");
  const { data: signed, error: signErr } = await db()
    .storage.from("pm-contracts")
    .createSignedUrl(path, 60 * 10);
  if (signErr || !signed?.signedUrl) {
    throw new Error(signErr?.message || "Could not create download link.");
  }
  return signed.signedUrl;
}

export async function downloadContractBuffer(id: string): Promise<{
  buffer: Buffer;
  filename: string;
  mime: string;
  contract: PmContract;
}> {
  const contract = await getContract(id);
  if (!contract) throw new Error("Contract not found.");
  const path =
    (contract.status === "signed" && contract.signed_storage_path) ||
    contract.storage_path ||
    "";
  if (!path) throw new Error("No file on this contract.");
  const { data, error } = await db().storage.from("pm-contracts").download(path);
  if (error || !data) throw new Error(error?.message || "Could not download file.");
  const ab = await data.arrayBuffer();
  return {
    buffer: Buffer.from(ab),
    filename: contract.filename || "agreement.pdf",
    mime: contract.mime || "application/pdf",
    contract,
  };
}

async function hasStorageFile(path: string): Promise<boolean> {
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const name = path.includes("/") ? path.slice(path.lastIndexOf("/") + 1) : path;
  const { data } = await db().storage.from("pm-contracts").list(folder || undefined);
  return (data ?? []).some((f) => f.name === name);
}

async function signedUrlFor(path: string): Promise<string> {
  const { data: signed, error } = await db()
    .storage.from("pm-contracts")
    .createSignedUrl(path, 60 * 10);
  if (error || !signed?.signedUrl) {
    throw new Error(error?.message || "Could not create download link.");
  }
  return signed.signedUrl;
}

/** Unstamped PDF for re-placing fields. Falls back to the template, then the sent file. */
export async function downloadContractSourceBuffer(id: string): Promise<{
  buffer: Buffer;
  filename: string;
  mime: string;
  title: string;
  template_id: string | null;
  contract: PmContract;
}> {
  const parity = opsContractSource(id);
  if (parity) {
    return {
      buffer: parity.buffer,
      filename: parity.contract.filename || "agreement.pdf",
      mime: parity.contract.mime || "application/pdf",
      title: parity.contract.title,
      template_id: parity.contract.template_id || null,
      contract: parity.contract,
    };
  }
  const contract = await getContract(id);
  if (!contract) throw new Error("Contract not found.");

  const tryDownload = async (path: string): Promise<Buffer | null> => {
    const { data, error } = await db().storage.from("pm-contracts").download(path);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  };

  let buffer: Buffer | null = await tryDownload(sourcePath(contract.id));
  if (!buffer && contract.template_id) {
    try {
      const t = await downloadTemplateBuffer(contract.template_id);
      buffer = t.buffer;
    } catch {
      buffer = null;
    }
  }
  if (!buffer && contract.storage_path) {
    buffer = await tryDownload(contract.storage_path);
  }
  if (!buffer?.length) throw new Error("No PDF on this contract.");

  return {
    buffer,
    filename: contract.filename || "agreement.pdf",
    mime: contract.mime || "application/pdf",
    title: contract.title,
    template_id: contract.template_id || null,
    contract,
  };
}

/** URL for the field placer — source PDF if we have it, else template, else the sent file. */
export async function getContractEditPdfUrl(id: string): Promise<string> {
  const contract = await getContract(id);
  if (!contract) throw new Error("Contract not found.");
  if (await hasStorageFile(sourcePath(contract.id))) {
    return signedUrlFor(sourcePath(contract.id));
  }
  if (contract.template_id) {
    try {
      return await getTemplateDownloadUrl(contract.template_id);
    } catch {
      /* fall through to the sent file */
    }
  }
  return getContractDownloadUrl(id);
}

export async function cancelAwaitingContracts(clientId: string, note?: string): Promise<void> {
  if (opsContracts()) {
    opsCancelAwaiting(clientId, note || "Superseded");
    return;
  }
  const { error } = await db()
    .from("pm_contracts")
    .update({
      status: "draft",
      note: note || "Superseded",
    })
    .eq("client_id", clientId)
    .eq("status", "awaiting_signature");
  if (error) throw error;
}

/** Cancel prior awaiting_signature rows for a client, then create a new pending PDF. */
export async function assignAwaitingContract(input: {
  client_id: string;
  property_id?: string | null;
  title: string;
  filename: string;
  mime: string;
  buffer: Buffer;
  template_id?: string | null;
  sign_fields?: SignField[];
  sourceBuffer?: Buffer;
  sign_token?: string | null;
}): Promise<PmContract> {
  await cancelAwaitingContracts(input.client_id, "Superseded by newer invite");

  return createContract({
    client_id: input.client_id,
    property_id: input.property_id || null,
    title: input.title,
    filename: input.filename,
    mime: input.mime,
    buffer: input.buffer,
    status: "awaiting_signature",
    template_id: input.template_id || null,
    sign_fields: input.sign_fields,
    sourceBuffer: input.sourceBuffer,
    sign_token: input.sign_token || null,
  });
}

export async function getContractBySignToken(token: string): Promise<PmContract | null> {
  const clean = token.trim();
  if (!clean) return null;
  if (opsContracts()) {
    const all = opsContracts() || [];
    return all.find((c) => c.sign_token === clean) || null;
  }
  const { data, error } = await db()
    .from("pm_contracts")
    .select("*")
    .eq("sign_token", clean)
    .maybeSingle();
  if (error) throw error;
  return (data as PmContract | null) ?? null;
}

export async function getAwaitingContractForClient(
  clientId: string,
): Promise<PmContract | null> {
  const { data, error } = await db()
    .from("pm_contracts")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "awaiting_signature")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as PmContract | null) ?? null;
}

export async function listSignedContractsForClient(
  clientId: string,
): Promise<PmContract[]> {
  const { data, error } = await db()
    .from("pm_contracts")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "signed")
    .order("signed_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as PmContract[];
}

export async function markContractSigned(input: {
  id: string;
  signature_name: string;
  signature_image_base64?: string | null;
  fields?: SignField[];
  /** When true, consume the CRM magic-link token (OPS portal leaves this unset). */
  consumeSignToken?: boolean;
}): Promise<PmContract> {
  const name = input.signature_name.trim();
  if (!name) throw new Error("Typed legal name is required.");
  const contract = await getContract(input.id);
  if (!contract) throw new Error("Contract not found.");
  if (contract.status === "signed") return contract;
  if (contract.status !== "awaiting_signature" && contract.status !== "draft") {
    throw new Error("This agreement is not open for signature.");
  }
  if (!contract.storage_path) throw new Error("Agreement PDF missing.");

  const { data: pdfBlob, error: dlErr } = await db()
    .storage.from("pm-contracts")
    .download(contract.storage_path);
  if (dlErr || !pdfBlob) throw new Error(dlErr?.message || "Could not load agreement PDF.");
  const pdfBuffer = Buffer.from(await pdfBlob.arrayBuffer());

  let signaturePng: Buffer | null = null;
  let signatureImagePath = "";
  if (input.signature_image_base64?.trim()) {
    const raw = input.signature_image_base64.trim().replace(/^data:image\/\w+;base64,/, "");
    const img = Buffer.from(raw, "base64");
    if (img.length > 0 && img.length < 2_000_000) {
      signaturePng = img;
      signatureImagePath = `${contract.id}/signature.png`;
      const { error: imgErr } = await db()
        .storage.from("pm-contracts")
        .upload(signatureImagePath, img, {
          contentType: "image/png",
          upsert: true,
        });
      if (imgErr) throw new Error(`Signature upload failed: ${imgErr.message}`);
    }
  }

  const stored = normalizeSignFields(contract.sign_fields);
  const incoming = normalizeSignFields(input.fields);
  const fields = mergeHostFieldValues(stored, incoming);
  const today = new Date().toISOString().slice(0, 10);
  const stamped = await stampSignedPdf({
    pdfBuffer,
    fields: fields.filter((f) => f.party !== "mrg"),
    signerName: name,
    signedOnLabel: today,
    signaturePng,
  });

  const signedPath = `${contract.id}/signed-${contract.filename || "agreement.pdf"}`;
  const { error: upErr } = await db()
    .storage.from("pm-contracts")
    .upload(signedPath, stamped, {
      contentType: contract.mime || "application/pdf",
      upsert: true,
    });
  if (upErr) throw new Error(`Signed PDF save failed: ${upErr.message}`);

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: "signed",
    signed_on: today,
    signed_at: now,
    signature_name: name,
    signature_image_path: signatureImagePath,
    signed_storage_path: signedPath,
    note: input.consumeSignToken
      ? `Signed via magic link by ${name}`
      : `Signed in owner portal by ${name}`,
  };
  if (input.consumeSignToken) patch.sign_token_used_at = now;

  const { data: updated, error } = await db()
    .from("pm_contracts")
    .update(patch)
    .eq("id", contract.id)
    .select("*")
    .single();
  if (error) throw error;
  return updated as PmContract;
}

/** Ensure OPS Clients → Contracts can find this row by client_id. */
export async function setContractClientId(
  contractId: string,
  clientId: string,
): Promise<PmContract> {
  const id = contractId.trim();
  const cid = clientId.trim();
  if (!id || !cid) throw new Error("contractId and clientId required.");
  const { data, error } = await db()
    .from("pm_contracts")
    .update({ client_id: cid })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as PmContract;
}

/** Regenerate magic-link token (resets 7-day window). */
export async function refreshContractSignToken(
  contractId: string,
  signToken: string,
): Promise<PmContract> {
  const id = contractId.trim();
  const token = signToken.trim();
  if (!id || !token) throw new Error("contractId and signToken required.");
  const now = new Date().toISOString();
  const { data, error } = await db()
    .from("pm_contracts")
    .update({
      sign_token: token,
      sign_token_used_at: null,
      created_at: now,
    })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as PmContract;
}
