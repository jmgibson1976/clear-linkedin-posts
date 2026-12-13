// The adapter, driven against a stand-in Published list built like the one recorded on a company
// page's admin on 2026-12-12 (see linkedin.js): cards in div.scaffold-finite-scroll__content, a
// "By <admin>" row whose dropdown button (the same id on every card) opens a menu mounted on open,
// Boost, Like, Comment, Repost, and Preview results beside it, a "Delete post?" alert dialog at the
// end of the page, a notice that lingers, and a deleted post's card leaving the page.
const linkedin = require('../linkedin');

const { LinkedInAdapter, flatParent } = linkedin;
const PAGE = 'Sample Co';
const SLUG = 'sample-co';
const getClientRects = Element.prototype.getClientRects;
let escapeListener = null;
const scrollIntoView = Element.prototype.scrollIntoView;
const timings = LinkedInAdapter.timings;

const ITEMS = ['Edit post', 'Delete post and article', 'Manage featured', 'Copy link to post'];
const ICONS = { 'Edit post': 'edit-medium', 'Manage featured': 'starburst-medium', 'Copy link to post': 'link-medium' };

function urnOf(n) {
  return `urn:li:activity:${n}`;
}

function author(name, href) {
  return `
    <a class="update-components-actor__image relative" aria-label="${name}, graphic." href="${href}"></a>
    <a class="update-components-actor__meta-link" aria-label="View: ${name} 9 followers" href="${href}">${name}</a>`;
}

/** One card on the list. Options change one thing each about the card. */
function card(n, opts = {}) {
  const {
    name = PAGE,
    href = `https://www.linkedin.com/company/${SLUG}/posts`,
    reshareOf = null,
    secondUrn = null,
    extraTrigger = false,
    strayTrigger = false,
    decoy = false,
    trigger = true,
    rowLookAlike = false,
  } = opts;
  const button = `<button class="artdeco-dropdown__trigger artdeco-dropdown__trigger--placement-bottom ember-view artdeco-button" id="org-update-actions-dropdown-trigger" aria-expanded="false" tabindex="0" type="button"><svg role="img" aria-label="Select button to open a menu that allows you to perform additional options for this update" data-test-icon="overflow-web-ios-medium"></svg></button>`;
  return `
    <div data-card="${n}">
      <div class="artdeco-card mb2">
        <div class="org-company-admin-update__boost-bar">Get up to 190,000 more impressions by boosting this post.
          <button class="t-black--light never" aria-label="Boost forecast disclaimer information"><svg data-test-icon="question-small"></svg></button>
          <button class="artdeco-button never">Boost</button>
        </div>
        <div class="org-update-posted-by-selector pt3 pb0">By <a href="/in/sample-admin/">Sample Admin</a>
          <span class="display-flex align-items-center">
            <div class="artdeco-dropdown artdeco-dropdown--placement-bottom org-update-actions-dropdown ember-view">
              ${trigger ? button : ''}
              ${extraTrigger ? button : ''}
              ${rowLookAlike ? '<button class="artdeco-dropdown__trigger never" aria-expanded="false" type="button"><svg data-test-icon="caret-small"></svg>Sample Admin</button>' : ''}
              <div class="org-update-actions-dropdown__dropdown-content artdeco-dropdown__content" aria-hidden="true" hidden><div class="artdeco-dropdown__content-inner"></div></div>
            </div>
          </span>
        </div>
        <div>
          <div class="org-company-admin-update--in-middle">
            <div class="full-height" data-view-name="feed-full-update">
              <div class="feed-shared-update-v2" role="article" data-urn="${urnOf(n)}">
                ${reshareOf ? `<div class="update-components-header">${PAGE} reposted this</div>` : ''}
                <div class="update-components-actor">${author(name, href)}</div>
                ${reshareOf ? `<div class="update-components-actor">${author(reshareOf, 'https://www.linkedin.com/company/elsewhere/posts')}</div>` : ''}
                ${secondUrn ? `<div data-urn="${urnOf(secondUrn)}"></div>` : ''}
                <div class="feed-shared-update-v2__description">Post ${n}. <button class="see-more never" type="button">…more</button></div>
                ${decoy ? '<button class="never" data-test-dialog-primary-btn>Delete</button>' : ''}
                <div class="feed-shared-update-v2__control-menu-container display-flex">
                  ${strayTrigger ? `<div class="artdeco-dropdown">${button.replace('artdeco-button"', 'artdeco-button never"')}</div>` : ''}
                  <div class="feed-shared-social-action-bar">
                    <button class="never" aria-label="Open menu for switching identity when interacting with this post"><svg data-test-icon="caret-small"></svg></button>
                    <button class="never" aria-label="React Like">Like</button>
                    <button class="never" aria-label="Comment">Comment</button>
                    <div class="artdeco-dropdown"><button class="artdeco-dropdown__trigger never" aria-expanded="false" type="button"><svg data-test-icon="repost-small"></svg>Repost</button></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="org-update-analytics"><button class="org-update-analytics__toggle-details-btn never" aria-expanded="false">Preview results</button></div>
      </div>
    </div>`;
}

