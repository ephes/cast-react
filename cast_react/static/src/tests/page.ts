// A small stand-in for the pages Django renders.

export function pageHtml({
  title = "Page",
  kind = "page",
  blog = "/show/",
  main = "",
  assets = "",
}: { title?: string; kind?: string; blog?: string; main?: string; assets?: string } = {}): string {
  return `<!DOCTYPE html><html lang="en"><head><title>${title}</title>
    <meta name="description" content="${title}">${assets}</head>
    <body data-cr-page="${kind}" data-cr-blog="${blog}">
      <a id="home" href="/show/">Show</a>
      <main id="main-content" tabindex="-1"><h1>${title}</h1>${main}</main>
      <div id="cr-dock"></div>
    </body></html>`;
}

export function showPage(html: string, address: string): void {
  const page = new DOMParser().parseFromString(html, "text/html");
  document.title = page.title;
  document.head.replaceChildren(...Array.from(page.head.childNodes, (node) => document.importNode(node, true)));
  document.body.replaceChildren(...Array.from(page.body.childNodes, (node) => document.importNode(node, true)));
  for (const { name } of Array.from(document.body.attributes)) {
    document.body.removeAttribute(name);
  }
  for (const { name, value } of Array.from(page.body.attributes)) {
    document.body.setAttribute(name, value);
  }
  window.history.replaceState(null, "", address);
}

export function htmlResponse(html: string, options: { status?: number; type?: string; url?: string } = {}): Response {
  const status = options.status ?? 200;
  return {
    ok: status < 300,
    status,
    redirected: options.url !== undefined,
    url: options.url ?? "",
    headers: new Headers({ "Content-Type": options.type ?? "text/html; charset=utf-8" }),
    text: async () => html,
  } as Response;
}

export function serve(pages: Record<string, string | Response>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: string) => {
    const page = pages[input];
    if (page === undefined) {
      return htmlResponse("missing", { status: 404 });
    }
    return typeof page === "string" ? htmlResponse(page) : page;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export async function tick(ms = 0): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function plainClick(element: Element | null, init: MouseEventInit = {}): MouseEvent {
  if (!element) {
    throw new Error("element to click not found");
  }
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  element.dispatchEvent(event);
  return event;
}
