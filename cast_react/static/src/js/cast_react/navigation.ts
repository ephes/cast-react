// Moving between pages without stopping the audio. Django renders every page
// completely; this module fetches the next one and puts its content in place of
// the current one. Only the player dock (`#cr-dock`) and the audio stay.
//
// Whatever is unusual (another theme, new assets, a file, an error) becomes a
// normal page load, so a link never leads to less than it would without script.

import { withViewTransition } from "./viewTransitions";

const CACHE_SIZE = 20;
const CACHE_MS = 5 * 60 * 1000;
const HOVER_DELAY_MS = 65;
const DOCK_ID = "cr-dock";
const MAIN_ID = "main-content";
// The parts of the head that describe a page.
const HEAD_PARTS =
  'meta[name="description"], meta[name="robots"], meta[property], meta[name^="twitter:"], link[rel="canonical"], ' +
  'link[rel="alternate"], script[type="application/ld+json"]';

interface PageHooks {
  // Called right before the old content goes and right after the new content is there.
  leave: () => void;
  // `restored`: through Back or Forward, not through a link.
  enter: (restored: boolean) => void;
}

interface Entry {
  html: Promise<string>;
  at: number;
}

const cache = new Map<string, Entry>();
const scrollPositions = new Map<string, number>();
let hooks: PageHooks = { leave: () => undefined, enter: () => undefined };
// The entry of the history whose page is on the screen.
let entryKey = "initial";
let entryCounter = 0;
let ticket = 0;
// The ticket of the last visit that came from the search field.
let searchTicket = 0;
let shownHref = "";
let hoverTimer: number | undefined;
// Styles and scripts inside the page that the browser loaded, if that was a page beside the blog.
// They stay through every exchange, so only pages that have them too may follow.
let ownAssets: string[] = [];

function pageHref(url: URL | Location): string {
  return url.pathname + url.search;
}

export function forgetPages(): void {
  cache.clear();
}

// The address leads to another one of this site, for example "/" to the podcast.
class Redirect extends Error {
  constructor(
    readonly target: URL,
    readonly html: string,
  ) {
    super(`cast-react: redirected to ${target.href}`);
  }
}

async function requestPage(href: string): Promise<string> {
  const response = await fetch(href, { headers: { Accept: "text/html" }, credentials: "same-origin" });
  if (!response.ok || !(response.headers.get("Content-Type") ?? "").includes("text/html")) {
    throw new Error(`cast-react: ${href} is not a page (${response.status})`);
  }
  if (response.redirected && pageHref(new URL(response.url)) !== href) {
    throw new Redirect(new URL(response.url), await response.text());
  }
  return response.text();
}

export function fetchPage(href: string, options: { fresh?: boolean } = {}): Promise<string> {
  const known = cache.get(href);
  if (known && !options.fresh && Date.now() - known.at < CACHE_MS) {
    return known.html;
  }
  const entry: Entry = { html: requestPage(href), at: Date.now() };
  cache.delete(href);
  cache.set(href, entry);
  if (cache.size > CACHE_SIZE) {
    cache.delete(cache.keys().next().value as string);
  }
  entry.html.catch(() => {
    if (cache.get(href) === entry) {
      cache.delete(href);
    }
  });
  return entry.html;
}

function assets(doc: Document): string[] {
  return Array.from(doc.querySelectorAll('link[rel="stylesheet"], script[src]'), (element) =>
    new URL(element.getAttribute("href") ?? element.getAttribute("src") ?? "", window.location.origin).href,
  );
}

// Styles and scripts written into the page itself. Styles inside the body come and go with it.
function inlineAssets(doc: Document): string[] {
  const scripts = Array.from(doc.querySelectorAll<HTMLScriptElement>("script:not([src])")).filter(
    (script) => !/json$/.test(script.type),
  );
  return [...Array.from(doc.head.querySelectorAll("style")), ...scripts].map((element) => element.textContent ?? "");
}

function includesAll(all: string[], some: string[]): boolean {
  const known = new Set(all);
  return some.every((item) => known.has(item));
}

// A page beside the blog may bring styles and scripts of its own. They would be missing after an
// exchange, or stay behind on the way back.
function bringsNothing(next: Document, current: Document): boolean {
  const inline = inlineAssets(next);
  return (
    includesAll(assets(next), assets(current)) &&
    includesAll(inlineAssets(current), inline) &&
    includesAll(inline, ownAssets)
  );
}

