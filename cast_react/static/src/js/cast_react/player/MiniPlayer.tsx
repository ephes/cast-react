// The dock at the bottom of the window. It appears while an episode is loaded
// whose full player is out of view, so playback can be controlled further down
// the page, from the list or from another post. The disc of the episode turns in it.

import { useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon, PlayPauseIcon } from "../components/icons";
import { isPlainClick } from "../navigation";
import { t } from "../texts";
import { formatTime } from "../time";
import type { PlayerPayload } from "../types";
import { chapterIndexAt } from "./chapterIndex";
import { SeekControl, fullPlayerOf, useHasPlayerInView } from "./Player";
import { SKIP_BACK_SECONDS, SKIP_FORWARD_SECONDS, seek, skip, toggle, unloadTrack } from "./store";
import { usePlayerState } from "./usePlayer";

// The strip of a track, for pages without one: the same drawing as `strip` in discs.py.
function drawStrip(track: PlayerPayload): string {
  const parts = track.chapters.map((chapter) => {
    const x = Math.max(0, Math.round((chapter.start / (track.duration || 1)) * 10000) / 10);
    return `<path class="${/^[a-gA-G]$/.test(chapter.hue ?? "") ? chapter.hue : "g"}" d="M${x} 0H1000V1H${x}"/>`;
  });
  return `<svg class="cr-strip" viewBox="0 0 1000 1" preserveAspectRatio="none" aria-hidden="true"><path class="c" d="M0 0H1000V1H0"/>${parts.join("")}</svg>`;
}

// The page an episode was started from has its disc. The dock keeps a copy,
// because that page is gone when the dock shows it.
function useDisc(audioId: number | null): string {
  const [kept, keep] = useState({ audioId, disc: "" });
  if (audioId === null || (kept.audioId === audioId && kept.disc)) {
    return kept.disc;
  }
  const disc = document.querySelector(`main [data-cr-tracks~="${audioId}"] svg`)?.outerHTML ?? "";
  if (disc || kept.audioId !== audioId) {
    keep({ audioId, disc });
  }
  return disc;
}

// On the page of the episode the title leads back up to the player. Opening
// the page again would lose a comment that is being written.
function backToPlayer(event: MouseEvent, track: PlayerPayload): void {
  const samePage = new URL(track.permalink ?? "", window.location.href).pathname === window.location.pathname;
  const player = samePage ? fullPlayerOf(track.audioId) : null;
  if (player && isPlainClick(event)) {
    event.preventDefault();
    player.closest(".cr-player")?.scrollIntoView();
    player.focus({ preventScroll: true });
  }
}

export function MiniPlayer() {
  const state = usePlayerState();
  const track = state.track;
  const playerInView = useHasPlayerInView(track?.audioId ?? null);
  const disc = useDisc(track?.audioId ?? null);
  const strip = useMemo(() => (track ? drawStrip(track) : ""), [track]);
  const visible = track !== null && !playerInView;
  const dock = useRef<HTMLElement>(null);

  // The disc in a list turns with its own button; the dock is outside of the page's content.
  useEffect(() => {
    dock.current?.querySelector(".cr-plate")?.toggleAttribute("data-playing", state.status === "playing");
  }, [state.status, visible]);

  if (!track || !visible) {
    return null;
  }
  const running = state.status === "playing" || state.status === "loading";
  const duration = state.duration || track.duration || 0;
  const chapter = track.chapters[Math.max(0, chapterIndexAt(track.chapters, state.currentTime))];

  return (
    <aside className="cr-dock" aria-label={t("Now playing")} ref={dock}>
      <div className="cr-plate">
        <span className="cr-plate-disc" dangerouslySetInnerHTML={{ __html: disc }} />
        <button
          type="button"
          className="cr-hub cr-play"
          data-state={state.status}
          onClick={() => toggle()}
          aria-label={running ? t("Pause") : t("Play")}
        >
          <PlayPauseIcon />
        </button>
      </div>
      <div className="cr-dock-text">
        {track.permalink ? (
          <a href={track.permalink} data-cr-nav="" onClick={(event) => backToPlayer(event.nativeEvent, track)}>
            {track.title}
          </a>
        ) : (
          <b>{track.title}</b>
        )}
        <span>
          {state.status === "error"
            ? t("The audio could not be loaded")
            : `${formatTime(state.currentTime)} ${chapter ? `· ${chapter.title}` : `/ ${formatTime(duration)}`}`}
        </span>
      </div>
      <div className="cr-dock-knobs">
        <button
          type="button"
          className="cr-knob"
          onClick={() => skip(-SKIP_BACK_SECONDS)}
          aria-label={t("Back %(count)s seconds", { count: SKIP_BACK_SECONDS })}
        >
          −{SKIP_BACK_SECONDS}
        </button>
        <button
          type="button"
          className="cr-knob"
          onClick={() => skip(SKIP_FORWARD_SECONDS)}
          aria-label={t("Forward %(count)s seconds", { count: SKIP_FORWARD_SECONDS })}
        >
          +{SKIP_FORWARD_SECONDS}
        </button>
      </div>
      <button type="button" className="cr-knob" onClick={unloadTrack} aria-label={t("Stop and close the player")}>
        <CloseIcon />
      </button>
      <SeekControl
        track={track}
        strip={strip}
        currentTime={state.currentTime}
        duration={duration}
        onSeek={seek}
      />
    </aside>
  );
}
