import { canSwap, forgetPages, refreshElement, startNavigation, swapTarget, visit } from "@/navigation";
import { htmlResponse, pageHtml, plainClick, serve, showPage, tick } from "./page";

const leave = vi.fn();
const enter = vi.fn();
const list = pageHtml({
  title: "List",
  kind: "list",
  main: `<form data-cr-filters></form><section data-cr-region="results"><a href="/show/one/">One</a></section>`,
});
const post = pageHtml({ title: "One", kind: "post", main: '<p id="part">Text</p><a href="/show/">Back</a>' });

function parsed(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  startNavigation({ leave, enter });
});

beforeEach(() => {
  forgetPages();
  leave.mockClear();
  enter.mockClear();
  showPage(list, "/show/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a click on a link of the blog", () => {
  it("puts the next page in place of this one and keeps the dock", async () => {
    serve({ "/show/one/": post });
    const dock = document.getElementById("cr-dock");
    expect(plainClick(document.querySelector('a[href="/show/one/"]')).defaultPrevented).toBe(true);
    await tick();
    expect(document.title).toBe("One");
    expect(document.querySelector("h1")?.textContent).toBe("One");
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("One");
    expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(document.body.dataset.crPage).toBe("post");
    expect(document.getElementById("cr-dock")).toBe(dock);
    expect(window.location.pathname).toBe("/show/one/");
    expect(document.activeElement?.id).toBe("main-content");
    expect(leave).toHaveBeenCalledTimes(1);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it("leaves modified clicks to the browser", () => {
    const fetchMock = serve({ "/show/one/": post });
    expect(plainClick(document.querySelector('a[href="/show/one/"]'), { metaKey: true }).defaultPrevented).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps a theme preview", async () => {
    showPage(list, "/show/?theme=react");
    const fetchMock = serve({ "/show/one/?theme=react": post });
    plainClick(document.querySelector('a[href="/show/one/"]'));
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?theme=react");
  });

  it("shows only the page asked for last", async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((href: string) =>
        href === "/show/slow/"
          ? new Promise<Response>((resolve) => {
              answer = resolve;
            })
          : Promise.resolve(htmlResponse(post)),
      ),
    );
    void visit("/show/slow/");
    await visit("/show/one/");
    answer(htmlResponse(pageHtml({ title: "Slow" })));
    await tick();
    expect(document.title).toBe("One");
  });
});

describe("which links are opened here", () => {
  it.each([
    ["/show/one/", true],
    ["/show/?page=2", true],
    ["/elsewhere/", false],
    ["/show/feed/rss.xml", false],
    ["https://example.org/show/one/", false],
  ])("%s: %s", (href, expected) => {
    const link = document.createElement("a");
    link.href = href;
    expect(swapTarget(link) !== null).toBe(expected);
  });

  it("not a download or a new tab", () => {
    const link = document.createElement("a");
    link.href = "/show/one/";
    link.target = "_blank";
    expect(swapTarget(link)).toBeNull();
    link.removeAttribute("target");
    link.setAttribute("download", "");
    expect(swapTarget(link)).toBeNull();
  });
});

describe("a page that cannot take this one's place", () => {
  it.each([
    ["of another theme", "<html><body><main id='main-content'></main></body></html>"],
    ["with a script in its content", pageHtml({ main: "<script>alert(1)</script>" })],
    ["with assets this page has not loaded", pageHtml({ assets: '<script src="/static/new.js"></script>' })],
  ])("%s", (_name, html) => {
    expect(canSwap(parsed(html))).toBe(false);
  });

  it("while JSON data in the content is fine", () => {
    expect(canSwap(parsed(pageHtml({ main: '<script type="application/json">{}</script>' })))).toBe(true);
  });
});

describe("results of the list", () => {
  it("change without touching the rest of the page", async () => {
    const form = document.querySelector("form");
    const changed = vi.fn();
    document.addEventListener("cr:regions", changed, { once: true });
    serve({ "/show/?search=tape": list.replace("/show/one/", "/show/two/") });
    await visit("/show/?search=tape", { results: true });
    expect(document.querySelector("form")).toBe(form);
    expect(document.querySelector('a[href="/show/two/"]')).not.toBeNull();
    expect(window.location.search).toBe("?search=tape");
    expect(leave).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

it("goes back to the page before", async () => {
  serve({ "/show/one/": post, "/show/": list });
  await visit("/show/one/");
  window.history.back();
  await tick(50);
  expect(document.title).toBe("List");
  expect(window.location.pathname).toBe("/show/");
});

it("returns to the place in the list after a jump within a post", async () => {
  serve({ "/show/one/": post, "/show/": list });
  await visit("/show/one/");
  await visit("/show/");
  vi.stubGlobal("scrollY", 900);
  await visit("/show/one/");
  vi.stubGlobal("scrollY", 40);
  // What the browser does for a click on `#part`.
  window.history.pushState(null, "", "/show/one/#part");
  window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
  expect((window.history.state as { key?: string }).key).toBeTruthy();
  window.history.back();
  await tick(50);
  expect(document.title).toBe("One");
  vi.mocked(window.scrollTo).mockClear();
  window.history.back();
  await tick(50);
  expect(document.title).toBe("List");
  expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: "instant" });
  expect(enter).toHaveBeenLastCalledWith(true);
});

it("opens the feed page of the blog without a page load", () => {
  document.body.dataset.crFeedPage = "/cast/show/feed/";
  document.body.insertAdjacentHTML("beforeend", '<a id="feed" href="/cast/show/feed/">Subscribe</a>');
  expect(swapTarget(document.getElementById("feed") as HTMLAnchorElement)?.pathname).toBe("/cast/show/feed/");
  delete document.body.dataset.crFeedPage;
});

it("leaves the page alone that a reader is already on the way to", async () => {
  showPage(post, "/show/one/");
  serve({ "/show/one/": post.replace(">Text<", ">Late<"), "/show/two/": post.replace(">Text<", ">Two<") });
  const leaving = visit("/show/two/");
  const refresh = refreshElement("part");
  await leaving;
  expect(await refresh).toBe(false);
  expect(document.getElementById("part")?.textContent).toBe("Two");
});

it("forgets a page on its way when Forward leads back to the one shown", async () => {
  serve({ "/show/one/": post, "/show/": list });
  await visit("/show/one/");
  await visit("/show/");
  vi.stubGlobal("scrollY", 900);
  await visit("/show/one/");
  forgetPages();
  vi.stubGlobal("scrollY", 40);
  let answer: (response: Response) => void = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
  );
  window.history.back();
  await tick(200);
  expect(document.documentElement.classList).toContain("cr-navigating");
  window.history.forward();
  await tick(50);
  answer(htmlResponse(list));
  await tick(20);
  expect(window.location.pathname).toBe("/show/one/");
  expect(document.title).toBe("One");
  expect(document.documentElement.classList).not.toContain("cr-navigating");
  // The place in the list is still known.
  serve({ "/show/": list });
  window.history.back();
  await tick(50);
  expect(document.title).toBe("List");
  expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: "instant" });
});

it("takes one part from a fresh copy of the page", async () => {
  showPage(post, "/show/one/");
  serve({ "/show/one/": post.replace(">Text<", ">New text<") });
  expect(await refreshElement("part")).toBe(true);
  expect(document.getElementById("part")?.textContent).toBe("New text");
  expect(await refreshElement("not-there")).toBe(false);
});
