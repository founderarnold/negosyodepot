import { NextResponse, type NextRequest } from "next/server";
import words from "@/lib/chat-words.json";
import { isChatLang } from "@/lib/chat-translate";

// Chat words for one language (FLAME PH Chat, Phase 6): GET /api/chat/words?lang=en|fil|ceb. The same word file as
// MarketplacePH, FLAME PH and Manager's Pizza. Public and the same for everyone, so phones and the CDN may keep it a day.
const W = words as unknown as Record<"en" | "fil" | "ceb", Record<string, string>>;

export function GET(req: NextRequest) {
  const l = req.nextUrl.searchParams.get("lang");
  const lang = isChatLang(l) ? l : "en";
  return NextResponse.json({ lang, words: W[lang] }, { headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } });
}
