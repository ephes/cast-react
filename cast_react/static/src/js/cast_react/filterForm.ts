// Search and filters of the post list. Django renders the choices as links and
// the search as a plain form, so everything works without script. Here results
// come while somebody types, and only the results change, not the page. Every
// state has its own address (`?search=…&tag_facets=…`) that can be bookmarked.

import { abandonSearch, visit } from "./navigation";

const SEARCH_DELAY_MS = 400;
const FORM_SELECTOR = "form[data-cr-filters]";

let searchTimer: number | undefined;

export function filterHref(form: HTMLFormElement): string {
  const params = new URLSearchParams();
  for (const [name, value] of new FormData(form)) {
    if (typeof value === "string" && value.trim()) {
      params.append(name, value.trim());
    }
  }
  const query = params.toString();
  const path = new URL(form.action, window.location.href).pathname;
  return query ? `${path}?${query}` : path;
}

function filterForm(event: Event): HTMLFormElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLFormElement>(FORM_SELECTOR) : null;
}

function showResults(form: HTMLFormElement, replace = false): void {
  window.clearTimeout(searchTimer);
  const href = filterHref(form);
  if (new URL(href, window.location.href).href !== window.location.href) {
    // The form for a period has no search field.
    const search = form.querySelector('input[type="search"]') !== null;
    void visit(href, { results: true, search, replace });
  }
}

// The list of topics is long: typing shortens it. Hidden until this script runs.
function offerTagSearch(): void {
  for (const element of document.querySelectorAll<HTMLElement>("[data-cr-tag-find]")) {
    element.hidden = false;
  }
}

function topicLinks(field: HTMLInputElement): HTMLAnchorElement[] {
  return Array.from(field.closest("details")?.querySelectorAll<HTMLAnchorElement>("li a") ?? []);
}

function findTopic(field: HTMLInputElement): void {
  const wanted = field.value.trim().toLocaleLowerCase();
  for (const link of topicLinks(field)) {
    (link.parentElement as HTMLElement).hidden = !link.textContent.toLocaleLowerCase().includes(wanted);
  }
}

function isTagSearch(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.closest("[data-cr-tag-find]") !== null;
}

// Other results may belong to another search, for example after "Show everything
// again". The field somebody is typing in keeps what it says.
export function followResults(next: Document): void {
  const field = document.querySelector<HTMLInputElement>(`${FORM_SELECTOR} input[type="search"]`);
  const fresh = next.querySelector<HTMLInputElement>(`${FORM_SELECTOR} input[type="search"]`);
  if (field && fresh && field !== document.activeElement) {
    field.value = fresh.value;
  }
  const status = document.querySelector("[data-cr-status]");
  if (status) {
    // Screen readers announce the number of results.
    status.textContent = next.querySelector("[data-cr-status]")?.textContent ?? "";
  }
  offerTagSearch();
}

let started = false;

export function startFilterForm(): void {
  offerTagSearch();
  if (started) {
    return;
  }
  started = true;
  document.addEventListener("submit", (event) => {
    const form = filterForm(event);
    if (form) {
      event.preventDefault();
      showResults(form);
    }
  });
  document.addEventListener("input", (event) => {
    if (isTagSearch(event.target)) {
      findTopic(event.target);
      return;
    }
    const form = filterForm(event);
    const control = event.target as HTMLInputElement;
    if (form && control.type === "search") {
      window.clearTimeout(searchTimer);
      // An answer that is still on its way belongs to words that are gone.
      abandonSearch();
      // While somebody types, "back" should not step through every pause.
      const replace = new URLSearchParams(window.location.search).has("search");
      searchTimer = window.setTimeout(() => form.isConnected && showResults(form, replace), SEARCH_DELAY_MS);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && isTagSearch(event.target)) {
      event.preventDefault(); // Not a search for posts: open the first topic that fits.
      if (event.target.value.trim()) {
        topicLinks(event.target)
          .find((link) => !link.parentElement?.hidden)
          ?.click();
      }
    }
  });
  // Leaving through the history abandons a search that was still waiting.
  window.addEventListener("popstate", () => window.clearTimeout(searchTimer));
  document.addEventListener("cr:regions", (event) => followResults((event as CustomEvent<Document>).detail));
}
