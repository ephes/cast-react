import type { Chapter } from "../types";

// The chapter that contains a moment, or -1 before the first one.
export function chapterIndexAt(chapters: Chapter[], seconds: number): number {
  let index = -1;
  for (let i = 0; i < chapters.length && chapters[i].start <= seconds; i += 1) {
    index = i;
  }
  return index;
}
