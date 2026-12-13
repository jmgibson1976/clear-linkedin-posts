/**
 * LinkedIn adapter and page helpers, for www.linkedin.com.
 *
 * It works on one list: a company page's admin list of published posts,
 * /company/<page>/admin/page-posts/published/. Every element and label used to delete was taken
 * from a recording of a delete done by hand there, signed in as a page admin, on 2026-12-12
 * (recorder.js):
 *   - the list is div.scaffold-finite-scroll__content; each child is one card, and a post card holds
 *     one post, a [data-urn="urn:li:activity:…"] (role="article");
 *   - the card's author link is a.update-components-actor__meta-link to /company/<name>/posts,
 *     reading the page's name; the tab title is "<page name>: Company Page Admin | LinkedIn";
 *   - the card's own menu button is the button.artdeco-dropdown__trigger with an
 *     `overflow-web-ios-medium` icon in its "By <admin>" row (.org-update-posted-by-selector). Its
 *     id is the same on every card, so it is never looked up by id. Boost, Like, Comment, Repost
 *     (another dropdown trigger), and Preview results sit in the same card and are never pressed;
 *   - the menu's items are div[role="button"].artdeco-dropdown__item, mounted when it opens, inside
 *     that button's own .artdeco-dropdown: Edit post, "Delete post and article" (a `trash-medium`
 *     icon), Manage featured, Copy link to post;
 *   - the confirmation is a role="alertdialog" ("Delete post?") at the end of the page, with a
 *     primary button [data-test-dialog-primary-btn] reading "Delete" and Cancel beside it;
 *   - a deleted post's card leaves the page, and a "Your post has been successfully deleted."
 *     notice shows (and lingers, so it proves nothing about the next post);
 *   - a "Show more results" button follows the last loaded post.
 * The page drew nothing in shadow roots, but the helpers read through them (open ones directly,
 * closed ones through chrome.dom.openOrClosedShadowRoot) in case a part of it moves into one.
 */

const PAGE_POSTS = /^\/company\/([^/]+)\/admin\/page-posts\/published\/?$/i;
const ADMIN_TITLE = /^(?:\(\d+\)\s*)?(.+?): Company Page Admin \| LinkedIn$/;
const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE']);

const LIST = '.scaffold-finite-scroll__content';
const SCROLLER = '.scaffold-finite-scroll';
const URN_HOLDER = '[data-urn]';
const ONE_POST_URN = /^urn:li:(?:activity|share|ugcPost):\d+$/;
const AUTHOR_LINK = 'a.update-components-actor__meta-link[href]';
const COMPANY_PATH = /^\/company\/([^/]+)/i;
const POSTED_BY = '.org-update-posted-by-selector';
const DROPDOWN = '.artdeco-dropdown';
const TRIGGER = 'button.artdeco-dropdown__trigger';
const TRIGGER_ICON = 'svg[data-test-icon="overflow-web-ios-medium"]';
const MENU_ITEM = '[role="button"].artdeco-dropdown__item';
const DELETE_ICON = 'svg[data-test-icon="trash-medium"]';
const DIALOG = '[role="alertdialog"]';
const CONFIRM = 'button[data-test-dialog-primary-btn]';
const CANCEL = 'button[data-test-dialog-secondary-btn]';

