// Runs before the map catalog, including on older installed copies via config.js.
(() => {
  if (!("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  const legacy = !document.querySelector("script[data-travel-updates]");
  const recovery = new URL("./update.html", document.currentScript.src);
  const storageKey = "two-travellers:applied-update:" + recovery.pathname;
  const initial = workers.controller;
  let pending = "", loading = false, checking = false, checkedAt = 0;

  function apply() {
    if (!pending || loading || document.visibilityState === "hidden") return;
    // Preserve an open place editor, account form, or active search.
    if (document.querySelector("dialog[open]") ||
        (document.activeElement?.matches("input, textarea, [contenteditable=true]") &&
         (document.activeElement.value || document.activeElement.textContent))) return;
    try {
      if (sessionStorage.getItem(storageKey) === pending) return;
      sessionStorage.setItem(storageKey, pending);
    } catch {}
    loading = true;
    location.reload();
  }

  function identify(worker) {
    if (!worker) return;
    const channel = new MessageChannel();
    const timeout = setTimeout(() => channel.port1.close(), 3500);
    channel.port1.onmessage = ({data}) => {
      clearTimeout(timeout);
      channel.port1.close();
      if (worker !== workers.controller || typeof data?.version !== "string") return;
      pending = data.version;
      apply();
    };
    try { worker.postMessage({type: "travel-version"}, [channel.port2]); }
    catch { clearTimeout(timeout); channel.port1.close(); }
  }

  workers.addEventListener("controllerchange", () => {
    if (initial || legacy) identify(workers.controller);
  });
  document.addEventListener("close", () => setTimeout(apply, 0), true);
  document.addEventListener("focusout", () => setTimeout(apply, 0));
  async function check(force = false) {
    apply();
    if (loading || checking || document.visibilityState === "hidden" || !navigator.onLine) return;
    if (!force && Date.now() - checkedAt < 60000) return;
    checkedAt = Date.now();
    checking = true;
    try {
      const root = new URL("./", recovery);
      const script = new URL("sw.js", root);
      const installed = await workers.getRegistration(root.href);
      const activeURL = installed?.active && new URL(installed.active.scriptURL);
      // Keep the registration created by the manual updater, including its release query.
      const reg = installed?.scope === root.href && installed.updateViaCache === "none" &&
        activeURL?.origin === script.origin && activeURL.pathname === script.pathname
        ? installed : await workers.register(script, {scope: root.href, updateViaCache: "none"});
      if (!reg.installing) await reg.update();
      if (legacy) identify(workers.controller);
    } catch { /* Offline devices continue using the installed map. */ }
    finally { checking = false; }
  }
  window.addEventListener("online", () => check(true));
  window.addEventListener("pageshow", (event) => check(event.persisted));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  check();
})();
