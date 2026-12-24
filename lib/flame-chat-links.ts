// FLAME PH Phase 7 Step 10 (24 Dec 2026): "Message on FLAME PH" and "Call on FLAME PH" next to a NegosyoDepot
// conversation. They open the FLAME PH chat with the same person, with the member's own FLAME PH sign-in.
// A link carries only "negosyodepot" and this site's own conversation id: the same "ref" this site already sends to the
// FLAME PH one-inbox list (lib/inbox.ts ownChatRows). No names, no message text, no passes. FLAME PH lets only the two
// people in that conversation through, and a Call link only gets the chat ready (the person taps Call themselves).
// Nothing on NegosyoDepot changes when someone taps these: offers, quotes, deals and payments stay here.

export type LinkMode = "off" | "pilot" | "everyone";
const mode = (v: unknown): LinkMode => (v === "pilot" || v === "everyone" ? v : "off");

/** FLAME PH's switch (Admin > Chat launch > Quick inbox) as this site reads it. Unknown = off. */
export const cleanLinkSwitch = (j: unknown): { links: LinkMode; calls: LinkMode } => {
  const o = (j && typeof j === "object" ? j : {}) as { links?: unknown; calls?: unknown };
  return { links: mode(o.links), calls: mode(o.calls) };
};

export async function flameLinkSwitch(hub: string, fetcher: typeof fetch = fetch): Promise<{ links: LinkMode; calls: LinkMode }> {
  try {
    const r = await fetcher(`${hub}/api/ecosystem/chat-links`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) } as RequestInit);
    return r.ok ? cleanLinkSwitch(await r.json()) : cleanLinkSwitch(null);
  } catch { return cleanLinkSwitch(null); }
}
