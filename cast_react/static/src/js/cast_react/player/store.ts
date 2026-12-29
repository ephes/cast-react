// One audio element for the whole page. It lives outside the page's content, so an
// episode keeps playing while `navigation.ts` swaps one page for the next. No React
// here: the play buttons of the post list work without it (hooks: usePlayer.ts).

import type { PlayerPayload } from "../types";

export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "error";

export interface PlayerState {
  track: PlayerPayload | null;
  status: PlayerStatus;
  currentTime: number;
  duration: number;
  rate: number;
  muted: boolean;
}

export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const SKIP_BACK_SECONDS = 15;
export const SKIP_FORWARD_SECONDS = 30;

const RATE_KEY = "cast-react-rate";
const POSITION_KEY_PREFIX = "cast-react-position-";
const POSITION_SAVE_INTERVAL_SECONDS = 5;
// Do not resume right before the end: that would look like a broken player.
const RESUME_END_MARGIN_SECONDS = 15;
// MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED: the file is missing, unreachable or unreadable.
const FILE_UNUSABLE = 4;
// Safari reports no error when a file breaks off in the middle. After so long without new data
// the player says so; it takes that back if the sound goes on after all.
const PATIENCE_MILLISECONDS = 20000;

function readNumber(key: string): number | null {
  try {
    const value = Number.parseFloat(window.localStorage.getItem(key) ?? "");
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeNumber(key: string, value: number | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, String(value));
    }
  } catch {
    // Storage is optional.
  }
}

export function savedPosition(audioId: number): number {
  return readNumber(`${POSITION_KEY_PREFIX}${audioId}`) ?? 0;
}

function initialRate(): number {
  const stored = readNumber(RATE_KEY);
  return stored !== null && RATES.includes(stored) ? stored : 1;
}

let state: PlayerState = {
  track: null,
  status: "idle",
  currentTime: 0,
  duration: 0,
  rate: 1,
  muted: false,
};
let rateLoaded = false;
let audio: HTMLAudioElement | null = null;
// The files of the current track that the browser may be able to play, and the one in use.
let files: string[] = [];
let fileIndex = 0;
let pendingStart: number | null = null;
let lastSavedAt = 0;
let patience: number | undefined;
const listeners = new Set<() => void>();

function setState(patch: Partial<PlayerState>): void {
  const before = state.status;
  state = { ...state, ...patch };
  if (state.status !== before) {
    waitForData();
  }
  for (const listener of listeners) {
    listener();
  }
}

function waitForData(): void {
  window.clearTimeout(patience);
  if (state.status === "loading") {
    patience = window.setTimeout(() => setState({ status: "error" }), PATIENCE_MILLISECONDS);
  }
}

export function subscribePlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPlayerState(): PlayerState {
  if (!rateLoaded) {
    rateLoaded = true;
    state = { ...state, rate: initialRate() };
  }
  return state;
}

function knownDuration(): number {
  const expected = state.track?.duration ?? 0;
  const measured = audio && Number.isFinite(audio.duration) ? audio.duration : 0;
  // Safari shortens the duration to what has arrived when the connection is lost.
  return measured > expected - RESUME_END_MARGIN_SECONDS && measured > 0 ? measured : expected;
}

function savePosition(force = false): void {
  // While the start position is still to be applied the element reports 0,
  // which must not replace what was remembered.
  if (!state.track || !audio || pendingStart !== null) {
    return;
  }
  const time = audio.currentTime;
  if (!force && Math.abs(time - lastSavedAt) < POSITION_SAVE_INTERVAL_SECONDS) {
    return;
  }
  lastSavedAt = time;
  const duration = knownDuration();
  const finished = duration > 0 && time > duration - RESUME_END_MARGIN_SECONDS;
  writeNumber(`${POSITION_KEY_PREFIX}${state.track.audioId}`, finished || time < 1 ? null : Math.floor(time));
}

function applyPendingStart(): void {
  if (audio && pendingStart !== null && audio.readyState >= 1) {
    const duration = knownDuration();
    audio.currentTime = duration > 0 ? Math.min(pendingStart, Math.max(0, duration - 1)) : pendingStart;
    pendingStart = null;
  }
}

