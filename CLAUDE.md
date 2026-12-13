# Clear LinkedIn Posts — Claude Instructions

A Chrome Manifest V3 extension for deleting the posts on a LinkedIn company page the signed-in
account manages, from the page's admin list of published posts on www.linkedin.com. Built on the
shape of [ClearRedditPosts](https://github.com/jmgibson1976/ClearRedditPosts) and
[ClearThreadsPosts](https://github.com/jmgibson1976/ClearThreadsPosts); keep them alike and carry
fixes across.

**Status: the delete is built (0.2.0) from a recorder report of one delete done by hand on the live
Published list (2026-12-12). Its first live run (2026-12-12) deleted 67 posts and ended on its own.** Every selector and label
in `linkedin.js` comes from that report, never from guesses; a change to them needs a new report.

## Architecture

```
manifest.json              Chrome MV3 manifest (www.linkedin.com only)
background.js              Service worker: toggles the side panel, per window
linkedin.js                Adapter: pageId, pageName, getPosts, deletePost, preview, loadMore; shadow-DOM helpers
recorder.js                createRecorder(): watches a delete done by hand, never clicks
content.js                 createClearer() delete loop + message wiring (start, stop, status, record…)
sidepanel.html / .js       Side panel: names the page, two-click Start, Stop, preview; recorder under troubleshooting
logger.js                  log()/warn() with the [ClearLinkedIn] prefix
tests/                     Jest + jsdom
```

## Rules

- **The only list is `/company/<page>/admin/page-posts/published/`.** Page ads and every other
  page are refused, in the page and in the panel.
- **What the recording showed** (the header of `linkedin.js` lists it): cards are the children of
  `div.scaffold-finite-scroll__content`; a post card holds one `[data-urn]`; the menu button is the
  `button.artdeco-dropdown__trigger` with an `overflow-web-ios-medium` icon in the card's
  `.org-update-posted-by-selector` row, and its `id` is the same on every card, so it is never
  selected by id (nor are the generated `ember…` ids); the items are mounted on open; the confirm
  is `[data-test-dialog-primary-btn]` reading "Delete" in a `role="alertdialog"`; a deleted card
  leaves the page; the success notice lingers, so it proves nothing.
- **A post is the page's own** only when its card holds exactly one post urn and exactly one author
  link, to `/company/<name>`, whose text is, or starts with, the page name in the tab title ("<name>: Company
  Page Admin | LinkedIn"), lowercased and trimmed. Reposts and anything else are left and counted
  (`others`). The run is tied to the page id in the address and the name in the title, and the
  panel's two-click Start names the page and sends both.
- **Each press is newly shown by the press before it:** the menu's delete item (exactly "Delete post
  and article" or "Delete post", with the trash icon) must appear after the menu button's press, in
  that button's own dropdown; the confirm must appear after the item's press. The one exception is
  the list's own "Show more results" (exact text, inside `.scaffold-finite-scroll`, one candidate
  only), which only loads posts.
- **Gone means the urn left the page and stayed gone** after `settleMs`, so a list drawn again is
  not counted as a delete.
- **Never press** Boost, Like, Comment, Repost, Edit post, Manage featured, Copy link to post,
  Preview results, or anything outside the card's menu and the dialog. The adapter stand-in wires
  each of these to fail the test if pressed.
- **LinkedIn draws plain divs with BEM-style classes**, so the recorder reports classes (unlike
  Reddit's utility classes). Selectors may use a class only when the report shows it is a stable
  name, never a generated one.
- **The recorder finds posts by their `urn:li:activity|share|ugcPost` id** on the click's path.
  Failing that, it takes the block around the clicked control that holds no other control shaped
  like it (the id may sit beside the menu, not around it, and a boosted first card looks unlike the
  rest). Failing that, it takes the nearest of at least three look-alike blocks big enough to be a
  post. The panel warns before the delete when no post was found. It never clicks, credits what
  appears only to the latest press, and blanks secret-looking values (`safeValue`), since people
  paste its report.
- **The loop is ClearRedditPosts'** (stop rules, one run at a time, the last status kept for a
  panel that comes back); keep them alike.
- **Content scripts share one scope**, so a top-level name may be declared in only one of them;
  `tests/scripts-load-together.test.js` holds this.
- **Test stand-ins** copy the recorded markup and use sample ids and names ("Sample Co"); never the
  real page's id, name, urns, or people. Each stand-in page replaces the last one's listeners (an
  earlier test's Escape handler once closed a later test's menu and hid a broken rule).
- No `tabs` permission: Chrome reveals only www.linkedin.com tab URLs to the panel.
