// The controls of an episode next to its disc: clock, seek bar, chapter, speed,
// mute and a link that starts at the current time. The play button and the disc
// belong to Django (playButtons.ts, needle.ts).

import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MutedIcon, VolumeIcon } from "../components/icons";
import { t } from "../texts";
import { formatTime } from "../time";
import type { PlayerPayload } from "../types";
import { chapterIndexAt } from "./chapterIndex";
import {
  RATES,
  SKIP_BACK_SECONDS,
  SKIP_FORWARD_SECONDS,
  getPlayerState,
  loadTrack,
  seek,
  setRate,
  toggle,
  toggleMuted,
  viewFor,
} from "./store";
import { usePlayerState } from "./usePlayer";

// Which episodes have a full player in view. The dock stays out of the way for
// those, and takes over when the reader scrolls on.
const playersInView = new Map<number, number>();
const viewListeners = new Set<() => void>();

function subscribeInView(listener: () => void): () => void {
  viewListeners.add(listener);
  return () => viewListeners.delete(listener);
}

function changeInView(audioId: number, delta: number): void {
  const count = (playersInView.get(audioId) ?? 0) + delta;
  if (count > 0) {
    playersInView.set(audioId, count);
  } else {
    playersInView.delete(audioId);
  }
  for (const listener of viewListeners) {
    listener();
  }
}

export function useHasPlayerInView(audioId: number | null): boolean {
  return useSyncExternalStore(subscribeInView, () => audioId !== null && playersInView.has(audioId));
}

