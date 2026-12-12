// A cached image may already be complete when the next picture mounts.
export function whenBannerDecoded(image, show) {
  let active = true;
  async function loaded() {
    if (!image.complete || !image.naturalWidth) return;
    const source = image.currentSrc;
    try { await image.decode(); } catch { return; }
    if (active && image.currentSrc === source && image.complete && image.naturalWidth) {
      active = false;
      show();
    }
  }
  image.addEventListener("load", loaded);
  void loaded();
  return () => { active = false; image.removeEventListener("load", loaded); };
}
