(() => {
  let installPrompt = null;
  // The Add to Home Screen page has #installAppButton; the menu and the Me page have [data-install-app] boxes.
  const buttons = () => document.querySelectorAll("#installAppButton, [data-install-app]");
  const statuses = () => document.querySelectorAll("#installStatus, [data-install-status]");
  const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const refreshInstallUI = () => {
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    buttons().forEach((b) => { b.hidden = !installPrompt || standalone; });
    let text;
    if (standalone) text = "NegosyoDepot is already installed on this device.";
    else if (installPrompt) text = "Your browser can add NegosyoDepot as an app on this device.";
    else if (isIOS()) text = "On iPhone or iPad, open this page in Safari and use Share → Add to Home Screen.";
    else text = "Use your browser’s menu for the install option. It appears when your browser supports installation.";
    statuses().forEach((m) => { m.textContent = text; });
  };
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    refreshInstallUI();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    refreshInstallUI();
    statuses().forEach((m) => { m.textContent = "NegosyoDepot was added to this device."; });
  });
  document.addEventListener("click", async event => {
    if (!event.target.closest("#installAppButton, [data-install-app]")) return;
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    refreshInstallUI();
  });
  window.addEventListener("hashchange", () => setTimeout(refreshInstallUI, 0));
  // The menu drawer is drawn with each page; fill its box when it opens.
  document.addEventListener("click", (event) => { if (event.target.closest("[data-nd-open-menu], [data-nd-acc]")) setTimeout(refreshInstallUI, 0); });
  window.addEventListener("DOMContentLoaded", refreshInstallUI);
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("/service-worker.js").catch(() => {}));
  }
})();
