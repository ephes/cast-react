# Changelog

## Unreleased

- German pages are German throughout: the theme ships a German catalog for its
  templates and for the React app, which receives its translations as JSON from
  `{% cast_react_texts %}` in `base.html`. English pages keep
  their texts, apart from the changes below. Sites with their own copy of
  `base.html` need to add the tag; tests that assert English theme texts on
  German pages need the German wording. `just messages` updates the catalog,
  `just check-messages` checks it.
- Error pages declare the active language in `<html lang>` instead of always
  `en`, and comment dates follow the language of the page instead of the
  browser's.
- The text field of a reply is labelled "Your reply" instead of "Reply". When
  the server cannot be reached or its answer cannot be read, the page says so
  instead of showing the browser's technical message.
- An episode no longer appears without its player and comments when neither a
  list nor the page itself had named its type (for example after a reload on
  another post, followed by Back). The app now asks the API for the type first
  instead of reading such a post as `cast.Post`. Comments written on such an
  episode were saved for the wrong object type.
- The post list has a play button for episodes whose audio is only in the
  episode's podcast audio field and not in the text
  (`cast_react_episode_audio`).
- The Twitter player card names the media type of its stream
  (`podcast_audio_mime_type`, django-cast 0.2.71 and newer) instead of always
  `audio/mp4`. Without a stream the page has no player card and no empty
  `og:audio`.
- Newsletter support for django-cast 0.2.71 and newer, when the site has the
  newsletter turned on. The subscribe page gets a **By email** section with
  django-cast's signup form, the listening links of a podcast (post list and
  episodes) get a **By email** link to the signup page (`newsletterUrl` in the
  `cast-react-subscribe` JSON), and `cast/react/newsletter/base.html` puts the
  signup, confirmation and unsubscribe pages into the theme's layout with
  `noindex`. With django-cast 0.2.70 and older nothing changes: the theme only
  imports the newsletter code when django-cast has it.
- Component tests for the listening links (`SubscribeLinks.tsx`) and for
  client-side links and prefetching (`navigation.tsx`).
- The comment form also reads django-cast's new `awaiting_approval` answer
  besides the staff-only `is_moderated`. With a django-cast release that
  sends it (after 0.2.70), every commenter whose comment is held sees "Your
  comment appears once it has been approved"; with 0.2.70 and older only staff
  get that notice. A held reply keeps its form open with the notice instead of
  closing without a word.
- The development lockfile only resolves Python 3.11.5 and newer
  (`[tool.uv] environments`). Below that, the resolver had pinned django-cast
  0.2.67 and Soup Sieve 2.10 with two known advisories; the lock now has
  django-cast 0.2.70 and Soup Sieve 4.1.3 only. The published
  `requires-python` stays `>=3.11`. With django-cast 0.2.70 a saved theme
  that no longer exists falls back to the blog or site default, and the
  footer's theme choice marks that default as selected.
- Tests for the gallery lightbox: reading pictures from gallery links, arrow
  keys and buttons with wrap-around, a single picture without navigation, and
  closing.

- The development lockfile now selects Django 5.2.20 on Python 3.11 and
  Django 6.1.4 on Python 3.12 and newer.

- Django-rendered pages show Django messages (for example "Password changed")
  above the content. Each message has a visible Done, Note, Warning or Error
  label, so its kind is clear without colour or JavaScript. Errors are
  announced as alerts. Sites can empty `{% block messages %}` in
  `cast/react/page.html` when a page shows messages itself.
- On phones the site name in the header wraps instead of being shortened to
  "Ground …" beside **Subscribe**. A name longer than 20 characters gets a row
  of its own on screens up to 384 px wide.
- With forced colours (Windows High Contrast) the header's **Subscribe** link
  keeps a frame, and a thicker one on the subscribe page itself.