function updateMediaSession(): void {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") {
    return;
  }
  const track = state.track;
  navigator.mediaSession.metadata = track
    ? new MediaMetadata({
        title: track.title,
        artist: track.subtitle,
        artwork: track.poster ? [{ src: track.poster }] : [],
      })
    : null;
}

function ensureAudio(): HTMLAudioElement {
  if (audio) {
    return audio;
  }
  const element = new Audio();
  element.preload = "metadata";
  audio = element;
  element.addEventListener("loadedmetadata", () => {
    applyPendingStart();
    setState({ duration: knownDuration(), currentTime: element.currentTime });
  });
  element.addEventListener("durationchange", () => setState({ duration: knownDuration() }));
  // Safari reports no new "playing" after a jump in a running audio, so sound that runs ends "loading" too,
  // and the message after a long wait.
  const runs = () => {
    const waits = state.status === "loading" || (state.status === "error" && !element.error);
    if (waits && !element.paused && !element.seeking && element.readyState >= 3) {
      setState({ status: "playing" });
    }
  };
  element.addEventListener("timeupdate", () => {
    if (pendingStart === null) {
      setState({ currentTime: element.currentTime });
      savePosition();
      runs();
    }
  });
  element.addEventListener("seeked", () => {
    setState({ currentTime: element.currentTime });
    runs();
  });
  element.addEventListener("play", () => setState({ status: element.readyState >= 3 ? "playing" : "loading" }));
  element.addEventListener("playing", () => setState({ status: "playing" }));
  element.addEventListener("waiting", () => {
    if (!element.paused) {
      setState({ status: "loading" });
    }
  });
  element.addEventListener("progress", waitForData);
  element.addEventListener("pause", () => {
    // After unloadTrack() the element still reports a last pause; ignore it.
    if (!state.track) {
      return;
    }
    savePosition(true);
    // Chromium reports a pause after an error, too. By then the next file may be starting.
    if (element.paused && state.status !== "error") {
      setState({ status: "paused" });
    }
  });
  element.addEventListener("ended", () => {
    if (!state.track) {
      return;
    }
    savePosition(true);
    // An end long before the end of the episode: Safari has lost the connection.
    const early = element.currentTime < knownDuration() - RESUME_END_MARGIN_SECONDS;
    setState({ status: early ? "error" : "paused" });
  });
  element.addEventListener("error", () => {
    if (!state.track) {
      return;
    }
    if (element.error?.code === FILE_UNUSABLE && fileIndex + 1 < files.length) {
      // Not a failure yet, even if the message after a long wait is there already.
      const wanted = state.status !== "paused";
      useFile(element, fileIndex + 1);
      if (wanted) {
        setState({ status: "loading" });
        waitForData();
        void play();
      }
      return;
    }
    setState({ status: "error" });
  });
  element.addEventListener("ratechange", () => setState({ rate: element.playbackRate }));
  element.addEventListener("volumechange", () => setState({ muted: element.muted }));
  window.addEventListener("pagehide", () => savePosition(true));

  if ("mediaSession" in navigator) {
    const handlers: [MediaSessionAction, () => void][] = [
      ["play", () => void play()],
      ["pause", () => pause()],
      ["seekbackward", () => skip(-SKIP_BACK_SECONDS)],
      ["seekforward", () => skip(SKIP_FORWARD_SECONDS)],
    ];
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // The browser does not know this action.
      }
    }
  }
  return element;
}

function playableFiles(element: HTMLAudioElement, track: PlayerPayload): string[] {
  const playable = track.sources.filter((source) => element.canPlayType(source.type) !== "");
  return (playable.length > 0 ? playable : track.sources).map((source) => source.src);
}

// Load a file of the current track, to go on where the clock stands.
function useFile(element: HTMLAudioElement, index: number): void {
  fileIndex = index;
  pendingStart = state.currentTime > 0 ? state.currentTime : null;
  element.src = files[index] ?? "";
}

