// The audio of a page, as Django wrote it: one JSON script per audio
// (`cast-player-data-<id>`, django-cast's player payload).

import type { PlayerPayload } from "./types";

const known = new Map<string, PlayerPayload>();

function isPlayerPayload(value: unknown): value is PlayerPayload {
  if (!value || typeof value !== "object") {
    return false;
  }
  const payload = value as Partial<PlayerPayload>;
  return (
    typeof payload.audioId === "number" &&
    Array.isArray(payload.sources) &&
    payload.sources.every((source) => source && typeof source.src === "string" && typeof source.type === "string")
  );
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function normalizePayload(payload: PlayerPayload): PlayerPayload {
  const chapters = Array.isArray(payload.chapters)
    ? payload.chapters
        .filter(
          (chapter) =>
            chapter &&
            typeof chapter.title === "string" &&
            typeof chapter.start === "number" &&
            Number.isFinite(chapter.start),
        )
        .sort((a, b) => a.start - b.start)
    : [];
  return {
    audioId: payload.audioId,
    title: text(payload.title),
    subtitle: text(payload.subtitle),
    duration: typeof payload.duration === "number" && payload.duration > 0 ? payload.duration : null,
    permalink: text(payload.permalink) || undefined,
    poster: text(payload.poster),
    sources: payload.sources,
    chapters,
    transcript: payload.transcript && typeof payload.transcript.url === "string" ? { url: payload.transcript.url } : null,
  };
}

// Forget the audio of a page that is no longer shown.
export function forgetTracks(): void {
  known.clear();
}

export function readTrack(audioId: string): PlayerPayload | null {
  const cached = known.get(audioId);
  if (cached) {
    return cached;
  }
  const script = document.getElementById(`cast-player-data-${audioId}`);
  try {
    const value: unknown = JSON.parse(script?.textContent ?? "null");
    if (isPlayerPayload(value)) {
      const track = normalizePayload(value);
      known.set(audioId, track);
      return track;
    }
  } catch {
    // Unreadable data: the page stays as Django rendered it.
  }
  return null;
}