// Browser extensions add styles as well. On a page of the blog, where audio plays, they do not count.
export function rememberOwnAssets(): void {
  ownAssets = document.body.dataset.crBlog ? [] : inlineAssets(document);
}

// Whether `next` can take the place of the current page: made by this theme,
// with the same scripts and styles, and without scripts in its content that
// would not run.
export function canSwap(next: Document, current: Document = document): boolean {
  const main = next.getElementById(MAIN_ID);
  if (!main || !next.body.hasAttribute("data-cr-page") || !current.body.hasAttribute("data-cr-page")) {
    return false;
  }
  if (main.querySelector('script:not([type="application/json"])')) {
    return false;
  }
  if (!includesAll(assets(current), assets(next))) {
    return false;
  }
  const withinBlogs = Boolean(next.body.dataset.crBlog && current.body.dataset.crBlog);
  return withinBlogs || bringsNothing(next, current);
}

function swapHead(next: Document): void {
  document.title = next.title;
  document.documentElement.lang = next.documentElement.lang;
  document.head.querySelectorAll(HEAD_PARTS).forEach((element) => element.remove());
  next.head.querySelectorAll(HEAD_PARTS).forEach((element) => document.head.append(document.importNode(element, true)));
}

function swapBody(next: Document, restored: boolean): void {
  hooks.leave();
  const dock = document.getElementById(DOCK_ID);
  for (const child of Array.from(document.body.childNodes)) {
    if (child !== dock) {
      child.remove();
    }
  }
  next.getElementById(DOCK_ID)?.remove();
  for (const child of Array.from(next.body.childNodes)) {
    const node = document.importNode(child, true);
    if (dock) {
      dock.before(node);
    } else {
      document.body.append(node);
    }
  }
  for (const { name } of Array.from(document.body.attributes)) {
    if (!next.body.hasAttribute(name) && name.startsWith("data-")) {
      document.body.removeAttribute(name);
    }
  }
  for (const { name, value } of Array.from(next.body.attributes)) {
    if (name.startsWith("data-")) {
      document.body.setAttribute(name, value);
    }
  }
  hooks.enter(restored);
}

// Replace only the marked parts of a list page: the reader keeps typing in the
// search field while the results change.
function swapRegions(next: Document): boolean {
  const regions = Array.from(document.querySelectorAll<HTMLElement>("[data-cr-region]"));
  const pairs = regions.map((region) => {
    const name = region.dataset.crRegion ?? "";
    return [region, next.querySelector<HTMLElement>(`[data-cr-region="${CSS.escape(name)}"]`)] as const;
  });
  if (pairs.length === 0 || pairs.some(([, replacement]) => replacement === null)) {
    return false;
  }
  const focused = document.activeElement;
  for (const [region, replacement] of pairs) {
    region.replaceWith(document.importNode(replacement as HTMLElement, true));
  }
  if (focused && !focused.isConnected) {
    // The reader used one of the replaced choices: stay at its place in the sentence. Its menu is closed now.
    const place = focused.closest("details")?.querySelector("summary")?.id || focused.id;
    document.getElementById(place || MAIN_ID)?.focus({ preventScroll: true });
  }
  document.dispatchEvent(new CustomEvent("cr:regions", { detail: next }));
  return true;
}

function isList(doc: Document): boolean {
  return doc.body.dataset.crPage === "list";
}

function sameBlog(next: Document): boolean {
  return next.body.dataset.crBlog === document.body.dataset.crBlog;
}

function scrollToTarget(hash: string, top: number | null): void {
  const target = hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  if (target) {
    target.scrollIntoView();
  } else if (top !== null) {
    window.scrollTo({ top, behavior: "instant" });
  }
}

interface VisitOptions {
  replace?: boolean;
  // Keep the page and exchange only its results (filters, search).
  results?: boolean;
  // This visit comes from the search field, and `abandonSearch` may take it back.
  search?: boolean;
  fresh?: boolean;
  restored?: boolean;
  // This address comes from a redirect; another one is left to the browser.
  redirected?: boolean;
}

