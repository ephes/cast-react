// The disc of an episode is its timeline: it turns below a needle at twelve
// o'clock, once for every ring, and the needle moves inwards ring by ring. A
// click on a colour plays its chapter.

import { isPlainClick } from "./navigation";
import { chapterIndexAt } from "./player/chapterIndex";
import { getPlayerState, play, subscribePlayer, viewFor } from "./player/store";
import { readTrack } from "./tracks";
import type { PlayerPayload } from "./types";

const PLATES = ".cr-turn[data-cr-disc]";

// Radii of the rings per audio, from outside to inside, as discs.py wrote them: "200 176 152|146 120".
export function ringEdges(plate: Element): number[][] {
  const data = plate.querySelector<SVGElement>("svg")?.dataset.edges ?? "";
  return data
    .split("|")
    .map((part) => part.split(" ").map(Number))
    .filter((edges) => edges.length > 1);
}

export function needlePosition(edges: number[], ratio: number): { turn: number; needle: number } {
  const rings = edges.length - 1;
  const rounds = Math.min(1, Math.max(0, ratio)) * rings;
  const ring = Math.min(rings - 1, Math.floor(rounds));
  // The drawing is 400 units wide with its centre in the middle.
  return { turn: -rounds, needle: 50 - (edges[ring] + edges[ring + 1]) / 2 / 4 };
}

// What is drawn at a point: the audio and how much of it has passed there. `x` and `y`
// count from the centre in units of the drawing, `turn` is how far the disc has turned.
export function discPosition(
  audios: number[][],
  x: number,
  y: number,
  turn: number,
): { index: number; ratio: number } | null {
  const radius = Math.hypot(x, y);
  const angle = Math.atan2(x, -y) / (2 * Math.PI) - turn;
  for (const [index, edges] of audios.entries()) {
    const ring = edges.findIndex((edge, i) => radius <= edge && radius > (edges[i + 1] ?? Number.POSITIVE_INFINITY));
    if (ring >= 0) {
      return { index, ratio: (ring + angle - Math.floor(angle)) / (edges.length - 1) };
    }
  }
  return null;
}

// The turn as it is on the screen, also while the disc is still on its way.
function turnOf(disc: Element): number {
  const [a, b] = (getComputedStyle(disc).transform.match(/-?[\d.]+(e-?\d+)?/g) ?? ["1", "0"]).map(Number);
  return Math.atan2(b, a) / (2 * Math.PI);
}

function playAt(event: MouseEvent): void {
  const disc = event.target instanceof Element ? event.target.closest(".cr-turn .cr-disc") : null;
  const plate = disc?.closest<HTMLElement>(PLATES);
  if (!disc || !plate || !isPlainClick(event)) {
    return;
  }
  const box = plate.getBoundingClientRect();
  const unit = 400 / box.width;
  const x = (event.clientX - box.left - box.width / 2) * unit;
  const y = (event.clientY - box.top - box.height / 2) * unit;
  const place = discPosition(ringEdges(plate), x, y, turnOf(disc));
  const track = place && readTrack(audioIds(plate)[place.index] ?? "");
  if (place && track) {
    const { duration } = viewFor(getPlayerState(), track);
    const seconds = place.ratio * duration;
    // As in discs.py: a single chapter does not colour the disc, and what comes
    // before the first of several belongs to it.
    const starts = new Set(track.chapters.map((chapter) => chapter.start).filter((start) => start < duration));
    const chapter = track.chapters[Math.max(0, chapterIndexAt(track.chapters, seconds))];
    void play(track, { startAt: starts.size > 1 ? chapter.start : seconds });
  }
}

function audioIds(plate: HTMLElement): string[] {
  return (plate.dataset.crTracks ?? plate.dataset.crDisc ?? "").split(" ").filter(Boolean);
}

function place(plate: HTMLElement): void {
  const ids = audioIds(plate);
  const state = getPlayerState();
  const playing = ids.indexOf(String(state.track?.audioId ?? ""));
  const index = Math.max(0, playing);
  const edges = ringEdges(plate)[index];
  const track: PlayerPayload | null = readTrack(ids[index] ?? "");
  if (!edges || !track) {
    return;
  }
  const { currentTime, duration } = viewFor(state, track);
  const { turn, needle } = needlePosition(edges, duration > 0 ? currentTime / duration : 0);
  plate.style.setProperty("--turn", `${turn.toFixed(4)}turn`);
  plate.style.setProperty("--needle", `${needle.toFixed(2)}%`);
}

export function placeNeedles(): void {
  document.querySelectorAll<HTMLElement>(PLATES).forEach(place);
}

let started = false;

export function startNeedles(): void {
  placeNeedles();
  if (!started) {
    started = true;
    subscribePlayer(placeNeedles);
    document.addEventListener("cr:regions", placeNeedles);
    document.addEventListener("click", playAt);
  }
}