- New look, called Studio, so that the theme no longer resembles cast-vue.
  Mona Sans is the only typeface, wide and heavy for headings. The show is a
  cobalt blue block that stays in view at the left on wide screens. Orange is
  reserved for playback. Buttons and filter choices are pills, and sections are
  tinted blocks with large corner radii instead of bordered cards.
- The post list is a track list. Each episode row starts with a round play
  button, written posts with a text icon. The row of the episode in the player
  is highlighted and says **Loading**, **Playing** or **Paused**. The duration
  moved from the play button to the line with the date, and the play button's
  accessible name is now "Play", "Pause" or "Continue" followed by the episode
  title. **Read more** lost its arrow.
- On large screens search and filters are a third column that is always open.
  On medium screens they sit above the list behind the **Filters** button.
- The player is a dark deck with the episode cover, in light and dark
  appearance. Without the title line it still shows the current chapter. The
  mini player is a floating dock; its position slider comes after its buttons.
- On wide screens, where the show block stays in view, it scrolls inside
  itself when it does not fit the window. It is then a keyboard tab stop.
- The subscribe page, transcript page, theme chooser, static pages, error pages
  and footer use the same look.
- Mona Sans is bundled (variable WOFF2, upright and italic, SIL Open Font
  License 1.1). The pages load no fonts from other sites. Sites with static
  files on another origin need CORS for the font files, and a Content Security
  Policy needs the static origin in `font-src`. See **Fonts** in the README.
- Fix a gap below the teaser of episodes in the post list, left by the empty
  audio block.
- `seed_demo` gives the demo podcast square artwork, so the example shows a
  show cover.

## 0.0.13 (2026-11-30)

- Offer podcast RSS and Atom formats only when they cover the entire public
  podcast feed catalogue. Recommend M4A when complete and keep written feeds
  available for mixed-format catalogues.
- Use django-cast's page size even when assembling a page from several capped
  API requests, so pagination links work on reload.
- Respect Wagtail's trailing-slash setting in React links and recognise both
  slash variants in the router.
- Discard pending search and filter changes immediately when clearing filters.
- Make comment and reply text read-only while sending.
- Keep demo reseeding scoped to the target site's marked podcast, prepare media
  before replacement, and roll back the database on failure.
- Keep the example media server inside the resolved media root.

## 0.0.12

- The post list has its own podcast-app layout, so it no longer looks like
  cast-vue: on wide screens the left column shows the show (cover art, title,
  description, podcast apps, follow links) above search and filters, and the
  episodes are cards on the right, visible without scrolling. Phones get a
  compact show header with the cover beside the title.