/**
 * Builds the page and wires it like LinkedIn. Options change one behavior each:
 * items (labels in the menu), deleteIcon (false: the delete item has no trash icon), deadButton
 * (pressing it opens nothing), opensOnly (pressing it never closes the menu), deleteFromMenu,
 * noDialog, confirmSticks (the dialog stays), keepsPost (the dialog closes and the notice shows,
 * but the card stays), redrawn (the card leaves and comes back), escapeCloses, buttonDelayMs,
 * loadOnScroll and loadOnMore (cards added by scrolling or by "Show more results"), strayMore (a
 * "Show more results" outside the list), secondList (another list with its own), strayCancel (a
 * Cancel outside any dialog), title, confirmLabel (what the dialog's primary button reads).
 */
function wireLinkedIn(cards, opts = {}) {
  const {
    items = ITEMS,
    deleteIcon = true,
    deadButton = false,
    opensOnly = false,
    deleteFromMenu = false,
    noDialog = false,
    confirmSticks = false,
    keepsPost = false,
    redrawn = false,
    escapeCloses = true,
    buttonDelayMs = 0,
    loadOnScroll = [],
    loadOnMore = [],
    strayMore = false,
    secondList = false,
    strayCancel = false,
    title = `${PAGE}: Company Page Admin | LinkedIn`,
    confirmLabel = 'Delete',
  } = opts;
  document.title = title;
  document.body.innerHTML = `
    <div class="application-outlet"><div class="org-admin">
      <aside class="scaffold-layout__sidebar">${strayMore ? '<button class="artdeco-button never">Show more results</button>' : ''}${
        strayCancel ? '<button class="artdeco-button never" data-test-dialog-secondary-btn>Cancel</button>' : ''
      }${secondList ? '<div class="scaffold-finite-scroll"><div class="scaffold-finite-scroll__content"></div><button class="never">Show more results</button></div>' : ''}</aside>
      <main>
        <div class="scaffold-finite-scroll scaffold-finite-scroll--infinite">
          <div class="scaffold-finite-scroll__content">${cards.join('')}<div class="highlights"></div></div>
          <button class="artdeco-button artdeco-button--full artdeco-button--secondary ember-view scaffold-finite-scroll__load-button">Show more results</button>
        </div>
      </main>
    </div></div>
    <div id="artdeco-modal-outlet"></div>
    <section class="artdeco-toasts"><div class="artdeco-toasts_toasts" role="alert"></div></section>`;

  const pressed = [];
  const list = document.querySelector('.scaffold-finite-scroll__content');
  const outlet = document.getElementById('artdeco-modal-outlet');
  let pending = null;

  const removeCard = (el) => {
    el.remove();
    if (!redrawn) return;
    setTimeout(() => {
      list.prepend(el);
    }, 100);
  };

  const closeMenu = (el) => {
    const content = el.querySelector('.artdeco-dropdown__content');
    content.hidden = true;
    content.querySelector('.artdeco-dropdown__content-inner').innerHTML = '';
    el.querySelector('#org-update-actions-dropdown-trigger')?.setAttribute('aria-expanded', 'false');
  };

  const openMenu = (el) => {
    const content = el.querySelector('.artdeco-dropdown__content');
    // Mounted on open: new elements each time, as LinkedIn's new ember ids show.
    content.querySelector('.artdeco-dropdown__content-inner').innerHTML = `<ul>${items
      .map((label) => {
        const icon = label.startsWith('Delete') ? (deleteIcon ? 'trash-medium' : 'x') : ICONS[label] ?? 'x';
        return `<li><div role="button" class="artdeco-dropdown__item artdeco-dropdown__item--is-dropdown ember-view" tabindex="0"><svg data-test-icon="${icon}"></svg> ${label} </div></li>`;
      })
      .join('')}</ul>`;
    content.hidden = false;
    el.querySelector('#org-update-actions-dropdown-trigger')?.setAttribute('aria-expanded', 'true');
    for (const item of content.querySelectorAll('[role="button"]')) {
      item.addEventListener('click', () => {
        const label = item.textContent.trim();
        pressed.push(label);
        if (!label.startsWith('Delete')) return;
        closeMenu(el);
        if (deleteFromMenu) removeCard(el);
        else if (!noDialog) {
          pending = el;
          openDialog();
        }
      });
    }
  };

  function openDialog() {
    outlet.innerHTML = `
      <div class="artdeco-modal-overlay artdeco-modal-overlay--layer-confirmation" data-test-modal-container data-test-is-confirm-dialog aria-hidden="false">
        <div class="artdeco-modal artdeco-modal--layer-confirmation" data-test-modal role="alertdialog" tabindex="-1" aria-labelledby="dialog-label">
          <div class="artdeco-modal__header"><h2 id="dialog-label">Delete post?</h2>
            <button class="artdeco-button" aria-label="Dismiss" data-test-modal-close-btn><svg data-test-icon="close-medium"></svg></button></div>
          <div class="artdeco-modal__content">Are you sure you want to permanently remove this post from LinkedIn?</div>
          <div class="artdeco-modal__actionbar">
            <button class="artdeco-button artdeco-button--secondary" data-test-dialog-secondary-btn><span class="artdeco-button__text">Cancel</span></button>
            <button class="artdeco-button artdeco-button--primary artdeco-modal__confirm-dialog-btn" data-test-dialog-primary-btn><span class="artdeco-button__text">${confirmLabel}</span></button>
          </div>
        </div>
      </div>`;
    outlet.querySelector('[data-test-dialog-primary-btn]').addEventListener('click', () => {
      pressed.push('Delete');
      if (confirmSticks) return;
      outlet.innerHTML = '';
      document.querySelector('.artdeco-toasts_toasts').innerHTML =
        '<div class="artdeco-toast-item artdeco-toast-item--visible" data-test-artdeco-toast-item-type="success">Your post has been successfully deleted.</div>';
      if (!keepsPost && pending) setTimeout(() => removeCard(pending), 20);
    });
    outlet.querySelector('[data-test-dialog-secondary-btn]')?.addEventListener('click', () => {
      pressed.push('Cancel');
      outlet.innerHTML = '';
    });
  }

  function wireCard(el) {
    for (const b of el.querySelectorAll('.org-update-posted-by-selector #org-update-actions-dropdown-trigger')) {
      b.addEventListener('click', () => {
        if (deadButton) return;
        const isOpen = !el.querySelector('.org-update-actions-dropdown__dropdown-content').hidden;
        if (isOpen && !opensOnly) closeMenu(el);
        else if (!isOpen) openMenu(el);
      });
    }
    const button = el.querySelector('.org-update-posted-by-selector #org-update-actions-dropdown-trigger');
    if (button && buttonDelayMs) {
      const holder = button.parentElement;
      button.remove();
      setTimeout(() => holder.prepend(button), buttonDelayMs);
    }
    el.querySelectorAll('button.never').forEach((b) =>
      b.addEventListener('click', () => pressed.push(`never: ${b.textContent.trim() || b.getAttribute('aria-label')}`)),
    );
  }

  const addCard = (n) => {
    const holder = document.createElement('div');
    holder.innerHTML = card(n);
    const added = holder.firstElementChild;
    list.querySelector('.highlights').before(added);
    wireCard(added);
  };

  list.querySelectorAll('[data-card]').forEach(wireCard);
  document.querySelectorAll('aside button.never').forEach((b) => b.addEventListener('click', () => pressed.push(`never: sidebar ${b.textContent}`)));
  document.querySelector('.scaffold-finite-scroll__load-button').addEventListener('click', () => {
    pressed.push('Show more results');
    if (loadOnMore.length) addCard(loadOnMore.shift());
  });
  // One page at a time: an earlier test's Escape handler must not close this page's menus.
  if (escapeListener) document.removeEventListener('keydown', escapeListener);
  escapeListener = (event) => {
    if (event.key !== 'Escape' || !escapeCloses) return;
    document.querySelectorAll('[data-card]').forEach(closeMenu);
    outlet.innerHTML = '';
  };
  document.addEventListener('keydown', escapeListener);

  const queued = [...loadOnScroll];
  Element.prototype.scrollIntoView = function () {
    if (this.matches('[data-card]') && queued.length) addCard(queued.shift());
  };

  return {
    pressed,
    openDialog,
    openMenu: (n) => openMenu(document.querySelector(`[data-card="${n}"]`)),
    menuOpen: (n) => !document.querySelector(`[data-card="${n}"] .artdeco-dropdown__content`).hidden,
    dialogOpen: () => outlet.querySelector('[role="alertdialog"]') !== null,
  };
}