// Forget the page that is still on its way: the reader went elsewhere.
function abandonVisit(): void {
  ticket += 1;
  document.documentElement.classList.remove("cr-navigating");
}

// The words in the search field changed. Any other visit goes on.
export function abandonSearch(): void {
  if (searchTicket === ticket) {
    abandonVisit();
  }
}

function newEntryKey(): string {
  entryCounter += 1;
  return `entry-${Date.now()}-${entryCounter}`;
}

function pushEntry(href: string): void {
  scrollPositions.set(entryKey, window.scrollY);
  entryKey = newEntryKey();
  window.history.pushState({ key: entryKey }, "", href);
}

async function show(
  url: URL,
  options: VisitOptions,
  change: () => void,
  top: number | null,
): Promise<"shown" | "superseded" | "failed" | Redirect> {
  ticket += 1;
  const mine = ticket;
  if (options.search) {
    searchTicket = mine;
  }
  const href = pageHref(url);
  const busy = window.setTimeout(() => {
    if (mine === ticket) {
      document.documentElement.classList.add("cr-navigating");
    }
  }, 150);
  let next: Document;
  try {
    next = new DOMParser().parseFromString(await fetchPage(href, options), "text/html");
  } catch (error) {
    if (mine !== ticket) {
      return "superseded";
    }
    return error instanceof Redirect ? error : "failed";
  } finally {
    window.clearTimeout(busy);
    if (mine === ticket) {
      document.documentElement.classList.remove("cr-navigating");
    }
  }
  if (mine !== ticket) {
    return "superseded";
  }
  if (!canSwap(next)) {
    return "failed";
  }
  if (options.results && isList(next) && isList(document) && sameBlog(next)) {
    change();
    shownHref = href;
    if (swapRegions(next)) {
      swapHead(next);
      return "shown";
    }
  }
  withViewTransition(() => {
    // The browser may run this a moment later; another navigation may have started in between.
    if (mine !== ticket) {
      return;
    }
    if (!options.results || shownHref !== href) {
      change();
    }
    shownHref = href;
    swapHead(next);
    swapBody(next, options.restored ?? false);
    document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
    scrollToTarget(url.hash, top);
  });
  return "shown";
}

export async function visit(target: string, options: VisitOptions = {}): Promise<void> {
  const url = new URL(target, window.location.href);
  keepPreview(url);
  const outcome = await show(
    url,
    options,
    () => {
      const href = pageHref(url) + url.hash;
      if (options.replace) {
        window.history.replaceState({ key: entryKey }, "", href);
      } else {
        pushEntry(href);
      }
    },
    options.results ? null : 0,
  );
  if (outcome instanceof Redirect && outcome.target.origin === window.location.origin && !options.redirected) {
    const { target, html } = outcome;
    const href = pageHref(target);
    target.hash ||= url.hash;
    // The answer is here already, and asking again could lose a message that Django shows once.
    cache.set(href, { html: Promise.resolve(html), at: Date.now() });
    await visit(target.href, { ...options, fresh: false, redirected: true });
    cache.delete(href);
  } else if (outcome === "failed" || outcome instanceof Redirect) {
    window.location.assign(url.href);
  }
}

// Load the current page again and take over one part of it (new comments).
export async function refreshElement(id: string): Promise<boolean> {
  const href = pageHref(window.location);
  const next = new DOMParser().parseFromString(await fetchPage(href, { fresh: true }), "text/html");
  const replacement = next.getElementById(id);
  const current = document.getElementById(id);
  // The reader may have moved on to another page in the meantime.
  if (href !== pageHref(window.location) || !replacement || !current) {
    return false;
  }
  current.replaceWith(document.importNode(replacement, true));
  return true;
}

export function isPlainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function inBlog(url: URL): boolean {
  const { crBlog, crFeedPage } = document.body.dataset;
  const base = crBlog?.replace(/\/$/, "");
  return Boolean(crBlog) && (url.pathname === base || url.pathname.startsWith(`${base}/`) || url.pathname === crFeedPage);
}

