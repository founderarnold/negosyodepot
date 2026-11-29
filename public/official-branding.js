(() => {
  if (typeof header !== "function" || typeof layout !== "function") return;

  const baseHeader = header;
  const baseLayout = layout;
  const flameIcon = '<img class="flame-brand-mark" src="/assets/flameph-icon.webp" width="160" height="160" alt="">';
  const negosyoLogo = '<a class="brand nd-header-brand" href="#/" aria-label="NegosyoDepot home"><img class="brand-image header-logo" src="/assets/negosyodepot-logo.png" width="1200" height="713" alt="NegosyoDepot.com"></a>';

  function officialHeader() {
    return baseHeader()
      .replace(/<svg class="flame-brand-mark"[\s\S]*?<\/svg>/, flameIcon)
      .replace(/<a class="brand nd-header-brand"[\s\S]*?<\/a>/, negosyoLogo);
  }

  function verifyBrandAssets() {
    const headerElement = document.querySelector(".site-header");
    if (!headerElement) return;
    const negosyo = headerElement.querySelector('.nd-header-brand img[src="/assets/negosyodepot-logo.png"]');
    const flame = headerElement.querySelector('.flame-ecosystem-brand img[src="/assets/flameph-icon.webp"]');
    if (!negosyo || !flame) headerElement.setAttribute("data-brand-assets-missing", "true");
  }

  window.header = header = officialHeader;
  window.layout = layout = function officialBrandLayout(body) {
    baseLayout(body);
    verifyBrandAssets();
  };

  if (typeof page === "function") page();
})();