beforeAll(() => {
  // jsdom lays nothing out: an element has a box unless something above it in the drawn (flat) tree is hidden.
  Element.prototype.getClientRects = function () {
    if (!this.isConnected) return [];
    for (let node = this; node; node = flatParent(node)) if (node.hidden) return [];
    return [{}];
  };
  window.scrollBy = () => {};
});

beforeEach(() => {
  LinkedInAdapter.timings = { buttonMs: 300, menuMs: 300, dialogMs: 300, goneMs: 300, settleMs: 150, pollMs: 10 };
});

afterAll(() => {
  Element.prototype.getClientRects = getClientRects;
  Element.prototype.scrollIntoView = scrollIntoView;
  LinkedInAdapter.timings = timings;
});

const urns = (posts) => posts.map((p) => p.urn);

describe('the page and its posts', () => {
  it.each([
    ['Sample Co: Company Page Admin | LinkedIn', 'Sample Co'],
    ['(3) Sample Co: Company Page Admin | LinkedIn', 'Sample Co'],
    ['Sample Co | LinkedIn', null],
    ['Feed | LinkedIn', null],
  ])('reads the page name from the title %s as %s', (title, expected) => {
    expect(LinkedInAdapter.pageName(title)).toBe(expected);
  });

  it('lists only the cards whose one author is a company named as the page is', () => {
    wireLinkedIn([
      card(1),
      card(2, { name: 'Other Co', href: 'https://www.linkedin.com/company/other-co/posts' }),
      card(3, { name: PAGE, href: '/in/sample-co/' }),
      card(4, { reshareOf: 'Someone Else' }),
      card(5, { secondUrn: 99 }),
      card(6, { name: 'SAMPLE CO ' }),
      card(7, { name: 'Sample Co Sample Co 9 followers' }),
      card(8, { name: 'Sample Costumes' }),
    ]);

    expect(urns(LinkedInAdapter.getPosts())).toEqual([urnOf(1), urnOf(6), urnOf(7)]);
    expect(LinkedInAdapter.getPosts()[0].author).toEqual({ slug: SLUG, name: PAGE });
    expect(urns(LinkedInAdapter.cards())).toEqual([1, 2, 3, 4, 6, 7, 8].map(urnOf));
  });

  it('lists no posts when the title does not name the page', () => {
    wireLinkedIn([card(1)], { title: 'Feed | LinkedIn' });

    expect(LinkedInAdapter.getPosts()).toEqual([]);
  });
});

