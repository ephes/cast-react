import { filterHref, startFilterForm } from "@/filterForm";
import { forgetPages, startNavigation } from "@/navigation";
import { htmlResponse, pageHtml, plainClick, serve, showPage, tick } from "./page";

function listPage(search = "", tag = "", row = "all"): string {
  return pageHtml({
    title: "List",
    kind: "list",
    main: `<form data-cr-filters action="/show/" method="get" role="search">
        <input type="search" name="search" value="${search}">
        <span data-cr-region="kept"><input type="hidden" name="tag_facets" value="${tag}"></span>
      </form>
      <section data-cr-region="results">${row}<a data-cr-results-link href="/show/?tag_facets=audio">audio</a></section>`,
  });
}

const form = () => document.querySelector<HTMLFormElement>("form")!;
const search = () => form().querySelector<HTMLInputElement>('[type="search"]')!;
const results = () => document.querySelector('[data-cr-region="results"]')?.firstChild?.textContent;

function type(value: string): void {
  search().focus();
  search().value = value;
  search().dispatchEvent(new Event("input", { bubbles: true }));
}

// The server answers only when `answer` is called.
function serveSlowly(html: string): { fetchMock: ReturnType<typeof vi.fn>; answer: () => Promise<void> } {
  let respond: (response: Response) => void = () => undefined;
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (respond = resolve)));
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    answer: async () => {
      respond(htmlResponse(html));
      await tick();
    },
  };
}

beforeAll(() => {
  startNavigation({ leave: () => undefined, enter: () => undefined });
  startFilterForm();
});

beforeEach(() => {
  forgetPages();
  showPage(listPage(), "/show/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("builds an address without empty fields", () => {
  search().value = "  tape ";
  expect(filterHref(form())).toBe("/show/?search=tape");
  search().value = "";
  expect(filterHref(form())).toBe("/show/");
});

it("exchanges only the results for a choice, and the next search keeps it", async () => {
  serve({ "/show/?tag_facets=audio": listPage("", "audio", "one") });
  const field = search();
  field.value = "left over";
  plainClick(document.querySelector("a[data-cr-results-link]"));
  await tick();
  expect(results()).toBe("one");
  expect(search()).toBe(field);
  expect(field.value).toBe("");
  field.value = "tape";
  expect(filterHref(form())).toBe("/show/?search=tape&tag_facets=audio");
});

it("searches while somebody types, without a history entry for every pause", async () => {
  serve({
    "/show/?search=ta": listPage("ta", "", "ta"),
    "/show/?search=tape": listPage("tape", "", "tape"),
  });
  const before = window.history.length;
  search().focus();
  search().value = "ta";
  search().dispatchEvent(new Event("input", { bubbles: true }));
  await tick(450);
  expect(results()).toBe("ta");
  search().value = "tape";
  search().dispatchEvent(new Event("input", { bubbles: true }));
  await tick(450);
  expect(results()).toBe("tape");
  expect(window.history.length - before).toBe(1);
});

it("leaves the field alone in which somebody goes on typing", async () => {
  serve({ "/show/?search=ta": listPage("ta") });
  search().focus();
  search().value = "ta";
  form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  search().value = "tape m";
  await tick();
  expect(search().value).toBe("tape m");
});

it("asks for nothing when the address stays the same", async () => {
  const fetchMock = serve({});
  form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await tick();
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([
  ["after the pause", 450],
  ["at once", 0],
])("does not bring back a search that was cleared before its answer came (%s)", async (_when, pause) => {
  const { fetchMock, answer } = serveSlowly(listPage("radio", "", "radio"));
  const before = window.history.length;
  type("radio");
  await tick(450);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  type("");
  await tick(pause);
  await answer();
  await tick(450);
  expect(search().value).toBe("");
  expect(window.location.search).toBe("");
  expect(results()).toBe("all");
  expect(window.history.length).toBe(before);
  expect(document.documentElement.classList.contains("cr-navigating")).toBe(false);
});

it.each([
  ["topic", "?tag_facets=audio", () => plainClick(document.querySelector("a[data-cr-results-link]"))],
  [
    "period",
    "?date_after=2026-01-01",
    () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<form data-cr-filters action="/show/"><input type="date" name="date_after" value="2026-01-01"></form>',
      );
      document
        .querySelector("body > form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    },
  ],
])("still follows a chosen %s when somebody clears the search", async (_choice, query, choose) => {
  const { answer } = serveSlowly(listPage("", "", "one"));
  choose();
  type("");
  await tick(450);
  await answer();
  expect(window.location.search).toBe(query);
  expect(results()).toBe("one");
});

it("keeps the place in the sentence after a topic was found with the keyboard", async () => {
  const menu = `<details data-cr-region="topics" open><summary id="topics">all topics</summary>
    <p data-cr-tag-find><input id="find" type="search"></p>
    <ul><li><a data-cr-results-link href="/show/?tag_facets=audio">audio</a></li></ul></details>`;
  const page = listPage().replace("<section", `${menu}<section`);
  showPage(page, "/show/");
  serve({ "/show/?tag_facets=audio": page.replace(" open>", ">") });
  const field = document.querySelector<HTMLInputElement>("#find")!;
  field.focus();
  field.value = "aud";
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await tick();
  expect(window.location.search).toBe("?tag_facets=audio");
  expect(document.activeElement?.id).toBe("topics");
});