const LinkedInAdapter = {
  // "Delete post and article" was recorded; another kind of post may read "Delete post".
  deleteLabels: ['Delete post and article', 'Delete post'],
  confirmLabel: 'Delete',
  cancelLabel: 'Cancel',
  moreLabel: 'Show more results',
  timings: { buttonMs: 5000, menuMs: 4000, dialogMs: 5000, goneMs: 12000, settleMs: 700, pollMs: 150 },

  /** The company page whose Published posts this path lists (its id or name as the URL has it), or null. */
  pageId(pathname = location.pathname) {
    return PAGE_POSTS.exec(pathname)?.[1] ?? null;
  },

  /** The page's name, from the title LinkedIn gives its admin pages, or null. */
  pageName(title = document.title) {
    return ADMIN_TITLE.exec(title.trim())?.[1]?.trim() || null;
  },

  /** Every card on the list holding exactly one post: { urn, card, author: { slug, name } | null }. */
  cards() {
    const out = [];
    for (const list of deepAll(document, LIST)) {
      for (const card of list.children) {
        const urn = cardUrn(card);
        if (urn) out.push({ urn, card, author: authorOf(card) });
      }
    }
    return out;
  },

  /** The page's own posts still on the list, in order: cards whose one author is a company whose link reads the page's name. */
  getPosts() {
    const name = this.pageName()?.toLowerCase();
    if (!name) return [];
    // The link may read more than the name (a hidden copy of it, say), so it must start with the name.
    return this.cards().filter((post) => {
      const text = post.author?.name.toLowerCase() ?? '';
      return text === name || text.startsWith(`${name} `);
    });
  },

  /**
   * Deletes one post through its own menu and the confirmation. Each control pressed must be newly
   * shown by the press before it, so a menu or dialog left from earlier is never used.
   * @returns {Promise<{status: 'deleted'|'no-button'|'no-menu'|'no-delete'|'no-confirm'|'not-gone'|'blocked', seen?: string[]}>}
   */
  async deletePost(post) {
    if (!(await this._clearPage())) return { status: 'blocked', seen: openLabels(this) };
    const menu = await this._waitFor(() => menuButtonFor(post), this.timings.buttonMs);
    if (!menu) return { status: 'no-button', seen: [] };

    const shownBeforeMenu = new Set(this._deleteItems(menu.dropdown).filter(isShown));
    press(menu.button);
    const item = await this._waitFor(
      () => this._deleteItems(menu.dropdown).find((el) => isShown(el) && !shownBeforeMenu.has(el)) ?? null,
      this.timings.menuMs,
    );
    if (!item) {
      // A press the page ignored is a different failure from a menu that opened without Delete.
      if (openItems(menu.dropdown).length === 0 && menu.button.getAttribute('aria-expanded') !== 'true') return { status: 'no-menu', seen: [] };
      const seen = itemLabels(menu.dropdown);
      await this._closeMenu(menu);
      return { status: 'no-delete', seen };
    }

    const shownBeforeConfirm = new Set(this._confirmButtons());
    press(item);
    const confirm = await this._waitFor(
      () => this._confirmButtons().find((el) => !shownBeforeConfirm.has(el)) ?? null,
      this.timings.dialogMs,
    );
    if (!confirm) {
      if (await this._gone(post)) return { status: 'deleted' };
      const seen = dialogLabels();
      await this._closeDialog();
      await this._closeMenu(menu);
      return { status: 'no-confirm', seen };
    }

    press(confirm);
    const gone = (await this._waitFor(() => !onPage(post.urn) || null, this.timings.goneMs)) && (await this._gone(post));
    if (!gone) await this._closeDialog();
    return { status: gone ? 'deleted' : 'not-gone' };
  },

  /**
   * What a run would start on, read without pressing anything: the page's name, how many of its
   * posts are on the list, how many other posts are (reposts, say), and whether the first post's
   * menu button can be found (null with no posts).
   */
  preview() {
    const name = this.pageName();
    const cards = this.cards();
    const posts = name ? this.getPosts() : [];
    return {
      name,
      posts: posts.length,
      others: cards.length - posts.length,
      firstButton: posts.length ? menuButtonFor(posts[0]) !== null : null,
    };
  },

  /**
   * Brings the last post into view so LinkedIn loads the next ones, and presses the list's own
   * "Show more results" when it shows. That is the one press not opened by a press before it: it
   * only loads posts.
   */
  loadMore() {
    this.cards().at(-1)?.card.scrollIntoView?.({ block: 'end' });
    window.scrollBy?.(0, window.innerHeight);
    const more = deepAll(document, 'button').filter(
      (el) => isShown(el) && deepText(el) === this.moreLabel && (flatClosest(el, SCROLLER) || /\bscaffold-finite-scroll/.test(el.className)),
    );
    if (more.length === 1) press(more[0]);
  },

  /** The menu's delete items: one of the delete labels exactly, with the trash icon. */
  _deleteItems(dropdown) {
    return deepAll(dropdown, MENU_ITEM).filter((el) => this.deleteLabels.includes(deepText(el)) && deepAll(el, DELETE_ICON).length > 0);
  },

  /** Shown confirm buttons: the dialog's primary button, reading exactly Delete, inside an alert dialog. */
  _confirmButtons() {
    return deepAll(document, CONFIRM).filter((el) => isShown(el) && deepText(el) === this.confirmLabel && flatClosest(el, DIALOG));
  },

  /** Gone from the page, and still gone a moment later, so a list drawn again is not read as a delete. */
  async _gone(post) {
    if (onPage(post.urn)) return false;
    await new Promise((resolve) => setTimeout(resolve, this.timings.settleMs));
    return !onPage(post.urn);
  },

  /** Before each post: no post menu open and no confirmation up. Escape, then the controls that close them. */
  async _clearPage() {
    if (!busy(this)) return true;
    dismiss();
    if (await this._waitFor(() => !busy(this) || null, 600)) return true;
    for (const dropdown of postDropdowns()) {
      const button = deepAll(dropdown, TRIGGER).find((b) => b.getAttribute('aria-expanded') === 'true');
      if (button && openItems(dropdown).length) press(button);
    }
    pressCancel(this);
    return (await this._waitFor(() => !busy(this) || null, 1000)) === true;
  },

  async _closeMenu({ dropdown, button }) {
    dismiss();
    const closed = await this._waitFor(() => openItems(dropdown).length === 0 || null, 600);
    if (!closed && button.getAttribute('aria-expanded') === 'true') press(button);
  },

  async _closeDialog() {
    dismiss();
    const closed = await this._waitFor(() => this._confirmButtons().length === 0 || null, 600);
    if (!closed) pressCancel(this);
  },

  async _waitFor(test, timeoutMs) {
    const start = Date.now();
    for (;;) {
      const found = test();
      if (found) return found;
      if (Date.now() - start >= timeoutMs) return null;
      await new Promise((resolve) => setTimeout(resolve, this.timings.pollMs));
    }
  },
};

