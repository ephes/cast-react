import { filterHref, startFilterForm } from "@/filterForm";
import { forgetPages, startNavigation } from "@/navigation";
import { pageHtml, plainClick, serve, showPage, tick } from "./page";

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
