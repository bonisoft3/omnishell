// Custom app boots register the worker too; the shell owns the first-visit
// handoff so they share the same revalidation as worker-controlled navigations.
export function revalidateFirstNavigation() {
  if (!navigator.serviceWorker || navigator.serviceWorker.controller) return;
  const loaded = document.readyState === "complete" ? Promise.resolve()
    : new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
  Promise.all([navigator.serviceWorker.ready, loaded]).then(([registration]) => {
    registration.active.postMessage({ type: "pronto:revalidate" });
  });
}

export async function purgeEntries() {
  const worker = navigator.serviceWorker?.controller ?? (await navigator.serviceWorker?.getRegistration?.())?.active;
  if (!worker) return;
  const channel = new MessageChannel();
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("entry-cache purge was not acknowledged")), 5000);
      channel.port1.onmessage = ({ data }) => {
        if (data?.type === "pronto:entries-purged") resolve();
        else reject(new Error("invalid entry-cache purge acknowledgement"));
      };
      worker.postMessage({ type: "pronto:purge-entries" }, [channel.port2]);
    });
  } finally {
    clearTimeout(timer);
    channel.port1.close();
    channel.port2.close();
  }
}
