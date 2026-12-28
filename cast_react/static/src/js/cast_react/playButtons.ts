// The play buttons Django writes into the post list. They need no React: a
// click anywhere below `document` is enough, also for rows that arrive later.

import { getPlayerState, subscribePlayer, toggle } from "./player/store";
import { t } from "./texts";
import { readTrack } from "./tracks";

type ButtonState = "idle" | "loading" | "playing" | "paused" | "error";

function stateOf(audioId: string): ButtonState {
  const { track, status } = getPlayerState();
  return track && String(track.audioId) === audioId ? status : "idle";
}

const stateTexts: Record<ButtonState, () => string> = {
  idle: () => "",
  loading: () => t("Loading"),
  playing: () => t("Playing"),
  paused: () => t("Paused"),
  error: () => t("Could not be loaded"),
};

function label(state: ButtonState, title: string): string {
  if (state === "playing" || state === "loading") {
    return t("Pause %(title)s", { title });
  }
  return state === "paused" ? t("Continue %(title)s", { title }) : t("Play %(title)s", { title });
}

export function updatePlayButtons(): void {
  for (const button of document.querySelectorAll<HTMLElement>("[data-cr-play]")) {
    const state = stateOf(button.dataset.crPlay ?? "");
    if (button.dataset.state !== state) {
      button.dataset.state = state;
      button.setAttribute("aria-label", label(state, button.dataset.title ?? ""));
      // The disc around the button turns while its audio runs.
      button.closest(".cr-plate")?.toggleAttribute("data-playing", state === "playing");
    }
  }
  // Says in words which row belongs to the episode in the player.
  for (const element of document.querySelectorAll<HTMLElement>("[data-cr-play-state]")) {
    const text = stateTexts[stateOf(element.dataset.crPlayState ?? "")]();
    if (element.textContent !== text) {
      element.textContent = text;
    }
  }
}

let started = false;

export function startPlayButtons(): void {
  updatePlayButtons();
  if (started) {
    return;
  }
  started = true;
  document.addEventListener("cr:regions", updatePlayButtons);
  let shown = "";
  subscribePlayer(() => {
    // The store reports every tick of the clock; the buttons only care about track and status.
    const { track, status } = getPlayerState();
    const now = `${track?.audioId ?? ""}:${status}`;
    if (now !== shown) {
      shown = now;
      updatePlayButtons();
    }
  });
  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-cr-play]") : null;
    const track = button ? readTrack(button.dataset.crPlay ?? "") : null;
    if (track) {
      toggle(track);
    }
  });
}
