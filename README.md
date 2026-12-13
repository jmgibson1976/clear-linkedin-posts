# Clear LinkedIn Posts

A Chrome extension that deletes the posts on a LinkedIn company page you manage, one at a time, the
same way you would by hand: the post's **…** menu, **Delete post**, then **Delete**. It works on the
page's admin list of published posts (**Page posts → Published**) on www.linkedin.com.

It deletes a post only when the post's author is the company page itself: a company page whose name
matches the one in the tab's title. Reposts and posts by anyone else stay where they are, and the
panel counts them. It never presses Boost, Like, Comment, Repost, Edit post, or anything else on
the post.

It reads LinkedIn in English (the tab title "…: Company Page Admin", **Delete post and article** or
**Delete post**, and **Delete**).

> **Deleting is permanent.** The extension cannot bring a post back. If you might want your posts
> later, keep a copy before you start.

---

## Installation

1. Clone or download this folder.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick this folder (the one with `manifest.json`).
5. Pin it from the puzzle-piece menu so the icon stays in the toolbar.

---

## Usage

1. Sign in to LinkedIn and open your company page's admin view: **Page posts**, then **Published**.
   The address ends in `/admin/page-posts/published/`.
2. Click the extension's icon. The side panel opens, names the page, and says how many of its posts
   it sees on the list so far and how many other posts it will leave alone. If it can't find the
   first one's **…** button, it says so before you start.
3. Press **Delete the page's posts**, then **Yes, delete …'s posts** within five seconds.
4. Leave the tab alone while it runs. It pauses a few seconds between posts, scrolls and presses the
   list's **Show more results** to load more, and stops when nothing new loads.

### When it stops on its own

- For the first two posts, the **…** menu does not open, has no **Delete post**, or no **Delete**
  appears to confirm it. It says what it saw.
- Three posts in a row are still on the list after being confirmed.
- After the first delete, five posts in a row have no **Delete post**.
- A post menu or Delete dialog stays open and will not close.
- The page moves to another page's list, or the tab's title stops naming the page.

**Stop** finishes the post in hand, then stops. The panel follows the tab in view; a run keeps going
in its own tab, and switching back shows where it got to.

---

## Something not working?

When LinkedIn changes its page, the extension may stop finding the menu or the dialog. Under
**Something not working?** in the panel, **Record a delete** watches you delete one post by hand and
writes a report of how the page behaved. The recorder never clicks anything.

1. On the Published list, press **Record a delete**.
2. Open one post's **…** menu. The panel should say **The post is still on the page.** If it says
   no post was found, press **Stop recording** and copy the report without deleting anything.
3. Choose **Delete post**, then **Delete**.
4. Scroll to the bottom of the list, so the report shows how more posts load.
5. Press **Stop recording**, then **Copy report**. Don't reload first: a reload loses the recording.

The report holds the page's structure and some of your own data: the page's address, names shown
on the posts, the start of the first post's text, the deleted post's id, and the labels of the
buttons you pressed. Values whose names look like secrets (tokens, session ids, email addresses)
are blanked, and links lose their query strings. The extension sends it nowhere. Read it before
you paste it anywhere public, such as an issue here.

---

## Updating

After pulling new code: `chrome://extensions` → **Clear LinkedIn Posts** → refresh (↺), then reload
the LinkedIn tab so the new content script loads.

---

## Development

```bash
npm install
npm test
```

Tests use Jest with jsdom:

- `tests/linkedin.adapter.test.js`: drives the delete against a stand-in Published list built like
  the recorded page: cards whose **…** button shares one id, menus mounted when they open, a
  "Delete post?" dialog at the end of the page, a success notice that lingers, and Boost, Like,
  Comment, Repost, and Preview results beside the menu, which must never be pressed.
- `tests/clearer.test.js`: covers the delete loop with a fake adapter: loading more, the stop
  rules, the page it is tied to, and one run at a time.
- `tests/recorder.test.js`: has the recorder watch a delete on a stand-in page built the way
  LinkedIn builds its pages: the post's id on the card, beside the menu, or missing.
- `tests/linkedin.test.js`: covers which addresses are a company page's published posts, and the
  page helpers.
- `tests/content.test.js`: covers the page's messages, with the content scripts loaded together.
- `tests/sidepanel.test.js`: runs the panel against its own HTML with a stand-in `chrome` API.
- `tests/background.test.js`: covers the icon's per-window toggle.
- `tests/scripts-load-together.test.js`: loads the content scripts in one scope, as Chrome does, so
  a name declared twice fails here instead of in the browser.

### Permissions

The extension asks for:

- `storage`, for the debug setting;
- `sidePanel`;
- access to `www.linkedin.com`.

It does not ask for the `tabs` permission, so Chrome does not warn that it can read your browsing
history. It sees the address of LinkedIn tabs only.

### What was checked

- **The recording it is built from:** one delete done by hand on a live company page's Published
  list (2026-12-12). Every selector and label the delete uses comes from that report.
- **Breaking each rule on purpose:** each safety rule was broken in turn (the exact labels, the
  trash icon, the button in the "By" row, controls newly shown by the press before, the post still
  in its card, the author check, the page it is tied to, the two-click Start, and others), and a
  test failed every time.
- **Headless Chromium:** the extension, loaded unpacked, ran through its own panel's two-click Start
  on a stand-in Published list of 30 posts, 10 loaded at first and the rest behind **Show more
  results**, with two reposts. It deleted the 28 page posts in about three and a half minutes and
  ended on its own, left the two reposts, and said so. The only controls it pressed were **Delete
  post and article**, **Delete**, and the list's own **Show more results**; a look-alike **Show more
  results** outside the list, Boost, Like, Comment, Repost, and a stray **…** were never pressed.
  The recorder was also run there on three layouts.

- **Live LinkedIn (2026-12-12):** a run on a company page's Published list deleted 67 posts and
  ended on its own, with nothing skipped.

### Debugging

Turn on **Debug logging** in the side panel, open DevTools on the LinkedIn tab, and filter the
Console by `[ClearLinkedIn]`.

---

## Disclaimer

Use at your own risk. This extension works through LinkedIn's own page the way a person would; it
does not use an API. When LinkedIn changes its page, it may stop working.

This project is not affiliated with, endorsed by, or sponsored by LinkedIn Corporation. LinkedIn is
a trademark of LinkedIn Corporation.

---

## Contributing

Issues and pull requests are welcome. Run `npm test` before opening a pull request, and keep to the
rules in [CLAUDE.md](CLAUDE.md).

---

## License

[MIT](LICENSE)
