(() => {
  let opener = null;
  const visible = (e) => e && !e.hidden && e.getClientRects().length > 0,
    focusable = (r) =>
      [
        ...r.querySelectorAll(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])',
        ),
      ].filter(visible);
  document.addEventListener(
    "click",
    (e) => {
      if (e.target.closest("[data-open-signup]"))
        opener = e.target.closest("[data-open-signup]");
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find(visible);
    if (!d) return;
    if (e.key === "Escape") {
      e.preventDefault();
      d.querySelector("[data-close-signup],.modal-close")?.click();
      opener?.focus();
      return;
    }
    if (e.key !== "Tab") return;
    const a = focusable(d),
      f = a[0],
      l = a.at(-1);
    if (!f) return;
    if (e.shiftKey && document.activeElement === f) {
      e.preventDefault();
      l.focus();
    } else if (!e.shiftKey && document.activeElement === l) {
      e.preventDefault();
      f.focus();
    }
  });
  document.addEventListener(
    "invalid",
    (e) => {
      const f = e.target.form;
      if (!f) return;
      let b = f.querySelector(".quality-error-summary");
      if (!b) {
        b = document.createElement("div");
        b.className = "quality-error-summary";
        b.tabIndex = -1;
        b.setAttribute("role", "alert");
        f.prepend(b);
      }
      const bad = [...f.querySelectorAll(":invalid")],
        names = bad.map(
          (x) =>
            x.labels?.[0]?.textContent?.trim() ||
            x.getAttribute("aria-label") ||
            "Required field",
        );
      b.innerHTML = `<b>Please review ${bad.length} field${bad.length === 1 ? "" : "s"}.</b><p>${names.join("; ")}</p>`;
      requestAnimationFrame(() => b.focus());
    },
    true,
  );
  function enhance() {
    document.querySelectorAll(".table-wrap").forEach((x, i) => {
      x.tabIndex = 0;
      x.setAttribute("role", "region");
      x.setAttribute(
        "aria-label",
        x.getAttribute("aria-label") || `Scrollable data table ${i + 1}`,
      );
    });
    const f = document.querySelector(".content-grid>.filters");
    if (f && !f.classList.contains("quality-filter-drawer")) {
      f.classList.add("quality-filter-drawer");
      f.dataset.open = "false";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-outline quality-filter-toggle";
      b.setAttribute("aria-expanded", "false");
      b.innerHTML = "Refine results <span aria-hidden=true>⌄</span>";
      f.before(b);
      b.onclick = () => {
        const o = f.dataset.open !== "true";
        f.dataset.open = String(o);
        b.setAttribute("aria-expanded", String(o));
        b.querySelector("span").textContent = o ? "⌃" : "⌄";
        if (o) f.querySelector("input,button")?.focus();
      };
    }
    document.querySelectorAll("img:not([loading])").forEach((img) => {
      if (!img.closest(".hero-art,.brand")) img.loading = "lazy";
      img.decoding = "async";
    });
  }
  new MutationObserver(enhance).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  addEventListener("DOMContentLoaded", enhance);
  addEventListener("hashchange", () => requestAnimationFrame(enhance));
})();
