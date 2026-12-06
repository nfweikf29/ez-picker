// Tiny pointer-driven slider. el needs class "ezs" (+ "v" for vertical).
export function createSlider(el, { vertical = false, onInput, onChange } = {}) {
  el.classList.add("ezs");
  if (vertical) el.classList.add("v");
  const track = document.createElement("div");
  track.className = "ezs-track";
  const thumb = document.createElement("div");
  thumb.className = "ezs-thumb";
  el.append(track, thumb);
  let frac = 0, pid = null;

  const place = () => {
    const pct = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    if (vertical) thumb.style.top = `${(1 - Math.max(0, Math.min(1, frac))) * 100}%`;
    else thumb.style.left = pct;
  };
  const fromEvent = (e) => {
    const r = el.getBoundingClientRect();
    const f = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.max(0, Math.min(1, f));
  };
  el.addEventListener("pointerdown", (e) => {
    pid = e.pointerId;
    el.setPointerCapture(pid);
    frac = fromEvent(e);
    place();
    onInput?.(frac);
  });
  el.addEventListener("pointermove", (e) => {
    if (pid !== e.pointerId) return;
    frac = fromEvent(e);
    place();
    onInput?.(frac);
  });
  const end = (e) => {
    if (pid !== e.pointerId) return;
    pid = null;
    onChange?.(frac);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);

  return {
    el,
    get dragging() { return pid !== null; },
    setValue(f) { frac = f; place(); },
    setGradient(css) { track.style.background = css; },
  };
}
