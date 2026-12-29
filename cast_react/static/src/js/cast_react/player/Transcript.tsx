// The transcript of an episode: searchable, follows the audio, plays from any line.

import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { t } from "../texts";
import { formatTime } from "../time";
import type { Cue, PlayerPayload } from "../types";
import { play } from "./store";
import { usePlayerSelector } from "./usePlayer";

const FOLLOW_KEY = "cast-react-transcript-follow";
// Without speaker names a transcript is one long column; start a new block
// after a pause in speech or when a block gets long.
const PAUSE_SECONDS = 2.5;
const MAX_CUES_PER_BLOCK = 8;
// After a jump the browser may report a moment just before the start of the line.
const JUMP_TOLERANCE_SECONDS = 0.1;

export function isCueArray(value: unknown): value is Cue[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => {
      if (!item || typeof item !== "object") {
        return false;
      }
      const cue = item as Partial<Cue>;
      return (
        typeof cue.text === "string" &&
        typeof cue.speaker === "string" &&
        typeof cue.start === "number" &&
        Number.isFinite(cue.start) &&
        typeof cue.end === "number" &&
        Number.isFinite(cue.end)
      );
    })
  );
}

// The browser's HTTP cache is enough here: a transcript is read once per page.
async function fetchCues(url: string, signal: AbortSignal): Promise<Cue[]> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin", signal });
  const data = response.ok ? ((await response.json()) as { cues?: unknown } | null) : null;
  if (!isCueArray(data?.cues)) {
    throw new Error(`cast-react: no transcript at ${url}`);
  }
  return data.cues;
}

export interface CueBlock {
  speaker: string;
  start: number;
  cues: { cue: Cue; index: number }[];
}

export function groupCues(cues: Cue[]): CueBlock[] {
  const blocks: CueBlock[] = [];
  cues.forEach((cue, index) => {
    const last = blocks[blocks.length - 1];
    const previous = last?.cues[last.cues.length - 1]?.cue;
    const sameSpeaker = last !== undefined && last.speaker === cue.speaker;
    const continues =
      sameSpeaker &&
      (cue.speaker !== "" ||
        (last.cues.length < MAX_CUES_PER_BLOCK && previous !== undefined && cue.start - previous.end < PAUSE_SECONDS));
    if (last && continues) {
      last.cues.push({ cue, index });
    } else {
      blocks.push({ speaker: cue.speaker, start: cue.start, cues: [{ cue, index }] });
    }
  });
  return blocks;
}

export function activeCueIndex(cues: Cue[], seconds: number): number {
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (cues[middle].start <= seconds) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

// The line being spoken, or -1. Only a new line renders the transcript again, not every time update.
function useActiveCue(track: PlayerPayload, cues: Cue[] | null): number {
  return usePlayerSelector((state) =>
    cues && state.track?.audioId === track.audioId ? activeCueIndex(cues, state.currentTime + JUMP_TOLERANCE_SECONDS) : -1,
  );
}

function highlight(text: string, query: string): ReactNode {
  if (!query) {
    return text;
  }
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  let position = 0;
  let match = lower.indexOf(query, position);
  while (match !== -1) {
    if (match > position) {
      parts.push(text.slice(position, match));
    }
    parts.push(<mark key={match}>{text.slice(match, match + query.length)}</mark>);
    position = match + query.length;
    match = lower.indexOf(query, position);
  }
  parts.push(text.slice(position));
  return parts;
}

// Django writes the people of an episode into the page; a speaker is one of them
// if the name fits. The transcript often has only first names.
function portraitOf(speaker: string): string {
  const wanted = speaker.trim().toLocaleLowerCase();
  const people = Array.from(document.querySelectorAll<HTMLElement>("[data-cr-person]"));
  const person =
    people.find((element) => element.dataset.crPerson?.toLocaleLowerCase() === wanted) ??
    people.find((element) => element.dataset.crPerson?.toLocaleLowerCase().split(/\s+/)[0] === wanted);
  return person?.querySelector("img")?.src ?? "";
}

function hueOf(name: string): string {
  return "abcdef"[Array.from(name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 6];
}

function Face({ name }: { name: string }) {
  const portrait = useMemo(() => portraitOf(name), [name]);
  return portrait ? (
    <img className="cr-face" src={portrait} alt="" width={80} height={80} loading="lazy" />
  ) : (
    <span className={`cr-face cr-initial ${hueOf(name)}`} aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  );
}

const Block = memo(function Block({
  block,
  activeIndex,
  query,
  onSeek,
}: {
  block: CueBlock;
  // Index of the cue being spoken if it is inside this block, otherwise -1.
  activeIndex: number;
  query: string;
  onSeek: (seconds: number) => void;
}) {
  return (
    <div className={block.speaker ? "cr-turn-of" : "cr-stretch"}>
      {block.speaker && <Face name={block.speaker} />}
      <div>
      <p className="cr-who">
        {block.speaker}{" "}
        <button
          type="button"
          className="cr-textknob"
          onClick={() => onSeek(block.start)}
          aria-label={
            t("Play from %(time)s", { time: formatTime(block.start) }) + (block.speaker ? `, ${block.speaker}` : "")
          }
        >
          {formatTime(block.start)}
        </button>
      </p>
      <p>
        {block.cues.map(({ cue, index }) => (
          // Not a tab stop each (a transcript has hundreds of lines): the arrow
          // keys move through the lines once the transcript text has focus.
          <span
            key={index}
            role="button"
            tabIndex={-1}
            className="cr-cue"
            data-cue={index}
            aria-current={index === activeIndex || undefined}
            onClick={() => onSeek(cue.start)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSeek(cue.start);
              }
            }}
          >
            {highlight(cue.text, query)}{" "}
          </span>
        ))}
      </p>
      </div>
    </div>
  );
});

