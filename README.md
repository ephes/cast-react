# React Theme for Django-Cast

`cast-react` is a theme for [`django-cast`](https://github.com/ephes/django-cast).
Django renders every page completely; React adds the parts that move: the
player, the transcript, the comment form and the picture viewer. It is the
React counterpart of [`cast-vue`](https://github.com/ephes/cast-vue).

What you get:

- A look of its own, called Rondo. Every post has a disc of colour drawn from
  its data: for an episode the rings are its time and the colours its
  chapters, for a written post they are its date. See [Design](#design).
- Pages that are readable before any script runs, and without scripts: posts,
  search, filters, paging, transcripts, comments and the comment form are HTML
  from Django. The start script has about 9 kB (gzip). React loads only on
  pages that need it.
- A post list with search, category, topic and month filters and sort order,
  written as one sentence: "86 episodes in **all categories** about
  **all topics** from **all months**, **newest first**." Each bold part opens
  its choices with post counts. Filters live in the address
  (`?search=…&tag_facets=…`).
- A player in the middle of the disc. The needle runs along the chapters, the
  bar below shows the same colours unrolled, and there are buttons for −15 and
  +30 seconds, speed, mute and a link to the current moment (`?t=754`). Keys:
  `j`, `k`, `l` and `m`. The position is remembered.
- Chapters that play at a click, and a transcript that follows playback and
  can be searched. The transcript also has its own page.
- An episode keeps playing while you move through the site. It then sits as a
  small disc in a dock at the bottom of the window. The dock also appears on
  the page of the episode when the large player is scrolled out of view.
- Comments with replies. When a comment waits for approval, the form says so.
  django-cast reports this to staff with `is_moderated`, and to every
  commenter with `awaiting_approval` from the release after 0.2.70.
- Galleries of round previews that open into the whole picture.
- A **Subscribe** page with podcast apps, a copyable feed address for the
  recommended format, alternative audio formats and feeds for written posts.
  Written blogs call it **Feeds**.
- With django-cast 0.2.71 or newer and the newsletter turned on for the site,
  the subscribe page has a signup form, podcasts name the newsletter beside
  the podcast apps, and the newsletter's own pages use the theme's layout.
- Light and dark appearance, from 320 px phones to large screens, in English
  and German. Fonts and scripts are bundled, so pages load nothing from other
  sites.
- A choice of the site's installed themes in the **Appearance** menu.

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

### 4. Serve the first pictures from your site (optional)

A post shows its cover picture in the disc, or begins with a picture or a
video. When your media files are on another host, such as a CDN, the browser
needs a connection of its own for them, which takes about half a second on a
phone. From django-cast 0.2.71 on, these pictures can come from your site
instead. Include django-cast's addresses for them:

```python
urlpatterns = [
    ...
    path("page-pictures/", include("cast.picture_urls")),
    ...
    path("", include(wagtail_urls)),
]
```

The theme then uses them without further settings. django-cast's
documentation describes them under "First Pictures from the Site Itself". All
other pictures keep the address of your storage.

### End

That's it. The blog index and its posts are now rendered by the React theme.

## Appearance

Open **Appearance** (the half-filled circle at the top) and choose **Light**,
**Dark** or **System**. **System** is the default and follows your device as
it changes. When more than one theme is installed, the same menu has
**Site theme**.

`appearance.js` applies the saved choice before the page is drawn. It is a
file of its own, not an inline script, so a Content Security Policy with
`script-src 'self'` needs no hash or nonce for it. Light and Dark are shared
with cast-vue on the same origin, and changes sync across open tabs. Error
pages use the saved choice too.

## Design

The look is called Rondo, after the discs that Sonia and Robert Delaunay
painted.

- **Discs**: `cast_react/discs.py` draws them on the server as small SVGs
  without scripts. On an episode, time runs clockwise from twelve o'clock and
  from the outer ring inwards; one ring is about a quarter of an hour, and
  every chapter colours its stretch of the disc and of the seek bar. A
  written post has five rings: year, day of the month, weekday, hour and
  minute, with its date or its cover picture in the middle. While an episode
  plays, its disc turns under a needle that moves inwards ring by ring, and a
  click on a colour plays its chapter. The disc of a blog or podcast has one
  ring per year, and every month with new posts starts a new colour. The same
  data always gives the same disc.
- **Type**: [Imbue](https://fonts.google.com/specimen/Imbue) Black for titles
  and figures, [Besley](https://github.com/indestructible-type/Besley) for
  everything else, controls included.
- **Colour**: white and near-black for the page; seven hues in two shades,
  almost only on the discs. The dark appearance is aubergine with its own
  palette. Pictures always open on a dark ground.
- **Motion**: discs roll as you scroll, and the disc of a list rolls to its
  place on the page you open. With reduced motion turned on, nothing moves.
- **Shape**: whatever is a picture or a button is round. There are no cards,
  boxes or dividing lines; filters and subscribe links are sentences.

The colours and sizes are CSS custom properties at the top of
`cast_react/static/src/css/cast_react/rondo.css`.

### Fonts

Besley (upright and italic) and Imbue are bundled as WOFF2 files, Latin and
Latin Extended, about 130 kB together. Browsers fetch only what a page needs,
usually the two upright Latin files (49 kB). Both are licensed under the SIL
Open Font License 1.1; the licences are in `cast_react/static/src/fonts/` and
ship with the package.

Two things to check on your site:

- **Static files on another origin** (a CDN or a separate static host):
  browsers load fonts from another origin only with CORS. The static host must
  send `Access-Control-Allow-Origin` with your site's origin (or `*`) for the
  `.woff2` files. Without it the theme falls back to a system font.
- **Content Security Policy**: allow the origin of your static files in
  `script-src`, `style-src` and `font-src`. Discs and progress set custom
  properties in `style` attributes, so `style-src` also needs
  `'unsafe-inline'`.

## Languages

Pages follow Django's active language. The theme ships a German catalog
(`cast_react/locale/de/`), so a site with `LANGUAGE_CODE = "de"` shows the whole theme in German.
The texts are English and German; for other languages Django falls back to the
site's `LANGUAGE_CODE`, else to English. To change a text, override it in a
catalog under `LOCALE_PATHS`; most of the theme's texts have the message
context `cast-react`.

The scripts carry their English texts themselves. On pages in another language
`page.html` hands the translations over as JSON (`{% cast_react_texts %}`,
element `#cast-react-texts`).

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
form to the subscribe page (`cast_react_newsletter_form`) and a link to the
signup page beside the podcast apps. `cast/react/newsletter/base.html` extends
`page.html` for the newsletter pages and always sets `noindex`. With older
django-cast releases, or with the newsletter turned off, the theme shows none
of this; it imports django-cast's newsletter code only when it exists.

## How it plugs into django-cast

The theme is a set of templates in `cast_react/templates/cast/react/`, which
is how django-cast discovers themes. It needs no change to django-cast and no
Node.js service.

- `page.html` is the shell of every page: head, header, messages, main part,
  footer. `base.html` extends it, because django-cast and sites expect that
  name. A page without a `blog` in its context (the theme chooser, an imprint,
  an account page) uses the same shell with its `{% block content %}`. The
  `title` block takes plain text, and `css` and `javascript` can add site
  assets.
- `blog_list_of_posts.html` renders the list from the context of django-cast's
  blog page, `post.html` and `episode.html` one post. `post_body.html` is what
  the pages API returns as `html_overview` and `html_detail`.
- Audio data comes from django-cast's player payload
  (`cast.player.build_player_payload`: sources, chapters, lazy transcript URL)
  and is part of the page as JSON. django-cast's own player script is not
  loaded. This works with either value of `CAST_AUDIO_PLAYER`.
- `gallery.html` renders links to the large pictures, which the viewer opens.
- `feed_detail.html` is the subscribe page, `transcript.html` the page of a
  transcript, and `select_theme.html` renders the theme chooser.
- The error pages (`400.html` … `500.html`) load neither the bundle nor the
  database.

In the browser:

- `main.ts` is the entry and only loads `app.ts`, which runs on every page:
  appearance, popups, play buttons, filters and
  navigation. Links inside the blog, in the header and in the footer fetch the
  next page and exchange its body, so that audio keeps playing. If that fails,
  the browser follows the link. Other links outside the blog can opt in with
  `data-cr-nav`.
- `islands.tsx` has the React parts. An element with `data-cr-island` names
  the part (`player`, `transcript` or `comment-form`) that takes its place.
  The transcript loads when it is opened, the dock with the first playback and
  the picture viewer with the first click on a picture.
- The player uses the formats that the browser says it can play, in the order of
  the payload. If a file does not load, it goes on with the next one at the same
  moment. If a file breaks off in the middle, or no data arrives for 20 seconds,
  it shows a message; pressing play starts again with the first format, from
  where the sound stopped.

API endpoints used: the player transcript (`cast:api:audio_player_transcript`)
and the comment post URL (`comments-post-comment-ajax`).

A site that overrides templates of cast-react 0.0.13 has to look at them
again: `base.html` has no `reactjs-data` block and no
`#cast-react-configuration` element any more. Links of the site, such as an
imprint, go into the `site_links` block in the footer.

### Known limits

- Without JavaScript, audio, the comment form and the picture viewer fall back
  to what the browser offers: a plain audio element, no way to send a comment,
  and links to the pictures.
- For an episode that has never been saved, the player in a Wagtail preview
  has no transcript yet.
- django-cast's styleguide (`/cast/styleguide/`) has no React version.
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

Pages have to fit phones down to 320 px. With the example site running, open
`/ground-loop/`, an episode and `/cast/ground-loop/feed/` in Chrome's device
toolbar at 320 and 390 px wide; none may scroll sideways. In DevTools,
**Rendering** emulates `prefers-color-scheme: dark`,
`prefers-reduced-motion: reduce` and `forced-colors: active`.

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

`tests/test_browser.py` opens the theme in WebKit (the engine of Safari),
Firefox and Chromium at the width of a phone and of a desktop, and plays audio
files that are missing, damaged or break off, which takes about two minutes. A second test there fills a podcast with very long words and
fails if any text leaves the page or its box at 320, 390 or 768 px in WebKit or
Chromium. Install the browsers once, or the tests are skipped:

```shell
npx playwright-core install webkit firefox chromium
```

### Translations

Mark new texts with `{% translate %}` in templates and `t("…")` (`texts.ts`)
in the scripts, always with a literal text, and list those of the scripts in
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

This writes the `main` entry, the React part (`islands`), the fonts,
`appearance.js`, `icon.svg` and `manifest.json` to
`cast_react/static/cast_react/`. The stylesheet refers to
the fonts by relative address, so they load below any `STATIC_URL`. Commit those files with the source change,
so that the package and `collectstatic` contain the current bundle.

### Dependencies

Runtime: `react` and `react-dom`, nothing else. Navigation, the player, the
picture viewer and the styles are written for this theme, because each of them
is smaller than the library it would replace. The fonts are copied into the
source tree, not installed from npm. Development: Vite with the official React
plugin, TypeScript, Vitest and jsdom. Install with
`npm install --ignore-scripts`; no dependency needs an install script.

### Source layout

```text
cast_react/templates/cast/react/     Django templates (the theme contract)
cast_react/templatetags/             what the templates need from Python
cast_react/discs.py                  draws the discs
cast_react/static/src/js/cast_react/ scripts (TypeScript)
  main.ts                            entry of every page, loads app.ts
  app.ts                             what runs on every page
  islands.tsx                        entry of the React parts
  player/                            audio store, player, transcript, dock
  components/                        comment form, picture viewer, icons
cast_react/static/src/css/cast_react/ styles
cast_react/static/src/fonts/         Besley and Imbue (WOFF2) and their licences
cast_react/static/src/public/        copied as they are: appearance.js, icon.svg
cast_react/static/src/tests/         Vitest tests
cast_react/static/cast_react/        built bundle (committed)
example/                             example site and `seed_demo` command
tests/                               pytest tests of the templates
```