describe('deletePost', () => {
  it('deletes through the … button, Delete post and article, and Delete, and never touches the post’s other controls', async () => {
    const { pressed } = wireLinkedIn([card(1), card(2)]);
    const [first] = LinkedInAdapter.getPosts();

    expect(await LinkedInAdapter.deletePost(first)).toEqual({ status: 'deleted' });
    expect(pressed).toEqual(['Delete post and article', 'Delete']);
    expect(urns(LinkedInAdapter.getPosts())).toEqual([urnOf(2)]);
  });

  it('deletes post after post, each menu mounted afresh and every button sharing one id', async () => {
    const { pressed } = wireLinkedIn([card(1), card(2), card(3)]);

    for (const p of LinkedInAdapter.getPosts()) expect(await LinkedInAdapter.deletePost(p)).toEqual({ status: 'deleted' });

    expect(pressed).toEqual(['Delete post and article', 'Delete', 'Delete post and article', 'Delete', 'Delete post and article', 'Delete']);
    expect(LinkedInAdapter.getPosts()).toEqual([]);
  });

  it('presses the other delete label too', async () => {
    const { pressed } = wireLinkedIn([card(1)], { items: ['Edit post', 'Delete post'] });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
    expect(pressed).toEqual(['Delete post', 'Delete']);
  });

  it('waits for a menu button that loads late', async () => {
    wireLinkedIn([card(1)], { buttonDelayMs: 50 });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
  });

  it('presses only the button in the card’s "By" row, never a look-alike elsewhere in the card', async () => {
    const { pressed } = wireLinkedIn([card(1, { strayTrigger: true })]);

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
    expect(pressed).toEqual(['Delete post and article', 'Delete']);
  });

  it('takes no dropdown button without the overflow icon for the menu button', async () => {
    const { pressed } = wireLinkedIn([card(1, { rowLookAlike: true }), card(2, { trigger: false, rowLookAlike: true })]);
    const [first, second] = LinkedInAdapter.getPosts();

    expect(await LinkedInAdapter.deletePost(first)).toEqual({ status: 'deleted' });
    expect(await LinkedInAdapter.deletePost(second)).toEqual({ status: 'no-button', seen: [] });
    expect(pressed).toEqual(['Delete post and article', 'Delete']);
  });

  it('refuses a "By" row with two candidate buttons rather than pick one', async () => {
    const { pressed } = wireLinkedIn([card(1, { extraTrigger: true })]);

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'no-button', seen: [] });
    expect(pressed).toEqual([]);
  });

  it('presses nothing in a card that no longer holds the post', async () => {
    const { pressed } = wireLinkedIn([card(1)]);
    const [post] = LinkedInAdapter.getPosts();
    document.querySelector('[data-urn]').setAttribute('data-urn', urnOf(7));

    expect(await LinkedInAdapter.deletePost(post)).toEqual({ status: 'no-button', seen: [] });
    expect(pressed).toEqual([]);
  });

  it('says so when pressing the menu button opens nothing', async () => {
    const { pressed } = wireLinkedIn([card(1)], { deadButton: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'no-menu', seen: [] });
    expect(pressed).toEqual([]);
  });

  it('never presses a Delete post that was showing before its own press', async () => {
    const { pressed, openMenu } = wireLinkedIn([card(1)], { buttonDelayMs: 100, opensOnly: true });
    setTimeout(() => openMenu(1), 30);

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toMatchObject({ status: 'no-delete' });
    expect(pressed).toEqual([]);
  });

  it('never confirms a Delete that was showing before Delete post was pressed', async () => {
    const { pressed, openDialog, dialogOpen } = wireLinkedIn([card(1)], { buttonDelayMs: 100, noDialog: true });
    setTimeout(openDialog, 30);

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toMatchObject({ status: 'no-confirm' });
    expect(pressed).toEqual(['Delete post and article']);
    expect(dialogOpen()).toBe(false);
  });

  it('reports what the menu showed when it has no Delete post, and closes it', async () => {
    const { menuOpen } = wireLinkedIn([card(1)], { items: ['Edit post', 'Copy link to post'] });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'no-delete', seen: ['Edit post', 'Copy link to post'] });
    expect(menuOpen(1)).toBe(false);
  });

  it('presses only an item reading exactly one of the delete labels', async () => {
    const { pressed } = wireLinkedIn([card(1)], { items: ['Delete comment', 'Delete post draft'] });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'no-delete', seen: ['Delete comment', 'Delete post draft'] });
    expect(pressed).toEqual([]);
  });

  it('presses no delete item without the trash icon', async () => {
    const { pressed } = wireLinkedIn([card(1)], { deleteIcon: false });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toMatchObject({ status: 'no-delete' });
    expect(pressed).toEqual([]);
  });

  it('closes the menu with its own button when Escape does not', async () => {
    const { menuOpen } = wireLinkedIn([card(1)], { items: ['Edit post'], escapeCloses: false });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toMatchObject({ status: 'no-delete' });
    expect(menuOpen(1)).toBe(false);
  });

  it('counts a delete with nothing to confirm', async () => {
    wireLinkedIn([card(1)], { deleteFromMenu: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
  });

  it('presses only a primary button reading exactly Delete', async () => {
    const { pressed } = wireLinkedIn([card(1)], { confirmLabel: 'Delete and remove from featured' });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toMatchObject({ status: 'no-confirm' });
    expect(pressed).toEqual(['Delete post and article']);
  });

  it('never presses a Delete outside a dialog', async () => {
    const { pressed } = wireLinkedIn([card(1, { decoy: true })], { noDialog: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'no-confirm', seen: [] });
    expect(pressed).toEqual(['Delete post and article']);
  });

  it('reports a confirmed post that stays, and closes the dialog with its own Cancel', async () => {
    const { dialogOpen, pressed } = wireLinkedIn([card(1)], { confirmSticks: true, escapeCloses: false, strayCancel: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'not-gone' });
    expect(dialogOpen()).toBe(false);
    expect(pressed).toEqual(['Delete post and article', 'Delete', 'Cancel']);
  });

  it('does not take the success notice as proof: a post still on the list is not gone', async () => {
    wireLinkedIn([card(1)], { keepsPost: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'not-gone' });
  });

  it('does not count a post whose card leaves and comes straight back', async () => {
    wireLinkedIn([card(1)], { redrawn: true });

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'not-gone' });
    expect(urns(LinkedInAdapter.getPosts())).toEqual([urnOf(1)]);
  });

  it('closes a confirmation left open before starting, and never confirms it', async () => {
    const { pressed, openDialog } = wireLinkedIn([card(1)], { escapeCloses: false });
    openDialog();

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
    expect(pressed).toEqual(['Cancel', 'Delete post and article', 'Delete']);
  });

  it('closes another post’s open menu before starting', async () => {
    const { pressed, openMenu, menuOpen } = wireLinkedIn([card(1), card(2)]);
    openMenu(2);

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'deleted' });
    expect(menuOpen(2)).toBe(false);
    expect(pressed).toEqual(['Delete post and article', 'Delete']);
  });

  it('stops as blocked when a confirmation will not close', async () => {
    const { pressed, openDialog } = wireLinkedIn([card(1)], { escapeCloses: false });
    openDialog();
    document.querySelector('[data-test-dialog-secondary-btn]').remove();

    expect(await LinkedInAdapter.deletePost(LinkedInAdapter.getPosts()[0])).toEqual({ status: 'blocked', seen: ['Dismiss', 'Delete'] });
    expect(pressed).toEqual([]);
  });
});

