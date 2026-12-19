import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { signedDealLink, uploadDealFile } from "@/lib/deal-storage";
import { checkDocument, friendlySaleError, isId } from "@/lib/sale";
import { context, isAnswer, json } from "@/lib/franchise-server";

type Params = { params: Promise<{ id: string }> };
type Doc = { id: string; title: string; object_path: string; mime_type: string };

/**
 * GET ?doc=<id>: a 10-minute link to one file (only for the seller and an approved buyer). Opening a file the other
 * side shared is noted on the timeline.
 * POST (multipart: file, title, category): shares a file. The database makes the document row and its path first,
 * then the file is stored at that path; if storing fails the row is withdrawn so nobody sees an empty document.
 */
export async function GET(req: NextRequest, { params }: Params) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const { id } = await params;
  const doc = req.nextUrl.searchParams.get("doc");
  if (!isId(id) || !isId(doc)) return json({ configured: true, error: "This document could not be found." }, 404);
  const r = await dbCall<Doc[]>(ctx.cfg, `/deal_documents?id=eq.${doc}&room_id=eq.${id}&withdrawn_at=is.null&select=id,title,object_path,mime_type`, { subject: ctx.sub });
  const d = r.ok ? r.data?.[0] : null;
  if (!d || !ctx.sub) return json({ configured: true, error: "This document could not be found or was withdrawn." }, 404);
  const ext = d.object_path.split(".").pop();
  const url = await signedDealLink(ctx.cfg, ctx.sub, d.object_path, `${d.title.replace(/[^\w .()-]+/g, "").slice(0, 80) || "document"}.${ext}`);
  if (!url) return json({ configured: true, error: "Could not open this document. Please try again." }, 502);
  await dbCall(ctx.cfg, "/rpc/note_deal_document_opened", { subject: ctx.sub, method: "POST", body: { p_document: d.id } });
  return json({ configured: true, url, expiresInSeconds: 600 });
}

export async function POST(req: NextRequest, { params }: Params) {
  const ctx = context(req, { member: true });
  if (isAnswer(ctx)) return ctx;
  const { id } = await params;
  if (!isId(id) || !ctx.sub) return json({ configured: true, error: "This deal room could not be found." }, 404);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const isFile = !!file && typeof file === "object" && "arrayBuffer" in file;
  const { row, errors } = checkDocument({ title: form?.get("title"), category: form?.get("category"), type: isFile ? (file as File).type : null, size: isFile ? (file as File).size : 0 });
  if (errors.length || !isFile) return json({ configured: true, errors }, 400);
  const ins = await dbCall<Doc[]>(ctx.cfg, "/deal_documents?select=id,title,object_path,mime_type", { subject: ctx.sub, method: "POST", body: { room_id: id, ...row }, returnRows: true });
  const d = ins.ok ? ins.data?.[0] : null;
  if (!d) return json({ configured: true, error: friendlySaleError(ins.error) }, 400);
  const stored = await uploadDealFile(ctx.cfg, ctx.sub, d.object_path, await (file as File).arrayBuffer(), row.mime_type as string);
  if (!stored) {
    await dbCall(ctx.cfg, "/rpc/withdraw_deal_document", { subject: ctx.sub, method: "POST", body: { p_document: d.id } });
    return json({ configured: true, error: "The file could not be stored. Please try again." }, 502);
  }
  return json({ configured: true, document: { id: d.id, title: d.title } }, 201);
}

export const dynamic = "force-dynamic";
