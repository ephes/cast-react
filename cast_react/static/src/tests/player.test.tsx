import { act } from "react";
import { createRoot } from "react-dom/client";
import { startChapters } from "@/chapters";
import { startNeedles } from "@/needle";
import { MiniPlayer } from "@/player/MiniPlayer";
import { Player } from "@/player/Player";
import { Transcript } from "@/player/Transcript";
import { getPlayerState, pause, play, resetPlayerForTests, seek, toggle, unloadTrack } from "@/player/store";
import { forgetTracks } from "@/tracks";
import { FakeAudio, FakeIntersectionObserver, TRACK, cleanup, click, jsonResponse, render, settle } from "./helpers";
import { pageHtml, showPage } from "./page";

const CUES = [
  { start: 1, end: 4, speaker: "Mara", text: "Welcome back to the show." },
  { start: 5, end: 9, speaker: "Mara", text: "Today we talk about chapter marks." },
  { start: 10, end: 14, speaker: "Tobias", text: "And about cables, briefly." },
];

beforeEach(() => {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ cues: CUES })),
  );
  window.localStorage.clear();
  resetPlayerForTests();
});

afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
});

describe("Player", () => {
  const clock = (view: HTMLElement) => view.querySelector(".cr-time")?.textContent;
  const button = (view: HTMLElement, name: string) => view.querySelector(`[aria-label^="${name}"]`);

  it("shows the length and the first chapter before anything is loaded", async () => {
    const view = await render(<Player track={TRACK} strip={'<svg class="cr-strip"></svg>'} />);
    expect(clock(view)).toBe("00:00");
    expect(view.querySelector(".cr-clock")?.textContent).toBe("00:00 of 10:00");
    expect(view.querySelector(".cr-now")?.textContent).toBe(`${TRACK.chapters[0].title}Chapter 1 of 3`);
    expect(view.querySelector(".cr-seek .cr-strip")).not.toBeNull();
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it("says what an episode without chapters is about, if anything", async () => {
    const about = await render(<Player track={{ ...TRACK, chapters: [], subtitle: "Cables" }} />);
    expect(about.querySelector(".cr-now")?.textContent).toBe("Cables");
    await cleanup();
    const bare = await render(<Player track={{ ...TRACK, chapters: [], subtitle: "" }} />);
    expect(bare.querySelector(".cr-now")).toBeNull();
  });

  it("listens to the keys of the whole player, also on the play button in the disc", async () => {
    showPage(pageHtml({ kind: "post", main: '<section class="cr-player"><button id="play"></button><div id="island"></div></section>' }), "/show/one/");
    const island = document.getElementById("island")!;
    const root = createRoot(island);
    await act(async () => root.render(<Player track={TRACK} />));
    await play(TRACK);
    FakeAudio.instances[0].ready(600);
    await act(async () => {
      document.getElementById("play")!.dispatchEvent(new KeyboardEvent("keydown", { key: "l", bubbles: true }));
    });
    expect(getPlayerState().currentTime).toBe(30);
    await act(async () => root.unmount());
  });

  it("takes the focus at a click where the browser does not, so that its keys work", async () => {
    const view = await render(<Player track={TRACK} />);
    const button = view.querySelector<HTMLButtonElement>('[aria-label^="Forward"]');
    await click(button);
    expect(document.activeElement).toBe(button);
  });

  it("chooses a source the browser can play", async () => {
    await play(TRACK);
    expect(FakeAudio.instances[0].src).toBe("/media/episode.mp3");
  });

  it("skips and shows the current chapter", async () => {
    const view = await render(<Player track={TRACK} />);
    await act(async () => {
      await play(TRACK);
      FakeAudio.instances[0].ready(600);
    });
    await click(button(view, "Forward 30 seconds"));
    expect(FakeAudio.instances[0].currentTime).toBe(30);
    await act(async () => seek(130));
    expect(view.querySelector(".cr-now")?.textContent).toBe("The main storyChapter 2 of 3");
    expect(view.querySelector(".cr-seek input")?.getAttribute("aria-valuetext")).toBe("2:10 of 10:00, The main story");
  });

  it("plays and seeks with the keyboard", async () => {
    const view = await render(<Player track={TRACK} />);
    const press = (key: string) =>
      act(async () => {
        button(view, "Back")?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
    await press("k");
    await act(async () => FakeAudio.instances[0].ready(600));
    expect(getPlayerState().status).toBe("playing");
    await press("l");
    expect(FakeAudio.instances[0].currentTime).toBe(30);
    await press("j");
    expect(FakeAudio.instances[0].currentTime).toBe(15);
  });

  // Safari reports only "seeking", "timeupdate" and "seeked" after a jump in a running audio.
  it.each(["seeked", "timeupdate"])("plays on after a jump that ends with %s", async (event) => {
    await play(TRACK);
    const audio = FakeAudio.instances[0];
    audio.ready(600);
    Object.assign(audio, { seeking: true });
    await play(TRACK, { startAt: 130 });
    audio.dispatchEvent(new Event("timeupdate"));
    expect(getPlayerState().status).toBe("loading");
    Object.assign(audio, { seeking: false });
    audio.dispatchEvent(new Event(event));
    expect(getPlayerState()).toMatchObject({ status: "playing", currentTime: 130 });
  });

  it("stays paused after a jump in a paused audio", async () => {
    await play(TRACK);
    FakeAudio.instances[0].ready(600);
    pause();
    seek(130);
    FakeAudio.instances[0].dispatchEvent(new Event("seeked"));
    expect(getPlayerState().status).toBe("paused");
  });

  it("changes the speed and remembers it", async () => {
    const view = await render(<Player track={TRACK} />);
    await click(button(view, "Playback speed"));
    expect(button(view, "Playback speed")?.textContent).toBe("1.25×");
    expect(window.localStorage.getItem("cast-react-rate")).toBe("1.25");
  });

  it("keeps the remembered position when the episode is closed before it loaded", async () => {
    window.localStorage.setItem("cast-react-position-7", "200");
    await act(async () => {
      await play(TRACK);
      unloadTrack();
    });
    expect(window.localStorage.getItem("cast-react-position-7")).toBe("200");
  });

  it("resumes where the listener stopped", async () => {
    window.localStorage.setItem("cast-react-position-7", "200");
    const view = await render(<Player track={TRACK} />);
    expect(clock(view)).toBe("03:20");
    await act(async () => {
      await play(TRACK);
      FakeAudio.instances[0].ready(600);
    });
    expect(FakeAudio.instances[0].currentTime).toBe(200);
  });
});

describe("files that do not load", () => {
  const BOTH = {
    ...TRACK,
    sources: [
      { type: "audio/ogg", src: "/media/episode.oga" },
      { type: "audio/mpeg", src: "/media/episode.mp3" },
      { type: "audio/mpeg", src: "/media/episode-2.mp3" },
    ],
  };
  const FIRST = "/media/episode.mp3";
  const SECOND = "/media/episode-2.mp3";

  // Like a browser: a new file clears the error, the position and the play() that waits for sound.
  class LoadingAudio extends FakeAudio {
    loaded: string[] = [];
    private refuse?: (reason: DOMException) => void;
    override get src(): string {
      return this.file;
    }
    override set src(value: string) {
      this.file = value;
      if (value) {
        this.loaded.push(value);
      }
      this.error = null;
      this.currentTime = 0;
      this.readyState = 0;
      this.paused = true;
    }
    override play(): Promise<void> {
      this.paused = false;
      this.dispatchEvent(new Event("play"));
      return new Promise((_, reject) => {
        this.refuse = reject;
      });
    }
    async fail(code = 4): Promise<void> {
      await act(async () => {
        this.error = { code };
        this.paused = true; // Chromium does so without a "pause" event.
        this.refuse?.(new DOMException("", "NotSupportedError"));
        await Promise.resolve(); // Safari rejects before the event.
        await Promise.resolve();
        this.dispatchEvent(new Event("error"));
      });
    }
    start(): void {
      this.ready(600);
      this.dispatchEvent(new Event("playing"));
    }
  }

  beforeEach(() => vi.stubGlobal("Audio", LoadingAudio));

  async function start(options: { startAt?: number } = {}) {
    const view = await render(<Player track={BOTH} />);
    await act(async () => void play(BOTH, options));
    return { view, audio: FakeAudio.instances[0] as LoadingAudio };
  }

  it("goes on with the next one at the same moment", async () => {
    const { view, audio } = await start({ startAt: 90 });
    await audio.fail();
    expect(audio.loaded).toEqual([FIRST, SECOND]);
    expect(audio.paused).toBe(false);
    expect(getPlayerState().status).toBe("loading");
    expect(view.querySelector('[role="alert"]')).toBeNull();
    await act(async () => audio.start());
    expect(audio.currentTime).toBe(90);
    expect(getPlayerState()).toMatchObject({ status: "playing", currentTime: 90 });
  });

  it("does not start the next one when the listener has paused", async () => {
    const { audio } = await start();
    await act(async () => pause());
    await audio.fail();
    expect(audio.loaded).toEqual([FIRST, SECOND]);
    expect(audio.paused).toBe(true);
    expect(getPlayerState().status).toBe("paused");
  });

  it("says so when none is left, and the next press tries all of them again", async () => {
    const { view, audio } = await start({ startAt: 90 });
    await audio.fail();
    await audio.fail();
    expect(getPlayerState().status).toBe("error");
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("press play again");
    await act(async () => toggle(BOTH));
    expect(audio.loaded).toEqual([FIRST, SECOND, FIRST]);
    expect(view.querySelector('[role="alert"]')).toBeNull();
    await act(async () => audio.start());
    expect(audio.currentTime).toBe(90);
  });

  it("says so when one breaks off in the middle, and the next press goes on from there", async () => {
    const { view, audio } = await start();
    await act(async () => audio.start());
    audio.currentTime = 42;
    await act(async () => audio.dispatchEvent(new Event("timeupdate")));
    await audio.fail(2);
    await act(async () => audio.dispatchEvent(new Event("pause"))); // Chromium, after the error.
    expect(audio.loaded).toEqual([FIRST]);
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => toggle(BOTH));
    await act(async () => audio.start());
    expect(audio.loaded).toEqual([FIRST, FIRST]);
    expect(audio.currentTime).toBe(42);
    expect(getPlayerState().status).toBe("playing");
  });

  it("is not stopped by the late pause of the one before", async () => {
    const { audio } = await start();
    await audio.fail();
    await act(async () => audio.dispatchEvent(new Event("pause")));
    expect(getPlayerState().status).toBe("loading");
  });

  // Safari takes a lost connection for the end and shortens the duration to what has arrived.
  it("takes an end long before the end of the episode for a failure", async () => {
    const { view, audio } = await start();
    await act(async () => audio.start());
    audio.currentTime = audio.duration = 42;
    await act(async () => {
      audio.dispatchEvent(new Event("timeupdate"));
      audio.pause();
      audio.dispatchEvent(new Event("ended"));
    });
    expect(view.querySelector('[role="alert"]')).not.toBeNull();
    expect(window.localStorage.getItem("cast-react-position-7")).toBe("42");
    // A jump goes beyond what had arrived.
    await act(async () => {
      seek(130);
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(getPlayerState()).toMatchObject({ currentTime: 130, duration: 600 });
    await act(async () => toggle(BOTH));
    await act(async () => audio.start());
    expect(audio.currentTime).toBe(130);
  });

  it("ends without a message at the end", async () => {
    const { audio } = await start();
    await act(async () => audio.start());
    audio.currentTime = 599;
    await act(async () => {
      audio.pause();
      audio.dispatchEvent(new Event("ended"));
    });
    expect(getPlayerState().status).toBe("paused");
  });

  describe("after a long wait", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("says so when no data comes any more, until the sound goes on", () => {
      void play(BOTH);
      const audio = FakeAudio.instances[0];
      vi.advanceTimersByTime(15000);
      audio.dispatchEvent(new Event("progress"));
      vi.advanceTimersByTime(15000);
      expect(getPlayerState().status).toBe("loading");
      vi.advanceTimersByTime(5000);
      expect(getPlayerState().status).toBe("error");
      audio.dispatchEvent(new Event("playing"));
      expect(getPlayerState().status).toBe("playing");
    });

    it("takes the message back after a jump in Safari, which reports no new playing", () => {
      void play(BOTH);
      const audio = FakeAudio.instances[0];
      vi.advanceTimersByTime(20000);
      Object.assign(audio, { readyState: 4 });
      audio.dispatchEvent(new Event("timeupdate"));
      expect(getPlayerState().status).toBe("playing");
    });

    it("goes on with the next file, which gets its own time", async () => {
      void play(BOTH);
      const audio = FakeAudio.instances[0] as LoadingAudio;
      vi.advanceTimersByTime(25000);
      expect(getPlayerState().status).toBe("error");
      await audio.fail();
      expect(audio.loaded).toEqual([FIRST, SECOND]);
      expect(audio.paused).toBe(false);
      vi.advanceTimersByTime(15000);
      expect(getPlayerState().status).toBe("loading");
    });

    it("gives the next file its full time when the first one fails late", async () => {
      void play(BOTH);
      const audio = FakeAudio.instances[0] as LoadingAudio;
      vi.advanceTimersByTime(15000);
      await audio.fail();
      vi.advanceTimersByTime(15000);
      expect(getPlayerState().status).toBe("loading");
    });
  });
});

describe("disc and chapters", () => {
  beforeEach(() => {
    showPage(
      pageHtml({
        kind: "post",
        main: `<script type="application/json" id="cast-player-data-7">${JSON.stringify(TRACK)}</script>
          <div class="cr-plate cr-turn" data-cr-disc="7"><svg data-edges="200 160 120 60"></svg></div>
          <ol data-cr-chapters="7">${TRACK.chapters
            .map((chapter) => `<li><a href="?t=${chapter.start}" data-cr-seek="${chapter.start}">${chapter.title}</a></li>`)
            .join("")}</ol>`,
      }),
      "/show/one/",
    );
    forgetTracks();
    startNeedles();
    startChapters();
  });

  it("turn and mark with the playing episode", async () => {
    const plate = document.querySelector<HTMLElement>(".cr-turn")!;
    const links = document.querySelectorAll<HTMLElement>("[data-cr-seek]");
    expect(plate.style.getPropertyValue("--needle")).toBe("5.00%");
    await click(links[1]);
    FakeAudio.instances[0].ready(600);
    expect(FakeAudio.instances[0].currentTime).toBe(120);
    expect(Array.from(links, (link) => link.getAttribute("aria-current"))).toEqual([null, "true", null]);
    // 120 of 600 seconds are three fifths of the first of three rings.
    expect(plate.style.getPropertyValue("--turn")).toBe("-0.6000turn");
  });

  it.each([
    ["the chapter of a colour", TRACK.chapters, 400],
    ["the moment itself without chapters", [], 500],
    ["the moment itself with a single chapter", [{ start: 0, title: "All of it" }], 500],
  ])("play %s on the disc", async (_, chapters, expected) => {
    document.querySelector("#cast-player-data-7")!.textContent = JSON.stringify({ ...TRACK, chapters });
    forgetTracks();
    const plate = document.querySelector<HTMLElement>(".cr-turn")!;
    plate.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
    const disc = plate.firstElementChild!;
    disc.classList.add("cr-disc");
    // Six o'clock in the innermost ring: 500 of 600 seconds.
    const event = new MouseEvent("click", { bubbles: true, button: 0, clientX: 200, clientY: 290 });
    await act(async () => disc.dispatchEvent(event));
    FakeAudio.instances[0].ready(600);
    expect(FakeAudio.instances[0].currentTime).toBeCloseTo(expected);
  });
});

describe("Transcript", () => {
  const open = async (track = TRACK) => {
    const view = await render(<Transcript track={track} />);
    await settle();
    return view;
  };

  it("shows who says what", async () => {
    const view = await open();
    const turns = view.querySelectorAll(".cr-turn-of");
    expect(turns).toHaveLength(2);
    expect(turns[0].querySelector(".cr-who")?.textContent).toBe("Mara 0:01");
    expect(turns[0].querySelector(".cr-initial")?.textContent).toBe("M");
    expect(turns[0].querySelectorAll(".cr-cue")).toHaveLength(2);
  });

  it("has its frame before the text arrives, so that nothing below moves", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const view = await open();
    expect(view.querySelector(".cr-lines")?.getAttribute("aria-busy")).toBe("true");
    expect(view.querySelector<HTMLInputElement>('input[type="search"]')?.disabled).toBe(true);
  });

  it("takes the portrait of a speaker from the people of the episode", async () => {
    const people = document.createElement("p");
    people.innerHTML = '<a data-cr-person="Mara Lindqvist"><img src="/media/mara.jpg" alt="">Mara Lindqvist</a>';
    document.body.append(people);
    const view = await open();
    expect(view.querySelector<HTMLImageElement>("img.cr-face")?.getAttribute("src")).toContain("/media/mara.jpg");
    people.remove();
  });

  it("marks the line being spoken", async () => {
    const view = await open();
    await act(async () => {
      await play(TRACK);
      FakeAudio.instances[0].ready(600);
      seek(6);
    });
    expect(view.querySelector(".cr-cue[aria-current]")?.textContent?.trim()).toBe("Today we talk about chapter marks.");
  });

  it("lets the keyboard walk through the lines and play from one", async () => {
    const view = await open();
    const scroller = view.querySelector<HTMLElement>(".cr-lines");
    const press = async (target: Element | null, key: string) => {
      await act(async () => {
        target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
    };
    scroller?.focus();
    await press(scroller, "ArrowDown");
    await press(document.activeElement, "ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe("Today we talk about chapter marks.");
    await press(document.activeElement, "Enter");
    await act(async () => FakeAudio.instances[0].ready(600));
    expect(FakeAudio.instances[0].currentTime).toBe(5);
  });

  it("marks a line as soon as somebody jumps to it, not the one above", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ cues: CUES.map((cue) => ({ ...cue, start: cue.start + 0.4 })) })),
    );
    const view = await open();
    await click(view.querySelector('[data-cue="1"]'));
    FakeAudio.instances[0].ready(600);
    await settle();
    expect(view.querySelector(".cr-cue[aria-current]")?.getAttribute("data-cue")).toBe("1");
    // Browsers may land a little before the asked moment.
    FakeAudio.instances[0].currentTime = 5.37;
    await act(async () => FakeAudio.instances[0].dispatchEvent(new Event("timeupdate")));
    expect(view.querySelector(".cr-cue[aria-current]")?.getAttribute("data-cue")).toBe("1");
  });

  it("explains a transcript that cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({}, 500)),
    );
    const view = await open();
    expect(view.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded");
  });
});

