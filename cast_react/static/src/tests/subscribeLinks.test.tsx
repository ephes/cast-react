import { SubscribeLinks } from "@/components/SubscribeLinks";
import type { Config, Subscribe } from "@/config";
import { cleanup, render } from "./helpers";

const subscribe: Subscribe = {
  feedPageUrl: "/show/feed/",
  isPodcast: true,
  podcastRssUrl: "https://example.org/show/feed/podcast/mp3/rss.xml",
  blogRssUrl: "https://example.org/show/feed/rss.xml",
  newsletterUrl: "",
  coverUrl: "",
  platformLinks: [
    { id: "apple_podcasts", label: "Apple Podcasts", icon: "podcast", url: "https://example.org/apple" },
    { id: "castro", label: "Castro", icon: "headphones", url: "https://example.org/castro" },
  ],
  followLinks: [],
};

function configWith(overrides: Partial<Subscribe> | null, feedUrl = "/legacy-feed/"): Config {
  return {
    blogTitle: "Ground Loop",
    feedUrl,
    subscribe: overrides === null ? null : { ...subscribe, ...overrides },
  } as Config;
}

function links(container: HTMLElement): [string, string | null][] {
  return Array.from(container.querySelectorAll("a"), (link) => [link.textContent?.trim() ?? "", link.getAttribute("href")]);
}

afterEach(cleanup);

describe("SubscribeLinks", () => {
  it("lists the podcast apps without Castro and links to the feed page", async () => {
    const view = await render(<SubscribeLinks config={configWith({})} />);
    expect(view.querySelector(".cr-subscribe__label")?.textContent).toBe("Listen in your podcast app");
    expect(links(view)).toEqual([
      ["Apple Podcasts", "https://example.org/apple"],
      ["More options", "/show/feed/"],
    ]);
    expect(view.querySelector(".cr-subscribe__newsletter")).toBeNull();
  });

  it("names the show on an episode", async () => {
    const view = await render(<SubscribeLinks config={configWith({})} episode />);
    expect(view.querySelector(".cr-subscribe--episode .cr-subscribe__label")?.textContent).toBe("Subscribe to Ground Loop");
  });

  it("falls back to the legacy feed URL, then to the podcast RSS feed", async () => {
    const legacy = await render(<SubscribeLinks config={configWith({ feedPageUrl: "" })} />);
    expect(legacy.querySelector(".cr-subscribe__more")?.getAttribute("href")).toBe("/legacy-feed/");
    expect(legacy.querySelector(".cr-subscribe__more")?.textContent).toBe("More options");

    const rss = await render(<SubscribeLinks config={configWith({ feedPageUrl: "" }, "")} />);
    expect(rss.querySelector(".cr-subscribe__more")?.getAttribute("href")).toBe(subscribe.podcastRssUrl);
    expect(rss.querySelector(".cr-subscribe__more")?.textContent).toBe("RSS");
  });

  it("links to the newsletter when the site has one", async () => {
    const view = await render(
      <SubscribeLinks config={configWith({ newsletterUrl: "https://example.org/cast/newsletter/subscribe/show/" })} />,
    );
    const newsletter = view.querySelector(".cr-subscribe__newsletter");
    expect(newsletter?.getAttribute("href")).toBe("https://example.org/cast/newsletter/subscribe/show/");
    expect(newsletter?.textContent).toBe("By email");
    expect(newsletter?.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(links(view).at(-1)?.[0]).toBe("By email");
  });

  it("shows a newsletter link even without apps or feeds", async () => {
    const view = await render(
      <SubscribeLinks
        config={configWith(
          { feedPageUrl: "", podcastRssUrl: "", platformLinks: [], newsletterUrl: "/cast/newsletter/subscribe/show/" },
          "",
        )}
      />,
    );
    expect(links(view)).toEqual([["By email", "/cast/newsletter/subscribe/show/"]]);
  });

  it("renders nothing for a written blog, without data or without any link", async () => {
    const written = await render(<SubscribeLinks config={configWith({ isPodcast: false, newsletterUrl: "/news/" })} />);
    expect(written.innerHTML).toBe("");
    const missing = await render(<SubscribeLinks config={configWith(null)} />);
    expect(missing.innerHTML).toBe("");
    const empty = await render(
      <SubscribeLinks config={configWith({ feedPageUrl: "", podcastRssUrl: "", platformLinks: [] }, "")} />,
    );
    expect(empty.innerHTML).toBe("");
  });
});
