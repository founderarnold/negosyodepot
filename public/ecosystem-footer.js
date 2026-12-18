// Compact ecosystem orientation shown after the app shell on every route.
(function () {
  var APPS = [
    {
      name: "FLAME PH",
      focus: "Community, learning, tools, membership, and your master profile.",
      href: "https://www.flameph.org/",
      logo: "/assets/flameph-logo.webp",
      alt: "FLAME PH",
    },
    {
      name: "MarketplacePH",
      focus: "Products and services marketplace, jobs, hiring, and ordinary delivery or rider flows.",
      href: "https://www.marketplaceph.com/",
    },
    {
      name: "NegosyoDepot",
      focus: "Businesses for sale or pasalo, business opportunities, B2B capabilities, and Fulfillment by MSMEs.",
      href: "#/",
      logo: "/assets/negosyodepot-logo-360.webp",
      alt: "NegosyoDepot.com",
      current: true,
    },
  ];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function build() {
    if (document.getElementById("eco-strip")) return;
    var s = el("section", "eco-strip"); s.id = "eco-strip"; s.setAttribute("aria-labelledby", "eco-h");
    var wrap = el("div", "eco-wrap");
    var h = el("h2", "eco-title", "Know where to do each task"); h.id = "eco-h";
    wrap.appendChild(h);
    wrap.appendChild(el("p", "eco-text", "Three focused apps in the FLAME PH ecosystem."));
    var ul = el("ul", "eco-list");
    APPS.forEach(function (a) {
      var li = el("li");
      var box = el("a", "eco-app" + (a.current ? " eco-here" : ""));
      box.href = a.href;
      if (!a.current) { box.target = "_blank"; box.rel = "noopener noreferrer"; }
      else box.setAttribute("aria-current", "page");
      var heading = el("span", "eco-app-heading");
      if (a.logo) {
        var image = document.createElement("img");
        image.className = "eco-logo " + (a.current ? "eco-logo-negosyo" : "eco-logo-flame");
        image.src = a.logo; image.alt = a.alt; image.loading = "lazy"; image.decoding = "async";
        image.width = a.current ? 360 : 640; image.height = a.current ? 214 : 213;
        heading.appendChild(image);
      } else heading.appendChild(el("span", "eco-marketplace-mark", "MarketplacePH"));
      var name = el("span", "eco-name", a.logo ? a.name : "");
      if (a.current) name.appendChild(el("span", "eco-badge", "Current app"));
      heading.appendChild(name); box.appendChild(heading);
      box.appendChild(el("span", "eco-focus", a.focus));
      li.appendChild(box); ul.appendChild(li);
    });
    wrap.appendChild(ul); s.appendChild(wrap);
    var app = document.getElementById("app");
    if (app && app.parentNode) app.parentNode.insertBefore(s, app.nextSibling); else document.body.appendChild(s);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