describe("MiniPlayer", () => {
  it("appears only when no full player of the episode is in view", async () => {
    showPage(pageHtml({ kind: "list", main: '<div data-cr-tracks="7 "><svg class="cr-disc"></svg></div>' }), "/show/");
    const view = await render(<MiniPlayer />);
    expect(view.querySelector(".cr-dock")).toBeNull();
    await act(async () => {
      await play(TRACK);
    });
    expect(view.querySelector(".cr-dock-text a")?.textContent).toBe(TRACK.title);
    expect(view.querySelector(".cr-dock-text a")?.hasAttribute("data-cr-nav")).toBe(true);
    expect(view.querySelector(".cr-dock-text span")?.textContent).toMatch(/ · Hello$/);
    expect(view.querySelector(".cr-dock .cr-plate")?.hasAttribute("data-playing")).toBe(true);
    await act(async () => pause());
    expect(view.querySelector(".cr-dock .cr-plate")?.hasAttribute("data-playing")).toBe(false);
    // The disc comes from the page and stays when that page is gone.
    showPage(pageHtml({ kind: "page", main: "" }), "/about/");
    await act(async () => seek(3));
    expect(view.querySelector(".cr-dock .cr-disc")).not.toBeNull();
    expect(view.querySelectorAll(".cr-dock .cr-strip path")).toHaveLength(TRACK.chapters.length + 1);

    await render(<Player track={TRACK} />);
    expect(view.querySelector(".cr-dock")).toBeNull();
    const [observer] = FakeIntersectionObserver.instances;
    await act(async () => observer.report(false));
    expect(view.querySelector(".cr-dock")).not.toBeNull();
    await act(async () => observer.report(true));
    expect(view.querySelector(".cr-dock")).toBeNull();
  });

  it("leads back up to the player on the page of the episode", async () => {
    const main = '<div class="cr-player"><button data-cr-play="7"></button><div id="controls"></div></div>';
    showPage(pageHtml({ kind: "post", main }), "/show/episode-05/");
    Element.prototype.scrollIntoView = vi.fn();
    const button = document.querySelector("[data-cr-play]");
    const root = createRoot(document.querySelector("#controls") as Element);
    await act(async () => root.render(<Player track={TRACK} />));
    const view = await render(<MiniPlayer />);
    const [observer] = FakeIntersectionObserver.instances;
    await act(async () => {
      await play(TRACK);
      observer.report(false);
    });

    const link = view.querySelector<HTMLAnchorElement>(".cr-dock-text a");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    await act(async () => link?.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button);

    // The keyboard stays with the playback when the dock makes way.
    link?.focus();
    await act(async () => observer.report(true));
    expect(view.querySelector(".cr-dock")).toBeNull();
    expect(document.activeElement).toBe(button);
    await act(async () => root.unmount());
  });

  it("closes and stops playback", async () => {
    const view = await render(<MiniPlayer />);
    await act(async () => {
      await play(TRACK);
    });
    await click(view.querySelector('[aria-label="Stop and close the player"]'));
    expect(getPlayerState().track).toBeNull();
    expect(FakeAudio.instances[0].paused).toBe(true);
    expect(view.querySelector(".cr-dock")).toBeNull();
  });
});
