(() => {
  if (typeof header !== "function" || typeof layout !== "function") return;

  const baseHeader = header;
  const baseLayout = layout;
  const flameIcon =
    '<img class="flame-brand-mark" src="/assets/flameph-icon.webp" width="160" height="160" alt="">';
  const negosyoLogo =
    '<a class="brand nd-header-brand" href="#/" aria-label="NegosyoDepot home"><img class="brand-image header-logo" src="/assets/negosyodepot-logo-360.webp" width="360" height="214" alt="NegosyoDepot.com" decoding="async" fetchpriority="high"></a>';

  function officialHeader() {
    return baseHeader()
      .replace(/<svg class="flame-brand-mark"[\s\S]*?<\/svg>/, flameIcon)
      .replace(/<a class="brand nd-header-brand"[\s\S]*?<\/a>/, negosyoLogo);
  }

  function verifyBrandAssets() {
    document
      .querySelectorAll('img[src="/assets/negosyodepot-logo.png"]')
      .forEach((image) => {
        image.src = "/assets/negosyodepot-logo-360.webp";
        image.width = 360;
        image.height = 214;
        image.decoding = "async";
      });
    document
      .querySelectorAll('img[src="/assets/hero-msme-owner.png"]')
      .forEach((image) => {
        image.src = "/assets/hero-msme-owner-1200.webp";
        image.srcset =
          "/assets/hero-msme-owner-640.webp 640w, /assets/hero-msme-owner-1200.webp 1200w";
        image.sizes = "(max-width: 640px) 100vw, 50vw";
        image.width = 1200;
        image.height = 900;
        image.decoding = "async";
        image.fetchPriority = "high";
      });
    const headerElement = document.querySelector(".site-header");
    if (!headerElement) return;
    const negosyo = headerElement.querySelector(
      '.nd-header-brand img[src="/assets/negosyodepot-logo-360.webp"]',
    );
    const flame = headerElement.querySelector(
      '.flame-ecosystem-brand img[src="/assets/flameph-icon.webp"]',
    );
    if (!negosyo || !flame)
      headerElement.setAttribute("data-brand-assets-missing", "true");
    else headerElement.removeAttribute("data-brand-assets-missing");

    ensureFlameContext();
  }

  function ensureFlameContext() {
    if (!["/login", "/profile-sync"].includes(current)) return;
    const hero = document.querySelector(".page-hero .container");
    if (!hero || hero.querySelector(".flame-context-mark")) return;
    const context = document.createElement("a");
    context.className = "flame-context-mark";
    context.href = "https://www.flameph.org/";
    context.target = "_blank";
    context.rel = "noopener noreferrer";
    context.innerHTML = '<img src="/assets/flameph-logo.webp" width="640" height="213" alt="FLAME PH" decoding="async"><span><strong>FLAME PH account</strong><small>Identity, membership, and approved master profile</small></span>';
    const breadcrumbs = hero.querySelector(".breadcrumbs");
    (breadcrumbs || hero.firstChild)?.after(context);
  }

  window.header = header = officialHeader;
  window.layout = layout = function officialBrandLayout(body) {
    baseLayout(body);
    verifyBrandAssets();
  };

  if (typeof page === "function") page();
})();
