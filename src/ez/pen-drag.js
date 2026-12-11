// Windows pens/touch don't always produce the mouse events Tauri's drag-region script waits for,
// so for non-mouse pointers start the window drag ourselves.
export function enablePenDrag(win) {
  if (!win) return;
  for (const el of document.querySelectorAll("[data-tauri-drag-region]")) {
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" || e.button > 0) return;
      if (e.target.closest("button")) return;
      e.preventDefault();
      win.startDragging().catch(() => {});
    });
  }
}
