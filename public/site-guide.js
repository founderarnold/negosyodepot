/*
 * Which site is for you (owner, 21 Dec 2026): NegosyoDepot is for business-to-business buying and selling (bulk
 * orders, suppliers, franchises, businesses for sale, services, fulfillment); MarketplacePH is for retail (one piece,
 * for yourself or your family). Home shows, right after "What do you want to do?":
 *  1. NegosyoDepot's flagship B2B programs, each opening a page that already exists;
 *  2. a note that active B2B members can be considered to pre-qualify as FLAME PH chapter builders, meetup venues
 *     or community leaders (FLAME PH's chapter team still reviews every application; nothing is approved here);
 *  3. a short "Buying retail?" panel that sends shoppers to MarketplacePH.
 * Reads only what this device already knows (NDJourney.context()); no server. Loaded after journey.js.
 * Rollback: remove it from the bundle list in scripts/build-bundles.mjs.
 */
(() => {
  const FLAME = "https://www.flameph.org";
  const MARKETPLACE = "https://www.marketplaceph.com/";
  const LINKS = {
    builder: `${FLAME}/get-involved/chapter-builder`,
    venue: `${FLAME}/get-involved/chapter-builder#venue`,
    leader: `${FLAME}/get-involved/chapter-leader`,
    groupOrder: `${FLAME}/group-order`,
  };

  // Flagship B2B programs: [title, one line, href]. Every link opens a page that already exists.
  const PROGRAMS = [
    ["Post a bulk buying requirement", "Say what you need, how many and by when. Suppliers answer with prices by quantity.", "#/requirements/new"],
    ["Find suppliers and manufacturers", "Compare minimum orders, price tiers, lead times and delivery areas.", "#/suppliers"],
    ["Sell to other businesses", "Build a supplier profile and quote on buying requirements that match.", "#/supplier"],
    ["Join or start a group order", "Buy together with other FLAME PH members for a bulk price.", LINKS.groupOrder],
    ["Franchises and negosyo packages", "Every franchise shows the same card: total cost, fees, term, territory and support.", "#/franchise"],
    ["Buy or sell a business", "Businesses for sale and pasalo, with a private deal room.", "#/buy-business"],
    ["Hire business professionals", "Fixed-scope service packages for permits, books, branding and more.", "#/services"],
    ["Fulfillment by MSMEs", "Local storage, packing and delivery run by FLAME PH members.", "#/fulfillment"],
  ];

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const external = (href) => /^https:\/\//.test(href);

  /** Pure: how many kinds of B2B activity this device shows, from NDJourney.context(). */
  const b2bActivity = (c = {}) => {
    const n = (v) => (Number(v) > 0 ? Number(v) : 0);
    return [
      n(c.reqOpen) + n(c.reqQuotes) + n(c.reqAwarded) + n(c.requests) > 0, // posted a buying requirement
      !!c.supDraft || ["in_review", "published"].includes(c.supStatus) || n(c.supRequestsOpen) + n(c.reqWaiting) > 0, // supplier
      !!c.svDraft || ["in_review", "published"].includes(c.svStatus) || n(c.svPublished) > 0, // professional services
      !!c.franchiseReady || n(c.frAsked) > 0, // franchise listing or inquiries
      !!c.teaserDraft || !!c.teaserSent || n(c.dealBuyerOpen) + n(c.dealSellerOpen) + n(c.dealSellerWaiting) > 0, // business sale deals
    ].filter(Boolean).length;
  };

  const program = ([title, text, href]) => `<li><a class="nd-guide-program" href="${esc(href)}"${external(href) ? ' rel="noopener"' : ""}>`
    + `<strong>${esc(title)}</strong><small>${esc(text)}</small><span class="nd-guide-go" aria-hidden="true">›</span></a></li>`;

  const guide = () => {
    let active = 0;
    try { active = b2bActivity(window.NDJourney?.context?.() || {}); } catch {}
    const yours = active
      ? `<p class="nd-guide-yours"><strong>You have already started B2B work here.</strong> Mention it when you apply: it shows you can bring local businesses together.</p>`
      : "";
    return `<section class="nd-guide" aria-labelledby="ndGuideTitle"><div class="nd-guide-inner">`
      + `<p class="nd-guide-kicker">Business to business · bulk orders</p>`
      + `<h2 id="ndGuideTitle">NegosyoDepot is for buying and selling between businesses</h2>`
      + `<p class="nd-guide-lead">Ordering by the case or by the hundred, supplying other businesses, or closing a deal with another business? You are in the right place. Start with one of these:</p>`
      + `<ul class="nd-guide-programs">${PROGRAMS.map(program).join("")}</ul>`
      + `<div class="nd-guide-panels">`
      + `<section class="nd-guide-panel nd-guide-lead-panel" aria-labelledby="ndGuideLeader"><h3 id="ndGuideLeader">Active B2B members may pre-qualify as FLAME PH community leaders</h3>`
      + `<p>Members who post bulk requirements, supply other businesses, run group orders or close deals here can be considered to pre-qualify as a FLAME PH chapter builder, chapter meetup venue or community leader in their city or town. The FLAME PH chapter team reviews every application; pre-qualifying is not an approval.</p>${yours}`
      + `<ul class="nd-guide-links">`
      + `<li><a href="${LINKS.builder}" rel="noopener">Be a chapter builder</a></li>`
      + `<li><a href="${LINKS.venue}" rel="noopener">Offer your place as a meetup venue</a></li>`
      + `<li><a href="${LINKS.leader}" rel="noopener">Lead your local chapter</a></li>`
      + `</ul></section>`
      + `<section class="nd-guide-panel nd-guide-retail" aria-labelledby="ndGuideRetail"><h3 id="ndGuideRetail">Buying for yourself or your family? Shop on MarketplacePH</h3>`
      + `<p>For retail, one piece at a time, MarketplacePH is the better fit:</p>`
      + `<ul class="nd-guide-ticks"><li>Shop small quantities from Filipino sellers near you</li><li>Order with a local rider for delivery</li><li>Check a seller before you pay</li><li>Same FLAME PH account and the same reward points</li></ul>`
      + `<a class="nd-guide-btn" href="${MARKETPLACE}" rel="noopener">Shop retail on MarketplacePH</a>`
      + `</section></div></div></section>`;
  };

  window.NDSiteGuide = { PROGRAMS, LINKS, MARKETPLACE, b2bActivity, guide };

  if (typeof home !== "function") return;
  const previousHome = home;
  window.home = function siteGuideHome() {
    const html = previousHome();
    // Right after "What do you want to do?" (journey.js), before the first ordinary home section.
    const at = html.indexOf('<section class="section">');
    return at < 0 ? html + guide() : html.slice(0, at) + guide() + html.slice(at);
  };
})();
