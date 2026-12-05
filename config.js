// Copy the project URL and publishable key from the Supabase project settings.
window.TRAVEL_CONFIG = { url: "", publishableKey: "" };

// Older installed pages already request this file network-first.
if (typeof document !== "undefined" && !document.querySelector("script[data-travel-updates]")) {
  const updates = document.createElement("script");
  updates.src = new URL("update-client.js", document.currentScript.src).href;
  document.head.append(updates);
}