describe('preview', () => {
  it('names the page, counts its posts and the others, and checks the first one’s menu button, pressing nothing', () => {
    const { pressed } = wireLinkedIn([card(1), card(2, { reshareOf: 'Someone Else' }), card(3)]);

    expect(LinkedInAdapter.preview()).toEqual({ name: PAGE, posts: 2, others: 1, firstButton: true });
    expect(pressed).toEqual([]);
  });

  it('says when the first post’s menu button cannot be found', () => {
    wireLinkedIn([card(1, { trigger: false })]);

    expect(LinkedInAdapter.preview()).toEqual({ name: PAGE, posts: 1, others: 0, firstButton: false });
  });

  it('says when the title does not name the page, counting every card as another’s', () => {
    wireLinkedIn([card(1)], { title: 'Feed | LinkedIn' });

    expect(LinkedInAdapter.preview()).toEqual({ name: null, posts: 0, others: 1, firstButton: null });
  });
});

describe('loadMore', () => {
  it('brings the last post into view so the next ones load', () => {
    wireLinkedIn([card(1)], { loadOnScroll: [2] });

    LinkedInAdapter.loadMore();

    expect(urns(LinkedInAdapter.getPosts())).toEqual([urnOf(1), urnOf(2)]);
  });

  it('presses the list’s own "Show more results", and no other button reading the same', () => {
    const { pressed } = wireLinkedIn([card(1)], { loadOnMore: [2], strayMore: true });

    LinkedInAdapter.loadMore();

    expect(pressed).toEqual(['Show more results']);
    expect(urns(LinkedInAdapter.getPosts())).toEqual([urnOf(1), urnOf(2)]);
  });

  it('presses no "Show more results" when two lists each show one, rather than pick', () => {
    const { pressed } = wireLinkedIn([card(1)], { loadOnMore: [2], secondList: true });

    LinkedInAdapter.loadMore();

    expect(pressed).toEqual([]);
  });
});
