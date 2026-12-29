# Changelog

## Unreleased

- Django now renders every page completely, and React only adds the player, the
  transcript, the comment form and the picture viewer. Before, the server sent
  an almost empty page that the browser had to build. Posts, filters, paging
  and comments are now readable without JavaScript and for every search
  engine. django-cast needs no change for this.
- New look, called Rondo. Every post has a disc of colour drawn from its data:
  the chapters of an episode, or the date of a written post. Titles use Imbue
  Black and everything else Besley, both bundled (SIL Open Font License 1.1).
  Filters and subscribe links are sentences. The dark appearance has its own
  palette. See **Design** in the README.
- After sending a comment the page goes to it. Before, it often appeared above
  the window, and nothing said that it had arrived.
- A comment that somebody was still writing is there again after a look at
  another page and back. Before, its words were gone.
- Embedded videos and pages keep the shape their embed code names. Before,
  every one was 150 pixels high. A video holds its room before it has loaded.
- After choosing a topic with its search field and Enter, the keyboard stays at
  the topics. Before, it started again at the top of the page.
- A click on a line of the transcript marks that line at once. Before, the
  line above was marked for up to a second.
- Error pages no longer move sideways on phones, and long names in the top line
  of a list are hyphenated instead of broken anywhere.
- The player sits in the middle of the disc. The needle and the bar show the
  chapters in the colours of the disc. Chapters, the colours of the disc and
  transcript times play at a click. The dock names the current chapter and
  keeps an episode playing while you move through the site.
- The menus for topics and months work in Safari, where they closed as soon as
  one pressed a choice. The keys of the player work there after a click, too.
- Clearing the search field while its results are still loading keeps the whole
  list. Before, a slow answer brought the cleared search back.
- The title in the dock leads back to the episode without ending the sound, also
  from a page beside the blog, such as an imprint.
- A very long word no longer sticks out of the page or gets cut off: in the
  name of a site, a guest, a speaker, a category or a topic, in a chapter and
  below a picture. A long name of a site stops before the appearance button.
  On phones, answers from the fifth level on move no further in.
- The picture viewer starts at its close button, a download of an Opus file is
  called "Opus", and the header no longer links the blog it belongs to.
- A cover picture whose file is broken no longer takes down a list; its post
  shows the day instead.
- Pictures, videos and embedded pages inside a text load when they come near
  the screen, and pictures name the width they really have. Before, all of them
  competed with the picture in the disc for the connection. That picture has a
  smaller version for phones.
- The cover of a post, the picture its text begins with and the posters of its
  videos can come from the site itself instead of a CDN, which saves a phone
  about half a second. This needs django-cast 0.2.71 and its `cast.picture_urls`
  (see the README). They are also compressed more, and posters are small.
- Screen readers find their way in every post: heading levels in the text
  follow each other, links around a picture and embedded frames have a name,
  and empty headings and links are gone. What a post shows stays the same.
- An episode plays on when the header or the footer leads to a page beside the
  blog, such as an imprint, and back.
- After a jump in a running episode, Safari shows the pause sign again as soon
  as the sound goes on.
- When an audio file is missing, damaged or cannot be reached, the player goes
  on with the next format of the episode at the same moment. Only when none
  works it says so, and the play button tries them all again. Before, it gave
  up after the first file.
- When a file breaks off in the middle, the player says so and the play button
  goes on from there. Before, Chrome showed a pause and Safari kept loading or
  took it for the end of the episode and forgot the moment.
- The cover picture of a post appears in its disc. An episode names the people
  who speak, and links its topics and files.
- The entry script holds no code that another script imports. With Django's
  hashed static files it has two addresses and would run twice, with two
  player states.
- Pages load `appearance.js` instead of an inline script, so a Content Security
  Policy needs no hash or nonce for the theme. The theme has an icon
  (`icon.svg`) of its own.
- Django messages (for example "Password changed") appear on every page of the
  theme, each with a visible Done, Note, Warning or Error label.
- Error pages use the new look, declare the active language in `<html lang>`
  and need neither the bundle nor the database.
- **Sites that override templates** of this theme need to adapt them:
  `base.html` no longer has the `reactjs-data` block or the
  `#cast-react-configuration` element, `page.html` is the shell of every page,
  and the CSS classes and custom properties of the Studio look are gone. The
  footer has a new block `site_links` for links such as an imprint. The block
  `detail_link` of `post_body.html` is gone, and so are the includes
  `_appearance_head.html`, `_appearance_icon.html`, `_appearance_option.html`
  and `_subscribe_icon.html`.
- German pages are German throughout: the theme ships a German catalog for its
  templates and scripts. Tests that assert English theme texts on German pages
  need the German wording. `just messages` updates the catalog,
  `just check-messages` checks it.
- The text field of a reply is labelled "Your reply" instead of "Reply". When
  the server cannot be reached or its answer cannot be read, the page says so
  instead of showing the browser's technical message.
- The Twitter player card names the media type of its stream
  (`podcast_audio_mime_type`, django-cast 0.2.71 and newer) instead of always
  `audio/mp4`. Without a stream the page has no player card and no empty
  `og:audio`.
- Newsletter support for django-cast 0.2.71 and newer, when the site has the
  newsletter turned on: a signup form on the subscribe page, a link beside the
  podcast apps, and the signup, confirmation and unsubscribe pages in the
  theme's layout with `noindex`. With older versions nothing changes.
- The comment form also reads django-cast's new `awaiting_approval` answer
  besides the staff-only `is_moderated`. With a django-cast release that
  sends it (after 0.2.70), every commenter whose comment is held sees "Your
  comment appears once it has been approved"; with 0.2.70 and older only staff
  get that notice. A held reply keeps its form open with the notice instead of
  closing without a word.
- The development lockfile only resolves Python 3.11.5 and newer
  (`[tool.uv] environments`). Below that, the resolver had pinned django-cast
  0.2.67 and Soup Sieve 2.10 with two known advisories; the lock now has
  django-cast 0.2.70 and Soup Sieve 4.1.6 only. The published
  `requires-python` stays `>=3.11`. With django-cast 0.2.70 a saved theme
  that no longer exists falls back to the blog or site default, and the
  theme choice marks that default as selected.
- The development lockfile now selects Django 5.2.20 on Python 3.11 and
  Django 6.1.4 on Python 3.12 and newer.
- Updated dependencies in the development lockfile.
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