function readFollow(): boolean {
  try {
    return window.localStorage.getItem(FOLLOW_KEY) !== "off";
  } catch {
    return true;
  }
}

export function Transcript({ track }: { track: PlayerPayload }) {
  const url = track.transcript?.url ?? null;
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(readFollow);
  const scroller = useRef<HTMLDivElement>(null);
  const searchId = useId();
  const active = useActiveCue(track, cues);

  useEffect(() => {
    if (!url) {
      return;
    }
    const request = new AbortController();
    setFailed(false);
    fetchCues(url, request.signal).then(setCues, () => {
      if (!request.signal.aborted) {
        setFailed(true);
      }
    });
    return () => request.abort();
  }, [url, attempt]);

  const needle = query.trim().toLowerCase();
  const blocks = useMemo(() => groupCues(cues ?? []), [cues]);
  const shown = useMemo(() => {
    if (!needle) {
      return blocks;
    }
    return blocks
      .map((block) => ({ ...block, cues: block.cues.filter(({ cue }) => cue.text.toLowerCase().includes(needle)) }))
      .filter((block) => block.cues.length > 0)
      .map((block) => ({ ...block, start: block.cues[0].cue.start }));
  }, [blocks, needle]);
  const matchCount = needle ? shown.reduce((total, block) => total + block.cues.length, 0) : 0;

  // Keep the spoken line in view, inside the panel only: the page itself never scrolls.
  useEffect(() => {
    const box = scroller.current;
    if (!follow || needle || active < 0 || !box) {
      return;
    }
    const line = box.querySelector<HTMLElement>(`[data-cue="${active}"]`);
    if (!line) {
      return;
    }
    const top = line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const comfortable = top >= box.scrollTop + 24 && top + line.offsetHeight <= box.scrollTop + box.clientHeight - 48;
    if (!comfortable) {
      const reducedMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: reducedMotion ? "auto" : "smooth" });
    }
  }, [active, follow, needle]);

  const onSeek = useMemo(() => (seconds: number) => void play(track, { startAt: seconds }), [track]);

  // Arrow keys walk through the lines; Enter or Space on a line plays from there.
  const moveThroughLines = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    const lines = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-cue]"));
    if (lines.length === 0) {
      return;
    }
    const focused = lines.indexOf(document.activeElement as HTMLElement);
    const spoken = lines.findIndex((line) => line.hasAttribute("aria-current"));
    const from = focused >= 0 ? focused : spoken;
    const step = event.key === "ArrowDown" ? 1 : -1;
    const target = from < 0 ? 0 : Math.min(lines.length - 1, Math.max(0, from + step));
    event.preventDefault();
    lines[target].focus();
  };

  const toggleFollow = () => {
    const next = !follow;
    setFollow(next);
    try {
      window.localStorage.setItem(FOLLOW_KEY, next ? "on" : "off");
    } catch {
      // Storage is optional.
    }
  };

  if (failed) {
    return (
      <div className="cr-trouble" role="alert">
        <p>{t("The transcript could not be loaded.")}</p>
        <button type="button" className="cr-textknob" onClick={() => setAttempt((count) => count + 1)}>
          {t("Load transcript again")}
        </button>
      </div>
    );
  }
  if (cues?.length === 0) {
    return <p>{t("This episode has no transcript text yet.")}</p>;
  }

  // The frame is there from the start, so that nothing below moves when the text arrives.
  const loading = cues === null;
  const matches = matchCount === 1 ? t("1 line matches") : t("%(count)s lines match", { count: matchCount });
  return (
    <>
      <p className="cr-find">
        <label htmlFor={searchId}>{t("Search for")}</label>
        <input
          id={searchId}
          type="search"
          autoComplete="off"
          value={query}
          disabled={loading}
          onChange={(event) => setQuery(event.target.value)}
        />
      </p>
      <label className="cr-check">
        <input type="checkbox" checked={follow} onChange={toggleFollow} />
        {t("Follow while listening")}
      </label>
      <p role="status">{loading ? t("Loading transcript…") : needle ? matches : ""}</p>
      <div
        className="cr-lines"
        aria-busy={loading}
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label={t(
          "Transcript text. Use the arrow keys to move through the lines and Enter to play from a line.",
        )}
        onKeyDown={moveThroughLines}
      >
        {!loading && shown.length === 0 && <p>{t("No line contains “%(query)s”.", { query: query.trim() })}</p>}
        {shown.map((block) => {
          const first = block.cues[0].index;
          const last = block.cues[block.cues.length - 1].index;
          return (
            <Block
              key={first}
              block={block}
              activeIndex={active >= first && active <= last ? active : -1}
              query={needle}
              onSeek={onSeek}
            />
          );
        })}
      </div>
    </>
  );
}
