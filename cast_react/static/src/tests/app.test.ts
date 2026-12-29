// The start script of every page, with stand-ins for the parts that need React.
import { play, resetPlayerForTests } from "@/player/store";
import { FakeAudio, TRACK } from "./helpers";
import { pageHtml, plainClick, showPage, tick } from "./page";

const islands = vi.hoisted(() => ({
  mountIslands: vi.fn(),
  unmountIslands: vi.fn(),
  mountDock: vi.fn(),
  openLightbox: vi.fn(),
}));
vi.mock("@/islands", () => islands);

const main = `
  <form class="cr-theme-select"><select><option>react</option><option>plain</option></select></form>
  <a class="cast-gallery-link" href="/media/full.jpg"><img src="/media/thumb.jpg" alt=""></a>
  <pre id="wide">wide</pre><pre id="narrow">narrow</pre>`;
const submit = vi.fn();

beforeAll(async () => {
  vi.stubGlobal("Audio", FakeAudio);
  resetPlayerForTests();
  showPage(pageHtml({ kind: "post", main }), "/show/one/");
  Object.defineProperty(document.getElementById("wide"), "scrollWidth", { value: 100 });
  HTMLFormElement.prototype.requestSubmit = submit;
  await import("@/app");
  await tick(50);
});

afterAll(() => vi.unstubAllGlobals());

it("sends the choice of another theme", () => {
  document.querySelector("select")!.dispatchEvent(new Event("change", { bubbles: true }));
  expect(submit).toHaveBeenCalledOnce();
});

it("lets the keyboard scroll code that is wider than its box", () => {
  expect(document.getElementById("wide")!.tabIndex).toBe(0);
  expect(document.getElementById("narrow")!.tabIndex).toBe(-1);
});

it("opens a gallery picture in the viewer, but not in a new tab", async () => {
  const link = document.querySelector(".cast-gallery-link");
  expect(plainClick(link, { metaKey: true }).defaultPrevented).toBe(false);
  expect(plainClick(link).defaultPrevented).toBe(true);
  await tick();
  expect(islands.openLightbox).toHaveBeenCalledExactlyOnceWith(link);
});

it("adds the dock with the first episode, and only then", async () => {
  expect(islands.mountDock).not.toHaveBeenCalled();
  await play(TRACK);
  await tick();
  await play(TRACK);
  await tick();
  expect(islands.mountDock).toHaveBeenCalledOnce();
});
