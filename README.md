# React Theme for Django-Cast

`cast-react` is a theme for [`django-cast`](https://github.com/ephes/django-cast)
with a small React application for the post list and posts. Django serves the
page shell and the django-cast API, and renders the feed and transcript pages.
It is the React counterpart of [`cast-vue`](https://github.com/ephes/cast-vue).

What you get:

- A look of its own, called Studio: one typeface (Mona Sans, wide and heavy
  for headings), a cobalt blue block for the show, an orange play button and
  large rounded shapes. See [Design](#design).
- A podcast-app layout: the show (cover art, title, description, podcast app
  buttons and **Follow** links such as Mastodon and LinkedIn) is a blue block
  that stays in view at the left on wide screens. The episodes are a track
  list beside it; every episode row starts with a round play button and every
  written post with a text icon. Search and filters form a third column on
  large screens and fold behind a **Filters** button on smaller ones. Phones
  show the block on top, with the cover beside the title.
- Post list with search, category, tag and month filters, a date range, sort
  order and paging. Filters live in the address (`?search=…&tag_facets=…`).
  Categories and tags show the 10 most common choices, plus the selected or
  focused choice. **All N tags** or **All N categories** opens a compact
  alphabetical index with post counts beneath those choices. Type in the
  index field to find a name regardless of case, accents or Greek sigma form.
  Press Escape in the field to clear it. If selecting a choice removes the
  index, focus moves to that choice in the top row. The month menu lists post
  counts by Gregorian year, newest first, with localized month names.
  **Custom date range** folds away the From and Until fields and opens when
  a range is set. **Clear search and filters** also discards search text and
  filter changes that are still waiting to be applied.
- Each list row shows the post's overview with a **Read more** link. The row
  of the episode in the player is highlighted and says **Loading**,
  **Playing** or **Paused**. Post and episode pages show the overview and
  detail, with comments (including replies) and a lightbox for galleries. Comment and reply text stays read-only while
  the form is sending. When the server reports that a comment or reply waits
  for approval, its form says that it appears once approved and a reply form
  stays open. django-cast reports this to staff with `is_moderated`, and to
  every commenter with `awaiting_approval` from the release after 0.2.70.
- Podcasts have a **Subscribe** link in the header and listening links on the
  post list and on episodes. The subscribe page has podcast apps, a copyable
  RSS URL for the recommended format, alternative audio formats, and RSS and Atom feeds for written
  posts. Configured follow links (Mastodon, LinkedIn, GitHub, Bluesky, e-mail)
  appear below the podcast apps on the post list, in a **Follow the show**
  section on the subscribe page and in the footer. Written blogs use **Feeds**
  and show the same follow links (the feeds page section is called **Follow**).
- With django-cast 0.2.71 or newer and the newsletter turned on for the site,
  the subscribe page has a **By email** section with the signup form, podcasts
  get a **By email** link beside the podcast apps, and the newsletter's
  signup, confirmation and unsubscribe pages use the theme's page layout.
- An audio player made for this theme: the seek bar is divided into chapters,
  with a chapter list, a transcript you can search and that follows playback,
  playback speed, resume, and links that start at a given time (`?t=754`).
  The player shows the episode cover. An episode keeps playing in a mini
  player, a dock at the bottom of the window, while you move through the site.
- Light and dark appearance, from phone to large desktop, without a CSS
  framework or UI kit. The one web font is bundled, so pages load nothing
  from other sites.
- The **Site theme** menu in the footer switches between installed themes on
  both React and Django-rendered pages when more than one theme is available.
  On Django-rendered pages it reflects the active theme choice, including on
  pages that always use the React layout. The full theme chooser has its own
  list of themes.
- The Month, Order, and Site theme menus open on solid surfaces that match the
  reader's appearance setting in browsers that support customizable selects.
  Older browsers use their built-in menus.

## Installation

### 1. Install the theme

`cast-react` is not on PyPI yet. Install a tagged version from GitHub:

```shell
pip install "cast-react @ git+https://github.com/ephes/cast-react.git@v0.0.13"
```

`cast-react` needs `django-cast` 0.2.62 or newer (it uses django-cast's player
payload, transcript endpoint and social meta include).

### 2. Add entries to INSTALLED_APPS

Add `django_vite` (already part of `CAST_APPS`) and
`cast_react.apps.CastReactConfig` to `INSTALLED_APPS`, and tell django-vite
where the theme's bundle is:

```python
from pathlib import Path

import cast_react

INSTALLED_APPS = [
    ...
    "django_vite",
    "cast_react.apps.CastReactConfig",
    ...
]

DJANGO_VITE = {
    ...
    "cast_react": {
        "dev_mode": False,  # True only while running the Vite dev server
        "static_url_prefix": "cast_react/",  # really important for production!
        "manifest_path": Path(cast_react.__file__).parent / "static" / "cast_react" / "manifest.json",
    },
}

# Optional: the name shown in django-cast's theme chooser (default: "react").
CAST_CUSTOM_THEMES = [("react", "React")]
```

The built bundle ships inside the package, so `collectstatic` picks it up and
no Node.js is needed on the server.

### 3. Set the theme in Wagtail admin

Set the theme to `react` in the Wagtail admin, for the complete site
(`Settings > Template base directory`) or for one blog or podcast.

### End

That's it. The blog index and its posts are now rendered by the React theme.

## Appearance

Open **Appearance** at the end of the header and choose **Light**, **Dark** or
**System**. The header icon shows the current choice. **System** is the
default and follows your device's appearance as it changes.

Use the arrow keys to move through the menu, Enter or Space to choose, and
Escape to close it. The menu works in the React app and on Django-rendered
pages. Pages apply the saved choice before loading styles. Light and Dark
are shared with cast-vue on the same origin, and appearance changes sync
across open tabs running the theme bundle. Error pages pick up the saved choice
on their next load. Choosing any option in the React theme clears both themes'
legacy settings. Choosing System also clears the shared setting.

With Django 6's CSP middleware and `django.template.context_processors.csp`,
the inline appearance script renders the request's nonce. Add `CSP.NONCE` to
`script-src` in `SECURE_CSP` to include the same nonce in the response policy.

## Design

The theme's look is called Studio. Its parts:

- **Type**: [Mona Sans](https://github.com/github/mona-sans) for everything.
  Headings are wide and heavy, text is regular width. Time codes in the player,
  chapters and transcripts use figures of equal width.
- **Colour**: cobalt blue (`#2438e6`) for the show block, links and primary
  buttons. Orange (`#f2560f`, `#ff7a3d` in dark appearance) only for playback:
  play buttons, progress and the current chapter or transcript line. The player
  is dark navy in both appearances. Surfaces are white or tinted blue-grey in
  light appearance and blue-black in dark appearance.
- **Shape**: round play buttons, pill-shaped buttons and filter choices, and
  blocks with large corner radii (14 to 24 px). Sections are set apart by
  tinted blocks, not by lines or shadows.

The colours and sizes are CSS custom properties (`--cr-*`) at the top of
`cast_react/static/src/css/cast_react/shared.css`.

### Fonts

Mona Sans is bundled as four variable WOFF2 files (upright and italic, Latin
and Latin Extended, about 270 kB together). Browsers fetch only the files a
page needs, usually the upright Latin one (98 kB). The files are served with
the theme's other static files. Text shows in a system font with matching
metrics until the font has loaded.

The font is licensed under the SIL Open Font License 1.1. The licence is in
`cast_react/static/src/fonts/mona-sans/LICENSE` and ships with the package.

Two things to check on your site:

- **Static files on another origin** (a CDN or a separate static host):
  browsers load fonts from another origin only with CORS. The static host must
  send `Access-Control-Allow-Origin` with your site's origin (or `*`) for the
  `.woff2` files. Without it the theme falls back to the system font.
- **Content Security Policy**: allow the origin of your static files in
  `font-src`, for example `"font-src": [CSP.SELF]` in `SECURE_CSP` when Django
  serves the static files. A policy with `default-src 'self'` and no
  `font-src` already covers that case.

## Languages

Pages follow Django's active language. The theme ships a German catalog
(`cast_react/locale/de/`), so a site with `LANGUAGE_CODE = "de"` shows the whole theme in German.
The texts are English and German; for other languages Django falls back to the
site's `LANGUAGE_CODE`, else to English. To change a text, override it in a
catalog under `LOCALE_PATHS`; the texts of the React app have the message
context `cast-react`.

The React app carries its English texts itself. On pages in another language
`base.html` hands the translations over as JSON (`{% cast_react_texts %}`, element
`#cast-react-texts`). A site with its own copy of `base.html` needs that tag too.

## Subscription and follow links

Use django-cast's `CAST_FOLLOW_LINKS` to set `apple_podcasts`, `spotify`, and
`youtube` for podcast apps, and `mastodon`, `linkedin`, `github`, `bluesky`,
and `email` for footer links. Set `email` to a `mailto:` URL or use the blog's
contact email. Mastodon links include `rel="me"`. An Apple Podcasts URL
whose path contains `/id<digits>` also supplies links for Overcast, Pocket
Casts, and Castro. Django-Cast supplies the feed URLs. The React theme
links to a podcast RSS or Atom format only when every live, public episode
included in the podcast feed has a file in that format. It recommends the
first complete format in the order M4A, MP3, OGA, Opus. When none is complete,
the subscribe page still shows the written blog feeds and any configured
podcast app links. To add a Podlove subscribe button, override the `podlove_subscribe_button` block in
`cast/react/feed_detail.html`.

The newsletter needs django-cast 0.2.71 or newer and is turned on per site in
django-cast's newsletter settings. The theme then adds django-cast's signup
form as a **By email** section on the subscribe page (`cast_react_newsletter_form`,
before the follow links) and a **By email** link to the signup page on the post
list and on episodes of a podcast. `cast/react/newsletter/base.html` extends
`page.html` for the newsletter pages and always sets `noindex`. With older
django-cast releases, or with the newsletter turned off, the theme shows none
of this; it imports django-cast's newsletter code only when it exists.

## How it plugs into django-cast

The theme is a set of templates in `cast_react/templates/cast/react/`, which
is how django-cast discovers themes.

- `base.html` loads the bundle through django-vite and passes the blog's
  settings to the app as `data-` attributes of one element
  (`#cast-react-configuration`): blog URL and id, slash setting, page size,
  the API cap (`WAGTAILAPI_LIMIT_MAX`), the API URLs and the CSRF token. The
  router accepts both trailing-slash variants and builds links that follow
  Wagtail's URLs. `blog_list_of_posts.html`, `post.html` and `episode.html`
  add the route (`PostList` or `PostDetail`), the post slug and the page type,
  and set title, description, canonical URL and social meta tags on the server.
  The `cast-react-subscribe` JSON script supplies feed, podcast app, follow
  and newsletter (`newsletterUrl`) links. For the React header and footer, a non-empty `data-feed-url` in the
  `reactjs-data` block takes precedence over the JSON feed page URL.
- `post_body.html` is what the pages API returns as `html_overview` and
  `html_detail`. The app shows that HTML and reads date and author from the
  `data-` attributes the template adds.
- `audio.html` renders django-cast's player payload (sources, chapters, lazy
  transcript URL) with the `cast_custom_player` tag. The app reads the JSON and
  shows its own player; django-cast's player script is not loaded. This works
  with either value of `CAST_AUDIO_PLAYER`.
- `gallery.html` renders plain links to the large pictures, which the app
  opens in a lightbox.
- `page.html` provides the header, prose layout and a small `page.ts` Vite
  entry for Django-rendered pages. It shares styles and the saved appearance
  choice with the app. On phones, header links in custom `<ul>` lists scroll
  horizontally in a single row, and the site name wraps instead of being cut
  off. A site name longer than 20 characters gets a row of its own on screens
  up to 384 px wide, with Subscribe and Appearance below it. The layout shows
  Django messages above the page content, each with a visible label (Done,
  Note, Warning or Error) so that the kind of message does not depend on
  colour. Errors use `role="alert"`, the others `role="status"`. Message text
  is escaped. A page that shows messages itself can empty
  `{% block messages %}`. `feed_detail.html` shows listening services and copyable feed links,
  `transcript.html` renders the full transcript, and `select_theme.html`
  renders the theme chooser partial for htmx.
- A page that extends `cast/react/base.html` without a `blog` in its context
  (django-cast's theme chooser, an imprint or an account page) uses this
  layout with its `{% block content %}`. The `title` block takes plain text,
  and `css` and `javascript` can add site assets. The theme's Vite entry
  loads independently of those blocks.
- The error pages (`400.html` … `500.html`) use the saved appearance and
  render without loading the theme bundle.

API endpoints used: the Wagtail pages API (`cast:api:wagtail:pages:listing`,
with `use_post_filter=true` and `render_for_feed=false`), facet counts
(`cast:api:facet-counts-detail`), the player transcript
(`cast:api:audio_player_transcript`), the theme list and update endpoints, and
the comment post URL (`comments-post-comment-ajax`).

The list uses django-cast's page size for both navigation and direct loads.
If Wagtail caps API requests below that size, React assembles the page from
several smaller requests. Set `WAGTAILAPI_LIMIT_MAX` to `None` or `0` to lift
the cap.

A post opened without its type being known (not listed before, and not the post
the page was loaded for) takes one more request: the app first asks for the page
type, since the API returns an episode's player and comments only for
`cast.Episode`.

### Known limits

- Posts are rendered in the browser. Without JavaScript the page shows the
  blog title and a link to the feed; search engines that do not run
  JavaScript see title, description and social meta tags only.
- A post preview in the Wagtail admin shows the draft's body and player, but
  no comments. For an episode that has never been saved, the player has no
  transcript yet.
- Addresses directly below the blog (`<blog>/<slug>/`) are treated as posts.
- django-cast's styleguide (`/cast/styleguide/`) has no React version.
- Django messages (for example "Password changed") appear only on
  Django-rendered pages. A blog page rendered by the React app leaves them
  waiting for the next Django-rendered page.
- The interface texts exist in English and German.

## Development

You need Python 3.11.5+ (the development lockfile only covers that range; the
package itself supports 3.11+), [uv](https://docs.astral.sh/uv/), Node.js (22.22.2+,
24.15+ or 26+, as required by the test tooling) and
[just](https://just.systems/). `ffmpeg` is needed once to render the example
audio.

```shell
just install        # Python and JavaScript dependencies
just example-seed   # example database with a synthetic podcast
just js-build       # build the bundle
just example-run    # http://localhost:8000/ground-loop/
```

django-vite reads the manifest when Django starts, so restart `example-run`
after `just js-build`.

The demo includes about 110 tags, three categories and over six years of
monthly archive posts. The recent podcast episodes include transcripts, and
the podcast has square artwork, which the theme shows as the show cover.
`just example-seed` prepares the demo media before replacing the marked demo
podcast on the default Wagtail site (or the first site if there is no default).
The database replacement rolls back if seeding fails. If that site's
`ground-loop` slug is already used by an unmarked page, including a demo from
before tracking was added, the command stops. To keep that page and seed a new
demo, rename the existing page in Wagtail first. The local example media server
serves files whose resolved paths are inside `MEDIA_ROOT`.

### Checking narrow screens and forced colours

The header has to fit phones down to 320 px. With the example site running,
open `/ground-loop/` (React app) and `/cast/ground-loop/feed/` (Django layout)
in Chrome's device toolbar at 320 and 390 px wide. In DevTools, **Rendering**
emulates `prefers-color-scheme: dark` and `forced-colors: active`; check both
schemes with forced colours on. At 320 px "Ground Loop" takes two lines beside
**Subscribe**; at 390 px the header is one line. Neither width may scroll
sideways. To see a long site name, rename the demo podcast in Wagtail
(`/cms/`) to something over 20 characters: on 320 px it then takes the first
row and the buttons move below it.

### Vite development server

For hot reloading run the Vite dev server and start the example site in dev
mode, in two terminals:

```shell
just js-dev
CAST_REACT_VITE_DEV_MODE=1 just example-run
```

### Tests and checks

```shell
just check          # everything below
just lint           # ruff
just js-typecheck   # tsc
just check-messages # German catalog is up to date (GNU gettext)
just js-test        # vitest
just test           # pytest
```

### Translations

Mark new texts with `{% translate %}` in templates and `t("…")` (`texts.ts`)
in the app, always with a literal text, and list the app's texts in
`cast_react/texts.py`. Then update and compile the German catalog; it needs
[GNU gettext](https://www.gnu.org/software/gettext/). Commit `django.po` and
`django.mo` together.

```shell
just messages        # update django.po, then fill in the empty translations and run it again
just check-messages  # fail if the committed catalog is stale
```

### Build

```shell
just js-build
```

This writes the `main` and `page` entries, shared assets, the fonts and
`manifest.json` to `cast_react/static/cast_react/`. The stylesheet refers to
the fonts by relative address, so they load below any `STATIC_URL`. Commit those files with the source change,
so that the package and `collectstatic` contain the current bundle.

### Dependencies

Runtime: `react` and `react-dom`, nothing else. Routing (two routes), data
fetching, the player, the lightbox and the styles are written for this theme,
because each of them is smaller than the library it would replace.
The Mona Sans font files are copied into the source tree, not installed from
npm. Development: Vite with the official React plugin, TypeScript, Vitest and
jsdom. Install with `npm install --ignore-scripts`; no dependency needs an
install script.

### Source layout

```text
cast_react/templates/cast/react/     Django templates (the theme contract)
cast_react/static/src/js/cast_react/ React app (TypeScript)
  player/                            audio store, player, chapters, transcript, mini player
  components/                        pages, filters, comments, lightbox, header
cast_react/static/src/css/cast_react/ styles
cast_react/static/src/fonts/         Mona Sans (variable WOFF2) and its licence
cast_react/static/src/tests/         Vitest tests
cast_react/static/cast_react/        built bundle (committed)
example/                             example site and `seed_demo` command
tests/                               pytest tests of the templates and the API contract
```
