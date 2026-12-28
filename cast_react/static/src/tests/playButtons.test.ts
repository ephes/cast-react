import { getPlayerState, pause, play, resetPlayerForTests } from "@/player/store";
import { startPlayButtons } from "@/playButtons";
import { openSharedMoment } from "@/sharedMoment";
import { forgetTracks } from "@/tracks";
import { FakeAudio, TRACK } from "./helpers";
import { pageHtml, plainClick, showPage, tick } from "./page";

const data = (id: number) =>
  `<script type="application/json" id="cast-player-data-${id}">${JSON.stringify({ ...TRACK, audioId: id })}</script>`;

beforeEach(() => {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  localStorage.clear();
  forgetTracks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("plays and pauses an episode from its row and says so", async () => {
  showPage(
    pageHtml({
      kind: "list",
      main: `${data(7)}<button data-cr-play="7" data-title="Tape"></button><span data-cr-play-state="7"></span>`,
    }),
    "/show/",
  );
  startPlayButtons();
  const button = document.querySelector("button")!;
  const state = document.querySelector("span")!;
  expect(button.getAttribute("aria-label")).toBe("Play Tape");
  plainClick(button);
  await tick();
  expect(getPlayerState().status).toBe("playing");
  expect(button.getAttribute("aria-label")).toBe("Pause Tape");
  expect(state.textContent).toBe("Playing");
  plainClick(button);
  expect(button.getAttribute("aria-label")).toBe("Continue Tape");
  expect(state.textContent).toBe("Paused");
});

it("marks the playing episode in results that arrive later", async () => {
  const row = `${data(7)}<button data-cr-play="7" data-title="Tape" data-state="idle"></button>`;
  showPage(pageHtml({ kind: "list", main: row }), "/show/");
  startPlayButtons();
  plainClick(document.querySelector("button")!);
  await tick();
  document.querySelector("button")!.outerHTML = '<button data-cr-play="7" data-title="Tape" data-state="idle"></button>';
  document.dispatchEvent(new CustomEvent("cr:regions", { detail: document }));
  expect(document.querySelector("button")!.getAttribute("aria-label")).toBe("Pause Tape");
});

describe("a shared link", () => {
  beforeEach(() => resetPlayerForTests());

  it("moves an episode that is already in the player, and interrupts no other", async () => {
    const two = pageHtml({ kind: "post", main: data(7) });
    showPage(two, "/show/one/?t=90");
    await play({ ...TRACK, audioId: 7 });
    openSharedMoment();
    expect(getPlayerState().currentTime).toBe(90);
    expect(getPlayerState().status).toBe("playing");
    await play({ ...TRACK, audioId: 9 });
    openSharedMoment();
    expect(getPlayerState().track?.audioId).toBe(9);
    pause();
    openSharedMoment();
    expect(getPlayerState().track?.audioId).toBe(7);
  });

  it.each([
    ["/show/one/?t=1:30", 7, 90],
    ["/show/one/?t=30&audio=8", 8, 30],
    ["/show/one/?t=30&audio=99", 7, 30],
  ])("%s opens audio %s at %s seconds without playing", (address, audioId, seconds) => {
    showPage(pageHtml({ kind: "post", main: data(7) + data(8) }), address);
    openSharedMoment();
    expect(getPlayerState().track?.audioId).toBe(audioId);
    FakeAudio.instances[0].ready(600);
    expect(FakeAudio.instances[0].currentTime).toBe(seconds);
    expect(FakeAudio.instances[0].paused).toBe(true);
  });

  it("does nothing on a list or without a time", () => {
    showPage(pageHtml({ kind: "list", main: data(7) }), "/show/?t=30");
    openSharedMoment();
    showPage(pageHtml({ kind: "post", main: data(7) }), "/show/one/");
    openSharedMoment();
    expect(getPlayerState().track).toBeNull();
  });
});