/** The one post urn the card holds, or null when it holds none or more than one. */
function cardUrn(card) {
  const urns = new Set(deepAll(card, URN_HOLDER).map((el) => el.getAttribute('data-urn')).filter((urn) => ONE_POST_URN.test(urn ?? '')));
  return urns.size === 1 ? [...urns][0] : null;
}

/** The card's one author link, when it goes to a company page: its name in the URL and the name it reads. */
function authorOf(card) {
  const links = deepAll(card, AUTHOR_LINK);
  if (links.length !== 1) return null;
  let url;
  try {
    url = new URL(links[0].getAttribute('href'), 'https://www.linkedin.com');
  } catch {
    return null;
  }
  const slug = url.hostname === 'www.linkedin.com' ? COMPANY_PATH.exec(url.pathname)?.[1] : null;
  const name = deepText(links[0]);
  return slug && name ? { slug: slug.toLowerCase(), name } : null;
}

function onPage(urn) {
  return deepAll(document, URN_HOLDER).some((el) => el.getAttribute('data-urn') === urn);
}

/**
 * The post's own menu button, when its card still holds that post and exactly one shown dropdown
 * button with the overflow icon sits in the card's "By" row; with the dropdown it opens.
 */
function menuButtonFor(post) {
  if (!post.card.isConnected || cardUrn(post.card) !== post.urn) return null;
  const buttons = deepAll(post.card, TRIGGER).filter((b) => {
    const row = flatClosest(b, POSTED_BY);
    return isShown(b) && row && deepContains(post.card, row) && deepAll(b, TRIGGER_ICON).length > 0;
  });
  if (buttons.length !== 1) return null;
  const dropdown = flatClosest(buttons[0], DROPDOWN);
  return dropdown && deepContains(post.card, dropdown) ? { button: buttons[0], dropdown } : null;
}

function postDropdowns() {
  return deepAll(document, DROPDOWN).filter((el) => flatClosest(el, POSTED_BY));
}

function openItems(dropdown) {
  return deepAll(dropdown, MENU_ITEM).filter(isShown);
}

function busy(adapter) {
  return postDropdowns().some((dropdown) => openItems(dropdown).length > 0) || adapter._confirmButtons().length > 0;
}

function pressCancel(adapter) {
  const cancel = deepAll(document, CANCEL).find((el) => isShown(el) && deepText(el) === adapter.cancelLabel && flatClosest(el, DIALOG));
  if (cancel) press(cancel);
}

function itemLabels(dropdown) {
  return [...new Set(openItems(dropdown).map((el) => deepText(el)).filter(Boolean))];
}

function dialogLabels() {
  return [...new Set(deepAll(document, 'button').filter((el) => isShown(el) && flatClosest(el, DIALOG)).map((el) => deepText(el) || el.getAttribute('aria-label')).filter(Boolean))];
}