// The play button of the full player of an episode, if the page has one.
export function fullPlayerOf(audioId: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.cr-player [data-cr-play="${audioId}"]`);
}

// The dock is about to make way for the player: a focus in it moves along.
function takeFocusFromDock(audioId: number): void {
  if (getPlayerState().track?.audioId === audioId && document.activeElement?.closest(".cr-dock")) {
    fullPlayerOf(audioId)?.focus({ preventScroll: true });
  }
}

// Seek within `track`, making it the current track first if it is not yet.
export function seekIn(track: PlayerPayload, seconds: number): void {
  loadTrack(track, { startAt: seconds });
}

// The digits of the headline face differ in width; in cells of their own they stand still.
export function Clock({ seconds, duration }: { seconds: number; duration: number }) {
  const text = formatTime(seconds);
  const digits = duration >= 3600 ? 7 : duration >= 600 ? 5 : 4;
  const full = "0:00:00".slice(-digits);
  const padded = full.slice(0, Math.max(0, full.length - text.length)) + text;
  return (
    <span className="cr-time">
      {Array.from(padded, (sign, index) =>
        // The position is the identity: a cell keeps its place while its digit changes.
        /\d/.test(sign) ? <b key={index}>{sign}</b> : <Fragment key={index}>{sign}</Fragment>,
      )}
    </span>
  );
}

export function SeekControl({
  track,
  strip,
  currentTime,
  duration,
  onSeek,
}: {
  track: PlayerPayload;
  // The disc of the episode unrolled, an SVG drawn by discs.py.
  strip: string;
  currentTime: number;
  duration: number;
  onSeek: (seconds: number) => void;
}) {
  const chapter = track.chapters[chapterIndexAt(track.chapters, currentTime)];
  return (
    <div className="cr-seek">
      <span className="cr-seek-track" dangerouslySetInnerHTML={{ __html: strip }} />
      <input
        type="range"
        min={0}
        max={Math.max(1, Math.floor(duration))}
        step={5}
        value={Math.floor(currentTime)}
        disabled={duration <= 0}
        aria-label={t("Position in the episode")}
        aria-valuetext={
          t("%(time)s of %(duration)s", { time: formatTime(currentTime), duration: formatTime(duration) }) +
          (chapter ? `, ${chapter.title}` : "")
        }
        onChange={(event) => onSeek(Number(event.target.value))}
      />
    </div>
  );
}

function shareUrl(track: PlayerPayload, seconds: number, secondary: boolean): string {
  const url = new URL(track.permalink || window.location.href, window.location.origin);
  url.hash = "";
  // A post can hold more than one audio; say which one the time belongs to.
  if (secondary) {
    url.searchParams.set("audio", String(track.audioId));
  } else {
    url.searchParams.delete("audio");
  }
  if (seconds >= 1 || secondary) {
    url.searchParams.set("t", String(Math.floor(seconds)));
  } else {
    url.searchParams.delete("t");
  }
  return url.toString();
}

function CopyLinkButton({
  track,
  currentTime,
  secondary,
}: {
  track: PlayerPayload;
  currentTime: number;
  secondary: boolean;
}) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    let result: "yes" | "failed" = "yes";
    try {
      await navigator.clipboard.writeText(shareUrl(track, currentTime, secondary));
    } catch {
      result = "failed";
    }
    setCopied(result);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("no"), 2500);
  };

  const label =
    copied === "yes"
      ? t("Link copied")
      : copied === "failed"
        ? t("Copying is blocked here")
        : t("Link to this moment");
  return (
    <button type="button" className="cr-textknob" onClick={() => void copy()}>
      <span aria-live="polite">{label}</span>
    </button>
  );
}

// `secondary` marks a further audio inside a post, below the post's main player.
export function Player({
  track,
  strip = "",
  secondary = false,
}: {
  track: PlayerPayload;
  strip?: string;
  secondary?: boolean;
}) {
  const state = usePlayerState();
  const view = viewFor(state, track);
  const index = chapterIndexAt(track.chapters, view.currentTime);
  const muted = state.muted && view.isCurrent;

  const seekTo = (seconds: number) => {
    if (view.isCurrent) {
      seek(seconds);
    } else {
      seekIn(track, seconds);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "k") {
      toggle(track);
    } else if (key === "j") {
      seekTo(view.currentTime - SKIP_BACK_SECONDS);
    } else if (key === "l") {
      seekTo(view.currentTime + SKIP_FORWARD_SECONDS);
    } else if (key === "m" && view.isCurrent) {
      toggleMuted();
    } else {
      return;
    }
    event.preventDefault();
  };
  // The play button sits in the disc, outside of this component: listen on the whole player.
  // Safari does not focus a button that is clicked, and the keys would go past the player.
  const controls = useRef<HTMLDivElement>(null);
  const latestKeyDown = useRef(onKeyDown);
  latestKeyDown.current = onKeyDown;
  useEffect(() => {
    const player = controls.current?.closest<HTMLElement>(".cr-player") ?? controls.current;
    const listen = (event: KeyboardEvent) => latestKeyDown.current(event);
    const takeFocus = (event: MouseEvent) => {
      if (!player?.contains(document.activeElement)) {
        (event.target as Element).closest("button")?.focus({ preventScroll: true });
      }
    };
    player?.addEventListener("keydown", listen);
    player?.addEventListener("click", takeFocus);
    return () => {
      player?.removeEventListener("keydown", listen);
      player?.removeEventListener("click", takeFocus);
    };
  }, []);

  useEffect(() => {
    const player = controls.current?.closest(".cr-player") ?? controls.current;
    let inView = false;
    const change = (next: boolean) => {
      if (next !== inView) {
        inView = next;
        changeInView(track.audioId, next ? 1 : -1);
      }
    };
    change(true); // Until the observer knows better, so that the dock does not flash.
    const observer = new IntersectionObserver((entries) => {
      const next = entries[entries.length - 1].isIntersecting;
      if (next) {
        takeFocusFromDock(track.audioId);
      }
      change(next);
    });
    if (player) {
      observer.observe(player);
    }
    return () => {
      observer.disconnect();
      change(false);
    };
  }, [track.audioId]);

  // The chapter being played, or what the episode is about while there is none.
  const nowText = track.chapters[Math.max(0, index)]?.title ?? track.subtitle;
  const nextRate = RATES[(RATES.indexOf(state.rate) + 1) % RATES.length] ?? 1;

  return (
    <div
      ref={controls}
      className="cr-controls"
      role="group"
      aria-label={t("Audio player: %(title)s", { title: track.title })}
    >
      <p className="cr-clock" aria-hidden="true">
        <Clock seconds={view.currentTime} duration={view.duration} />{" "}
        {view.duration > 0 && <span>{t("of %(duration)s", { duration: formatTime(view.duration) })}</span>}
      </p>
      <SeekControl
        track={track}
        strip={strip}
        currentTime={view.currentTime}
        duration={view.duration}
        onSeek={seekTo}
      />
      {nowText && (
        <p className="cr-now">
          <span>{nowText}</span>
          {track.chapters.length > 0 && (
            <span>
              {t("Chapter %(number)s of %(total)s", { number: Math.max(0, index) + 1, total: track.chapters.length })}
            </span>
          )}
        </p>
      )}
      <div className="cr-knobs">
        <button
          type="button"
          className="cr-knob"
          onClick={() => seekTo(view.currentTime - SKIP_BACK_SECONDS)}
          aria-label={t("Back %(count)s seconds", { count: SKIP_BACK_SECONDS })}
        >
          −{SKIP_BACK_SECONDS}
        </button>
        <button
          type="button"
          className="cr-knob"
          onClick={() => seekTo(view.currentTime + SKIP_FORWARD_SECONDS)}
          aria-label={t("Forward %(count)s seconds", { count: SKIP_FORWARD_SECONDS })}
        >
          +{SKIP_FORWARD_SECONDS}
        </button>
        <button
          type="button"
          className="cr-knob"
          onClick={() => setRate(nextRate)}
          aria-label={t("Playback speed %(rate)s×. Change to %(next)s×", { rate: state.rate, next: nextRate })}
        >
          {state.rate}×
        </button>
        <button
          type="button"
          className="cr-knob"
          onClick={toggleMuted}
          disabled={!view.isCurrent}
          aria-label={muted ? t("Turn sound on") : t("Mute")}
          aria-pressed={muted}
        >
          {muted ? <MutedIcon /> : <VolumeIcon />}
        </button>
        <CopyLinkButton track={track} currentTime={view.currentTime} secondary={secondary} />
      </div>
      {view.status === "error" && (
        <p className="cr-trouble" role="alert">
          {t("This audio file could not be loaded. Check your connection and press play again.")}
        </p>
      )}
    </div>
  );
}
