import { type NextRequest } from "next/server";
import { dbCall } from "@/lib/listings-db";
import { context, isAnswer, json } from "@/lib/franchise-server";

/** The current confidentiality promise (NDA) a buyer accepts before asking for a deal room. */
export async function GET(req: NextRequest) {
  const ctx = context(req, { member: false });
  if (isAnswer(ctx)) return ctx;
  const r = await dbCall<{ version: string; title: string; body: string }[]>(ctx.cfg, "/deal_nda_terms?select=version,title,body&is_current=eq.true&limit=1");
  if (!r.ok || !r.data?.[0]) return json({ configured: true, error: "unavailable" }, 503);
  return json({ configured: true, nda: r.data[0] });
}

export const dynamic = "force-dynamic";