function openLabels(adapter) {
  const menus = postDropdowns().flatMap((dropdown) => itemLabels(dropdown));
  return [...new Set([...menus, ...(adapter._confirmButtons().length ? dialogLabels() : [])])];
}

// A full pointer-and-mouse sequence at the element's center, as a real click sends, crossing shadow roots.
function press(el) {
  const box = el.getBoundingClientRect?.();
  const at = box ? { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 } : {};
  const Pointer = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  const init = { bubbles: true, cancelable: true, composed: true, view: window, ...at };
  el.dispatchEvent(new Pointer('pointerdown', init));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new Pointer('pointerup', init));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.dispatchEvent(new MouseEvent('click', init));
}

function dismiss() {
  const init = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, composed: true };
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', init));
}

/** The parent in the flat tree, as the page is drawn: a slotted element's slot, else its parent, else its shadow host. */
function flatParent(node) {
  if (node.assignedSlot) return node.assignedSlot;
  if (node.parentElement) return node.parentElement;
  const parent = node.parentNode;
  return parent && parent.nodeType === 11 ? parent.host : null;
}

function flatClosest(el, selector) {
  for (let node = el; node; node = flatParent(node)) if (node.matches?.(selector)) return node;
  return null;
}

/**
 * The element's shadow root, open or closed, or null. A closed root is looked for only on custom
 * elements (a hyphen in the name), which keeps a walk of a large page cheap, and only on HTML
 * elements, since Chrome's call throws for anything else (an svg).
 */
function shadowRootOf(el) {
  if (el.shadowRoot) return el.shadowRoot;
  if (!(el instanceof HTMLElement) || !el.localName.includes('-')) return null;
  const dom = globalThis.chrome?.dom;
  return typeof dom?.openOrClosedShadowRoot === 'function' ? dom.openOrClosedShadowRoot(el) ?? null : null;
}

/** 'open', 'closed', or null for an element with no shadow root. */
function shadowMode(el) {
  if (el.shadowRoot) return 'open';
  return shadowRootOf(el) ? 'closed' : null;
}

/** Every element under root, shadow trees included (root's own, if it is a host), in document order per tree. */
function deepElements(root = document) {
  const out = [];
  const walk = (node) => {
    for (const el of node.querySelectorAll('*')) {
      out.push(el);
      const shadow = shadowRootOf(el);
      if (shadow) walk(shadow);
    }
  };
  const own = root.nodeType === 1 ? shadowRootOf(root) : null;
  if (own) walk(own);
  walk(root);
  return out;
}

/** Elements under root, shadow trees included, that match the selector. */
function deepAll(root, selector) {
  return deepElements(root).filter((el) => el.matches(selector));
}

/** The parent element, crossing out of a shadow root to its host. */
function deepParent(node) {
  if (node.parentElement) return node.parentElement;
  const parent = node.parentNode;
  return parent && parent.nodeType === 11 && parent.host ? parent.host : null;
}

/** Whether ancestor contains node, across shadow boundaries. */
function deepContains(ancestor, node) {
  for (let el = node; el; el = deepParent(el)) if (el === ancestor) return true;
  return false;
}

/** The element's text, shadow content included, without svg titles, scripts, or styles; stops past max characters. */
function deepText(el, max = Infinity) {
  const parts = [];
  let length = 0;
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (length > max) return;
      if (child.nodeType === 3) {
        parts.push(child.nodeValue);
        length += child.nodeValue.length;
      }
      if (child.nodeType !== 1 || SKIP_TEXT.has(child.tagName) || child.namespaceURI === 'http://www.w3.org/2000/svg') continue;
      const shadow = shadowRootOf(child);
      if (shadow) walk(shadow);
      walk(child);
    }
  };
  const shadow = shadowRootOf(el);
  if (shadow) walk(shadow);
  walk(el);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Laid out on the page now; a closed menu's or dialog's items have no boxes. An element with no box
 * of its own (display: contents, common on component hosts) is shown when something inside it is.
 */
function isShown(el) {
  if (!el.isConnected) return false;
  if (el.getClientRects().length > 0) return true;
  if (getComputedStyle(el).display !== 'contents') return false;
  return [...(shadowRootOf(el)?.children ?? []), ...el.children].some(isShown);
}

if (typeof module !== 'undefined') {
  module.exports = { LinkedInAdapter, deepAll, deepContains, deepElements, deepParent, deepText, flatClosest, flatParent, isShown, shadowMode, shadowRootOf };
}
