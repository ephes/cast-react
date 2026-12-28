// The disc of an episode is its timeline: it turns below a needle at twelve
// o'clock, once for every ring, and the needle moves inwards ring by ring.

import { subscribePlayer, getPlayerState, viewFor } from "./player/store";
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
  }
}
