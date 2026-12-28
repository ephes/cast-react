// Entry of every page. Django has rendered the content; this adds behaviour.
// React itself (islands.tsx) is only loaded where a page has something for it.

import "vite/modulepreload-polyfill";
import "../../css/cast_react/styles.css";

import { initAppearance } from "./appearance";
import { initFeedCopy } from "./feedCopy";
import { startChapters } from "./chapters";
import { startFilterForm } from "./filterForm";
import { isPlainClick, startNavigation } from "./navigation";
import { startNeedles } from "./needle";
import { startPlayButtons } from "./playButtons";
import { getPlayerState, subscribePlayer } from "./player/store";
import { startPopups } from "./popups";
import { openSharedMoment } from "./sharedMoment";
import { loadTexts } from "./texts";
import { forgetTracks } from "./tracks";

type Islands = typeof import("./islands");

let islands: Islands | null = null;
let loading: Promise<Islands> | null = null;
let cleanUp: (() => void)[] = [];

function loadIslands(): Promise<Islands> {
  loading ??= import("./islands").then(
    (module) => {
      islands = module;
      return module;
    },
    (error: unknown) => {
      loading = null; // Offline for a moment: the next click tries again.
      throw error;
    },
  );
  return loading;
}

// django-cast owns the forms of the full theme chooser; mark the current theme there.
function markCurrentTheme(): void {
  const chooser = document.querySelector<HTMLElement>("[data-current-theme]");
  for (const form of chooser?.querySelectorAll<HTMLFormElement>(".cast-select-theme form") ?? []) {
    const field = form.querySelector<HTMLInputElement>('input[name="template_base_dir"]');
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (field?.value === chooser?.dataset.currentTheme && button && !button.hasAttribute("aria-current")) {
      button.setAttribute("aria-current", "true");
      const label = document.createElement("span");
      label.className = "cr-current-theme";
      label.textContent = chooser?.dataset.currentLabel ?? "";
      button.append(label);
    }
  }
}

// Code wider than its box scrolls. Not every browser lets the keyboard into such a box by itself.
function openCodeToKeyboard(): void {
  for (const code of document.querySelectorAll<HTMLElement>("main pre")) {
    if (code.scrollWidth > code.clientWidth) {
      code.tabIndex = 0;
    }
  }
}

function enter(restored = false): void {
  loadTexts();
  cleanUp.push(initAppearance());
  const themeForm = document.querySelector<HTMLFormElement>("form.cr-theme-select");
  themeForm?.querySelector("select")?.addEventListener("change", () => themeForm.requestSubmit());
  markCurrentTheme();
  initFeedCopy();
  startPopups();
  startPlayButtons();
  startNeedles();
  startChapters();
  startFilterForm();
  if (!restored) {
    openSharedMoment();
  }
  requestAnimationFrame(openCodeToKeyboard);
  if (islands) {
    islands.mountIslands();
  } else if (document.querySelector("[data-cr-island]")) {
    void loadIslands().then((module) => module.mountIslands());
  }
}

function leave(): void {
  islands?.unmountIslands();
  for (const step of cleanUp) {
    step();
  }
  cleanUp = [];
  forgetTracks();
}

enter();
startNavigation({ enter, leave });

// The dock at the bottom of the window appears with the first episode played.
const stopWaiting = subscribePlayer(() => {
  if (getPlayerState().track) {
    stopWaiting();
    void loadIslands().then((module) => module.mountDock());
  }
});

// A gallery picture opens in the lightbox; without it the link leads to the picture.
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a.cast-gallery-link") : null;
  if (link && isPlainClick(event)) {
    event.preventDefault();
    loadIslands().then(
      (module) => module.openLightbox(link),
      () => window.location.assign(link.href),
    );
  }
});
