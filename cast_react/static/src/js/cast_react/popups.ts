// `<details data-cr-popup>` opens and closes without script. This adds what
// readers expect of a menu: one at a time, closed by Escape or a click elsewhere.

const OPEN = "details[data-cr-popup][open]";

function closeAll(except: Element | null = null): void {
  for (const popup of document.querySelectorAll<HTMLDetailsElement>(OPEN)) {
    if (popup !== except) {
      popup.open = false;
    }
  }
}

function popupOf(target: EventTarget | null): HTMLDetailsElement | null {
  return target instanceof Element ? target.closest<HTMLDetailsElement>("details[data-cr-popup]") : null;
}

let started = false;

export function startPopups(): void {
  if (started) {
    return;
  }
  started = true;
  document.addEventListener("click", (event) => closeAll(popupOf(event.target)));
  document.addEventListener("focusin", (event) => {
    // Safari does not focus a link or button that is pressed. The focus goes to `<main>` around the
    // menu instead, and closing now would take the choice away before its click arrives.
    const { target } = event;
    if (!(target instanceof Element && target.querySelector(OPEN))) {
      closeAll(popupOf(target));
    }
  });
  document.addEventListener("keydown", (event) => {
    const popup = document.querySelector<HTMLDetailsElement>(OPEN);
    if (event.key === "Escape" && popup) {
      const inside = popup.contains(document.activeElement);
      popup.open = false;
      if (inside) {
        popup.querySelector("summary")?.focus();
      }
    }
  });
}
