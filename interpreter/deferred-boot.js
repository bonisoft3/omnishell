import { scriptURL } from "./script-url.js";

/**
 * @param {new (callback: (list: {getEntriesByName(name: string): object[]}, observer: {disconnect(): void}) => void) => {observe(options: {type: string, buffered: boolean}): void}} Observer
 */
export function startDeferredBoot(document, Observer = PerformanceObserver) {
  const loader = document.querySelector("script[data-pronto-boot]");
  if (!loader) throw new Error("the document has no deferred boot");
  const ahead = JSON.parse(loader.dataset.prontoPreloads);
  const src = loader.dataset.prontoBoot;
  const start = () => {
    const links = document.createDocumentFragment();
    for (const attrs of ahead) {
      const link = document.createElement("link");
      for (const [name, value] of Object.entries(attrs)) link.setAttribute(name, value);
      links.append(link);
    }
    document.head.append(links);
    const activate = () => {
      const boot = document.createElement("script");
      boot.type = "module";
      boot.src = scriptURL(src, document.baseURI);
      if (loader.dataset.prontoBootIntegrity) boot.integrity = loader.dataset.prontoBootIntegrity;
      loader.replaceWith(boot);
    };
    // A painted prefix can still be waiting on regions and its read handoff.
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", activate, { once: true });
    else activate();
  };
  // A hidden document may never paint. The gate runs after parsing and
  // releases boot even when the shell must draw login from scratch.
  if (loader.dataset.prontoGate) {
    return import("./signin.js").then(async ({ prepareDocument }) => {
      await prepareDocument(document, JSON.parse(loader.dataset.prontoGate));
      start();
    }).catch((error) => {
      document.body.textContent = "Unable to start sign-in. Reload the page.";
      throw error;
    });
  }
  new Observer((list, observer) => {
    if (!list.getEntriesByName("first-contentful-paint").length) return;
    observer.disconnect();
    start();
  }).observe({ type: "paint", buffered: true });
}

if (typeof document !== "undefined" && document.querySelector("script[data-pronto-boot]")) startDeferredBoot(document);
