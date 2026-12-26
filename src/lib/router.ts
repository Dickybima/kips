// Clean URLs: www.trykips.app/explore instead of www.trykips.app/#/explore.
// Pages are read from the path and moved between with the History API, so
// navigating stays instant. Vercel serves index.html for these paths.

const EVENT = "kips:navigate";

/** Turns an old #/ link (www.trykips.app/#/explore) into its clean path, keeping it working. */
export function upgradeHashUrl(loc: Pick<Location, "hash" | "pathname">, replace: (url: string) => void): void {
  if (loc.hash.startsWith("#/") && (loc.pathname === "/" || loc.pathname === "")) replace(loc.hash.slice(1));
}

/** Goes to an in-app path ("/explore", "/agent/0x...", "/agent?name=Atlas") without reloading. */
export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  if (path === location.pathname + location.search) return;
  if (opts.replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  window.dispatchEvent(new Event(EVENT));
}

/** Calls `fn` whenever the in-app path changes (links, back and forward). */
export function onNavigate(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("popstate", fn);
  };
}

/** Paths that are served by the server, not by the app. */
const SERVER_PATHS = /^\/(api|t|assets|fonts)(\/|$)|\.[a-z0-9]+$/i;

/** True for a click on a same-site link the app should handle itself. */
export function isAppLink(a: HTMLAnchorElement, e: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">): boolean {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (a.target && a.target !== "_self") return false;
  if (a.hasAttribute("download")) return false;
  const href = a.getAttribute("href") ?? "";
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  return !SERVER_PATHS.test(href.split(/[?#]/)[0]);
}

/** Lets plain <a href="/..."> links move inside the app instead of reloading the page. */
export function interceptLinks(): () => void {
  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.("a");
    if (!a || !isAppLink(a, e)) return;
    e.preventDefault();
    navigate(a.getAttribute("href")!);
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}