// The page a link leads to if this module may open it, otherwise null.
export function swapTarget(link: HTMLAnchorElement): URL | null {
  if (link.hasAttribute("download") || (link.target && link.target !== "_self")) {
    return null;
  }
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) {
    return null;
  }
  // Header and footer lead to the pages beside the blog, such as an imprint, and back.
  const isSiteLink = link.closest(".cr-top, .cr-foot") !== null || link.hasAttribute("data-cr-nav");
  // A file (feed, audio, picture) is not a page.
  if ((!inBlog(url) && !isSiteLink) || /\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
    return null;
  }
  return url;
}

// While somebody previews the theme (`?theme=react`), links inside posts have
// to keep the parameter; the theme's own links already carry it.
function keepPreview(url: URL): void {
  const here = new URLSearchParams(window.location.search);
  for (const name of ["theme", "template_base_dir"]) {
    const value = here.get(name);
    if (value && !url.searchParams.has(name)) {
      url.searchParams.set(name, value);
    }
  }
}

function linkFrom(event: Event): HTMLAnchorElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
}

function onClick(event: MouseEvent): void {
  const link = linkFrom(event);
  if (!link || !isPlainClick(event)) {
    return;
  }
  const url = swapTarget(link);
  if (!url) {
    return;
  }
  keepPreview(url);
  if (pageHref(url) === pageHref(window.location) && url.hash) {
    // A jump within the page is the browser's own business. Back leads to where it started.
    scrollPositions.set(entryKey, window.scrollY);
    return;
  }
  event.preventDefault();
  void visit(url.href, { results: link.closest("[data-cr-results-link]") !== null });
}

function prefetch(event: Event): void {
  const link = linkFrom(event);
  const connection = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
  if (!link || connection?.saveData) {
    return;
  }
  const url = swapTarget(link);
  // What a site link in the header or footer does is up to the site, so it waits for the click.
  const isKnown = url && inBlog(url) && !link.closest(".cr-foot");
  if (!url || (!isKnown && !link.hasAttribute("data-cr-nav"))) {
    return;
  }
  keepPreview(url);
  const href = pageHref(url);
  if (href === pageHref(window.location)) {
    return;
  }
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(
    () => void fetchPage(href).catch(() => undefined),
    event.type === "touchstart" ? 0 : HOVER_DELAY_MS,
  );
}

let started = false;

export function startNavigation(pageHooks: PageHooks): void {
  hooks = pageHooks;
  if (started) {
    return;
  }
  started = true;
  rememberOwnAssets();
  shownHref = pageHref(window.location);
  const state = window.history.state as { key?: string } | null;
  if (state?.key) {
    entryKey = state.key;
  } else {
    window.history.replaceState({ key: entryKey }, "");
  }
  // The browser restores the position after a reload; from then on this module does.
  const takeOverScrolling = () => {
    window.history.scrollRestoration = "manual";
  };
  if (document.readyState === "complete") {
    takeOverScrolling();
  } else {
    window.addEventListener("load", () => window.setTimeout(takeOverScrolling), { once: true });
  }
  window.addEventListener("pagehide", () => {
    window.history.scrollRestoration = "auto";
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      takeOverScrolling();
    }
  });
  document.addEventListener("click", onClick);
  document.addEventListener("pointerover", prefetch, { passive: true });
  document.addEventListener("pointerout", () => window.clearTimeout(hoverTimer), { passive: true });
  document.addEventListener("touchstart", prefetch, { passive: true });
  window.addEventListener("popstate", (event) => {
    const url = new URL(window.location.href);
    const href = pageHref(url);
    const key = (event.state as { key?: string } | null)?.key;
    if (href === shownHref) {
      abandonVisit();
    }
    if (!key && href === shownHref) {
      // A new entry that the browser made for a jump within the page (`#comments`).
      entryKey = newEntryKey();
      window.history.replaceState({ key: entryKey }, "");
      return;
    }
    scrollPositions.set(entryKey, window.scrollY);
    const nextKey = key ?? newEntryKey();
    const top = scrollPositions.get(nextKey);
    if (top !== undefined) {
      url.hash = "";
    }
    const arrive = () => {
      entryKey = nextKey;
    };
    if (href === shownHref) {
      arrive();
      scrollToTarget(url.hash, top ?? 0);
      return;
    }
    void show(url, { restored: true }, arrive, top ?? 0).then((outcome) => {
      if (outcome === "failed" || outcome instanceof Redirect) {
        window.location.reload();
      }
    });
  });
}
