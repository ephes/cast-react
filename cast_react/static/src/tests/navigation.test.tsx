import { act } from "react";
import { clearJsonCache } from "@/api";
import { Link, go } from "@/navigation";
import { cleanup, click, jsonResponse, render } from "./helpers";

function path(): string {
  return window.location.pathname + window.location.search;
}

function deferredFetch() {
  let resolve: (response: Response) => void = () => undefined;
  const fetchMock = vi.fn(() => new Promise<Response>((done) => (resolve = done)));
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, respond: () => resolve(jsonResponse({ items: [] })) };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/start/");
  clearJsonCache();
});

afterEach(async () => {
  await cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove("cr-navigating");
});

describe("go", () => {
  it("changes the page at once without prefetch requests", () => {
    go("/show/episode/");
    expect(path()).toBe("/show/episode/");
    expect(document.documentElement.classList.contains("cr-navigating")).toBe(false);
  });

  it("replaces the history entry when asked", () => {
    const length = window.history.length;
    go("/show/?page=2", [], { replace: true });
    expect(path()).toBe("/show/?page=2");
    expect(window.history.length).toBe(length);
  });

  it("waits for the prefetched data before changing the page", async () => {
    const { fetchMock, respond } = deferredFetch();
    go("/show/episode/", ["/api/episode/"]);
    expect(fetchMock).toHaveBeenCalledWith("/api/episode/", expect.objectContaining({ credentials: "same-origin" }));
    expect(path()).toBe("/start/");
    expect(document.documentElement.classList.contains("cr-navigating")).toBe(true);

    await act(async () => {
      respond();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(path()).toBe("/show/episode/");
    expect(document.documentElement.classList.contains("cr-navigating")).toBe(false);
  });

  it("changes the page after a short wait when the data is slow", async () => {
    vi.useFakeTimers();
    deferredFetch();
    go("/show/slow/", ["/api/slow/"]);
    await vi.advanceTimersByTimeAsync(499);
    expect(path()).toBe("/start/");
    await vi.advanceTimersByTimeAsync(1);
    expect(path()).toBe("/show/slow/");
  });

  it("changes the page even when a prefetch request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    go("/show/offline/", ["/api/offline/"]);
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(path()).toBe("/show/offline/");
  });

  it("lets a newer navigation win over one that still waits for its data", async () => {
    const { respond } = deferredFetch();
    go("/show/first/", ["/api/first/"]);
    go("/show/second/");
    expect(path()).toBe("/show/second/");
    await act(async () => {
      respond();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(path()).toBe("/show/second/");
  });

  it("abandons a waiting navigation when the reader goes back", async () => {
    const { respond } = deferredFetch();
    go("/show/waiting/", ["/api/waiting/"]);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(document.documentElement.classList.contains("cr-navigating")).toBe(false);
    await act(async () => {
      respond();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(path()).toBe("/start/");
  });
});

describe("Link", () => {
  it("renders an anchor that navigates on a plain click and calls onClick", async () => {
    const onClick = vi.fn();
    const view = await render(
      <Link href="/show/episode/" className="cr-link" onClick={onClick}>
        Episode
      </Link>,
    );
    const anchor = view.querySelector("a.cr-link");
    expect(anchor?.getAttribute("href")).toBe("/show/episode/");
    await click(anchor);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(path()).toBe("/show/episode/");
  });

  it.each([
    ["a modified click", { button: 0, ctrlKey: true }],
    ["a middle click", { button: 1 }],
  ])("leaves %s to the browser", async (_name, init) => {
    const view = await render(<Link href="/show/new-tab/">New tab</Link>);
    let preventedByLink: boolean | undefined;
    // Record what the link did, then stop jsdom, which cannot open another document.
    const stopBrowser = (event: Event) => {
      preventedByLink = event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", stopBrowser);
    try {
      await act(async () => {
        view.querySelector("a")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
      });
    } finally {
      window.removeEventListener("click", stopBrowser);
    }
    expect(preventedByLink).toBe(false);
    expect(path()).toBe("/start/");
  });

  it("does not navigate when onClick cancels the click", async () => {
    const view = await render(
      <Link href="/show/cancelled/" onClick={(event) => event.preventDefault()}>
        Cancelled
      </Link>,
    );
    await click(view.querySelector("a"));
    expect(path()).toBe("/start/");
  });

  it("starts the prefetch requests on click", async () => {
    const { fetchMock, respond } = deferredFetch();
    const view = await render(
      <Link href="/show/prefetched/" prefetch={["/api/prefetched/"]}>
        Prefetched
      </Link>,
    );
    await click(view.querySelector("a"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(path()).toBe("/start/");
    await act(async () => {
      respond();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(path()).toBe("/show/prefetched/");
  });
});