// Make `track` the current one. `startAt` wins over the remembered position.
export function loadTrack(track: PlayerPayload, options: { startAt?: number | null } = {}): void {
  const current = getPlayerState();
  if (current.track?.audioId === track.audioId) {
    if (typeof options.startAt === "number") {
      seek(options.startAt);
    }
    return;
  }
  savePosition(true);
  const element = ensureAudio();
  const startAt = typeof options.startAt === "number" ? options.startAt : savedPosition(track.audioId);
  lastSavedAt = startAt;
  files = playableFiles(element, track);
  setState({
    track,
    status: files.length > 0 ? "paused" : "error",
    currentTime: startAt,
    duration: track.duration ?? 0,
  });
  useFile(element, 0);
  element.playbackRate = current.rate;
  // Setting `src` resets the rate to the default one in some browsers.
  element.defaultPlaybackRate = current.rate;
  updateMediaSession();
}

export async function play(track?: PlayerPayload, options: { startAt?: number | null } = {}): Promise<void> {
  if (track) {
    loadTrack(track, options);
  }
  if (!audio || !state.track || !audio.getAttribute("src")) {
    return;
  }
  if (state.status === "error") {
    // Pressing play after a failure tries all files again from where it stopped.
    useFile(audio, 0);
  }
  setState({ status: "loading" });
  try {
    await audio.play();
  } catch (error) {
    // AbortError: a newer play/pause call interrupted this one; the newer call sets the status.
    // NotSupportedError: the "error" event says the same, and its listener knows whether another
    // file is left. Safari rejects before the event.
    if (error instanceof DOMException && ["AbortError", "NotSupportedError"].includes(error.name)) {
      return;
    }
    setState({ status: audio.error ? "error" : "paused" });
  }
}

export function pause(): void {
  audio?.pause();
}

export function toggle(track?: PlayerPayload): void {
  const isCurrent = !track || state.track?.audioId === track.audioId;
  if (isCurrent && (state.status === "playing" || state.status === "loading")) {
    pause();
  } else {
    void play(track);
  }
}

export function seek(seconds: number): void {
  if (!audio || !state.track) {
    return;
  }
  const duration = knownDuration();
  const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
  // After a failure the next file starts there; the element cannot jump any more.
  if (audio.readyState >= 1 && !(state.status === "error" && audio.paused)) {
    pendingStart = null;
    audio.currentTime = target;
  } else {
    pendingStart = target;
  }
  setState({ currentTime: target });
}

export function skip(delta: number): void {
  seek(state.currentTime + delta);
}

export function setRate(rate: number): void {
  writeNumber(RATE_KEY, rate);
  if (audio) {
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  }
  setState({ rate });
}

export function toggleMuted(): void {
  if (audio) {
    audio.muted = !audio.muted;
  }
}

// Stop playback and forget the current track (closes the mini player).
export function unloadTrack(): void {
  if (audio) {
    savePosition(true);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  pendingStart = null;
  setState({ track: null, status: "idle", currentTime: 0, duration: 0 });
  updateMediaSession();
}

// What a player for `track` should show: live values if it is the current
// track, otherwise the remembered position and the duration from the payload.
export function viewFor(current: PlayerState, track: PlayerPayload) {
  if (current.track?.audioId === track.audioId) {
    return {
      isCurrent: true,
      status: current.status,
      currentTime: current.currentTime,
      duration: current.duration || track.duration || 0,
    };
  }
  return {
    isCurrent: false,
    status: "idle" as PlayerStatus,
    currentTime: savedPosition(track.audioId),
    duration: track.duration ?? 0,
  };
}

// Test hook: drop the audio element and all state.
export function resetPlayerForTests(): void {
  audio = null;
  files = [];
  fileIndex = 0;
  pendingStart = null;
  lastSavedAt = 0;
  window.clearTimeout(patience);
  rateLoaded = false;
  state = { track: null, status: "idle", currentTime: 0, duration: 0, rate: 1, muted: false };
  listeners.clear();
}
