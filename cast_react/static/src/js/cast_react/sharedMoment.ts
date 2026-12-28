// A shared link like `?t=754` opens the episode at that moment. Links copied
// from a further audio of the same post name it with `audio`.

import { getPlayerState, loadTrack } from "./player/store";
import { parseStartTime } from "./time";
import { readTrack } from "./tracks";

const ID_PREFIX = "cast-player-data-";

export function openSharedMoment(): void {
  if (document.body.dataset.crPage !== "post") {
    return;
  }
  const params = new URLSearchParams(window.location.search);
  const startAt = parseStartTime(params.get("t"));
  if (startAt === null) {
    return;
  }
  const audios = Array.from(document.querySelectorAll(`script[id^="${ID_PREFIX}"]`), (element) =>
    element.id.slice(ID_PREFIX.length),
  );
  const wanted = params.get("audio");
  const track = readTrack(wanted && audios.includes(wanted) ? wanted : (audios[0] ?? ""));
  const { track: current, status } = getPlayerState();
  const interrupts = current?.audioId !== track?.audioId && (status === "playing" || status === "loading");
  // Another episode that is playing goes on. The one the link names moves to the moment.
  if (track && !interrupts) {
    loadTrack(track, { startAt });
  }
}
