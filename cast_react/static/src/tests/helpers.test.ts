import { discPosition, needlePosition } from "@/needle";
import { chapterIndexAt } from "@/player/chapterIndex";
import { activeCueIndex, groupCues, isCueArray } from "@/player/Transcript";

const cue = (start: number, speaker: string, text = "text") => ({ start, end: start + 2, speaker, text });

describe("chapters", () => {
  const chapters = [
    { start: 0, title: "A" },
    { start: 100, title: "B" },
  ];

  it("finds the chapter at a time", () => {
    expect(chapterIndexAt(chapters, 0)).toBe(0);
    expect(chapterIndexAt(chapters, 99.9)).toBe(0);
    expect(chapterIndexAt(chapters, 100)).toBe(1);
    expect(chapterIndexAt([{ start: 10, title: "Late" }], 5)).toBe(-1);
  });
});

describe("needle", () => {
  // Three rings, each a third of the episode, in a drawing with a radius of 200.
  const edges = [200, 160, 120, 60];

  it("finds the moment below a click", () => {
    // Three o'clock in the second ring, and the same place after a quarter turn back.
    const second = (edges[1] + edges[2]) / 2;
    expect(discPosition([edges], second, 0, 0)).toEqual({ index: 0, ratio: (1 + 0.25) / 3 });
    expect(discPosition([edges], 0, -second, -0.25)).toEqual({ index: 0, ratio: (1 + 0.25) / 3 });
    expect(discPosition([edges], 0, 10, 0)).toBeNull();
    expect(discPosition([edges], 190, 190, 0)).toBeNull();
    expect(discPosition([[200, 160], edges.map((edge) => edge / 2)], 0, -90, 0)).toEqual({ index: 1, ratio: 0 });
  });

  it("turns the disc once per ring and moves the needle inwards", () => {
    expect(needlePosition(edges, 0)).toEqual({ turn: -0, needle: 5 });
    expect(needlePosition(edges, 0.5)).toEqual({ turn: -1.5, needle: 15 });
    expect(needlePosition(edges, 1)).toEqual({ turn: -3, needle: 27.5 });
  });
});

describe("transcript helpers", () => {
  it("groups consecutive cues of a speaker", () => {
    const blocks = groupCues([cue(0, "Mara"), cue(3, "Mara"), cue(6, "Tobias"), cue(9, "Mara")]);
    expect(blocks.map((block) => [block.speaker, block.start, block.cues.length])).toEqual([
      ["Mara", 0, 2],
      ["Tobias", 6, 1],
      ["Mara", 9, 1],
    ]);
  });

  it("splits unlabelled cues at pauses", () => {
    const blocks = groupCues([cue(0, ""), cue(2.5, ""), cue(20, "")]);
    expect(blocks.map((block) => block.cues.length)).toEqual([2, 1]);
  });

  it("finds the cue being spoken", () => {
    const cues = [cue(1, ""), cue(5, ""), cue(9, "")];
    expect(activeCueIndex(cues, 0)).toBe(-1);
    expect(activeCueIndex(cues, 5)).toBe(1);
    expect(activeCueIndex(cues, 100)).toBe(2);
  });

  it("validates fetched cues", () => {
    expect(isCueArray([cue(0, "")])).toBe(true);
    expect(isCueArray([{ start: 0, text: "no end" }])).toBe(false);
    expect(isCueArray("cues")).toBe(false);
  });
});
