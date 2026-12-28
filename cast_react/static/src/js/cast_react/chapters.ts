// The chapter list Django renders: links to `?t=…` that play from there at once,
// with a mark on the chapter being played.

import { isPlainClick } from "./navigation";
import { chapterIndexAt } from "./player/chapterIndex";
import { getPlayerState, play, subscribePlayer } from "./player/store";
import { readTrack } from "./tracks";

const LIST = "[data-cr-chapters]";

function markCurrent(): void {
  const { track, currentTime } = getPlayerState();
  for (const list of document.querySelectorAll<HTMLElement>(LIST)) {
    const active =
      track && String(track.audioId) === list.dataset.crChapters ? chapterIndexAt(track.chapters, currentTime) : -1;
    list.querySelectorAll("[data-cr-seek]").forEach((link, index) => {
      if (index === active) {
        link.setAttribute("aria-current", "true");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }
}

let started = false;

export function startChapters(): void {
  markCurrent();
  if (started) {
    return;
  }
  started = true;
  subscribePlayer(markCurrent);
  // Before navigation.ts sees the click: this link stays on its page.
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-cr-seek]") : null;
      const track = readTrack(link?.closest<HTMLElement>(LIST)?.dataset.crChapters ?? "");
      if (link && track && isPlainClick(event)) {
        event.preventDefault();
        void play(track, { startAt: Number(link.dataset.crSeek) });
      }
    },
    { capture: true },
  );
}
