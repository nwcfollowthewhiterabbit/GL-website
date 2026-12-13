// A confirmed quotation can be returned again after a lost response. Keep a
// separate, bounded replay history for each provider, even if storage is denied.
const quoteId = /^GLQ-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const historyLimit = 64;

export function quotationTracker(historyKey) {
  const sessions = new WeakMap();
  return (win, id, send) => {
    if (typeof id !== "string" || !quoteId.test(id)) return;
    const recent = sessions.get(win) || [];
    let stored = [];
    try {
      const raw = win.localStorage.getItem(historyKey);
      if (raw && raw.length <= historyLimit * 50) {
        const ids = JSON.parse(raw);
        if (Array.isArray(ids)) stored = ids.slice(-historyLimit).filter(value => typeof value === "string" && quoteId.test(value));
      }
    } catch { /* Storage is optional. */ }
    if (recent.includes(id) || stored.includes(id)) return;
    try {
      send();
      const ids = [...new Set([...recent, ...stored, id])].slice(-historyLimit);
      sessions.set(win, ids);
      try { win.localStorage.setItem(historyKey, JSON.stringify(ids)); } catch { /* Keep this page's history. */ }
    } catch { /* A blocked tag must not affect a confirmed quotation. */ }
  };
}