- Follow links (Mastodon, LinkedIn, ...) now appear right below the podcast
  apps and in a **Follow the show** section on the subscribe page (**Follow**
  on a written blog's feeds page), not only in the footer.
- The subscription data includes the podcast cover (`coverUrl`).

## 0.0.11

- The subscribe page recommends the M4A (AAC) feed instead of MP3: AAC sounds
  better at the same size and every common podcast app plays it. The page
  recommends the format that the most live, public episodes have, so new
  subscribers get the whole back catalogue; among equally complete formats it
  prefers M4A, then MP3, OGA, Opus. A podcast with MP3 for every episode and
  M4A for only some still recommends MP3. The podcast RSS URL in the app
  configuration follows the same choice.

## 0.0.10

- The header Appearance menu offers Light, Dark and System on React and
  Django-rendered pages. It shows the current choice and supports keyboard and
  touch navigation.
- React and Vue share saved appearance on the same origin. Changes sync
  across tabs running the theme bundle. Error pages apply the saved choice on
  their next load. Selecting any option in the React theme clears legacy
  settings from both themes.
- The inline appearance script uses Django's CSP nonce when available, even
  when it is the first script to use the nonce.

## 0.0.9

- The Month, Order, and Site theme menus open on solid backgrounds that match
  light or dark appearance in supported browsers. A checkmark shows the current
  selection, and long month lists scroll within the menu.
- The expanded tag and category lists have a visible border and a solid background.

## 0.0.8

- Podcasts have a visible Subscribe link in the header and podcast app links
  (Apple Podcasts, Overcast, Pocket Casts, Spotify, YouTube, More options) on
  the post list and episode pages. Written blogs have a Feeds link in the header.
- The feed page is a subscribe page: app buttons, the recommended MP3 feed
  address with a copy button, the other formats, and the blog feeds. RSS and
  Atom links work without JavaScript.
- The footer shows configured follow links. Mastodon links support profile verification.
- Blogs with Wagtail view restrictions hide feed and podcast app links.
- A template's custom `data-feed-url` takes precedence in the React header and footer.

## 0.0.7

- Dropdown arrows match the field text in light and dark mode and stay on the
  right with space reserved for them in either text direction. List boxes and
  multi-selects keep their native appearance.
- The Site theme menu lines up with the header and sits below the site name on
  phones. It shows the active theme choice on Django-rendered pages and is
  hidden on the full theme chooser.
- Search, filters, pagination and theme chooser buttons have more room on narrow screens.

## 0.0.6

- Every list row has a Read more link to the full post.
- List rows discard detail blocks if the API includes them in the overview.

## 0.0.5

- Tags and categories show the 10 most-used choices and open a searchable
  alphabetical index with counts when there are more. Search equates Greek
  sigma forms, and focus follows the selected choice when the index disappears.
- Custom date ranges fold away below the month menu.
- List rows skip the side thumbnail when the teaser already has an image,
  including an image inside a picture element.
- Phone headers keep appearance and feed controls beside the title and put
  navigation links, including custom navigation lists, on one scrolling line below.
- Custom header navigation supports nested links. Printouts of React pages
  hide the feed and appearance controls.
- Feed, transcript, theme chooser and other server pages use a wider,
  centered content column.
- The demo archive spans over six years and has about 110 tags.

## 0.0.4

- Categories and tags are ordered by post count and show the 12 most common
  choices to start. The expansion toggle appears only when it can reveal more
  choices. If filtering removes a focused toggle, focus returns to search.
  Selected filters stay visible, and clearing a filter keeps focus on its
  button. Months are grouped newest first by Gregorian year, with
  localized month names and a fallback for invalid page languages.
- The filter sidebar scrolls with the page. Month, date range and sort fields
  share the same styling in light and dark mode.
- Feed and transcript pages, the theme chooser and other Django-rendered
  pages use the React theme's header, styles and saved appearance choice.
  The theme assets stay loaded when a page overrides `css` or `javascript`.
- The example podcast includes a multi-year archive with about 40 tags for
  trying the filters.

## 0.0.3

- Pages that extend the theme's base without a blog (django-cast's theme
  chooser page, a site's own pages such as an imprint or account pages) render
  as a plain page with their `content` block instead of failing.
- The `title` block of `cast/react/base.html` now holds only the title text,
  inside `<title>`, as in django-cast's other themes. A template that
  overrides it with its own `<title>` element must drop that element.

## 0.0.2

- The list follows the site's `WAGTAILAPI_LIMIT_MAX`: with a cap below
  django-cast's page size it shows fewer posts per page instead of failing to
  load, and without a cap it shows the full page size.
- A Wagtail preview of an episode that has never been saved shows its player
  (without transcript, which needs a saved post).
- Installation from a git tag documented; the package is not on PyPI.

## 0.0.1

First version of the React theme for django-cast.

- Single-page post list and post page on top of the django-cast API, with
  client-side navigation and crossfades where the browser supports view
  transitions.
- Search, category, tag and month filters, a date range and the sort order,
  all kept in the address so a filtered list can be shared.
- A small audio player written for this theme: chapters on the seek bar,
  chapter list, transcript with search and follow-along, playback speed,
  resume, links that start at a given time, and a mini player that keeps an
  episode playing while you browse.
- Comments with replies, gallery lightbox, light and dark appearance, theme
  chooser.
- Post previews in the Wagtail admin show the draft.
- Needs django-cast 0.2.62 or newer.
