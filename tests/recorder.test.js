// The recorder, watching a delete done by hand on a stand-in page built the way LinkedIn builds
// its pages: plain divs with classes and generated ember ids, no custom elements. The menu item is
// the one pasted from the live page (a div with role="button" and a trash icon in a list item); the
// rest (post id, confirmation, toast) is what the recorder exists to find out, so the stand-in
// tries both a post that carries an urn:li id and one that does not, and mounts its dialog
// elsewhere in the document.
const linkedin = require('../linkedin');

Object.assign(global, linkedin);
const { createRecorder, APPEAR_WINDOW_MS, POLL_MS } = require('../recorder');

const closedRoots = new WeakMap();
const attachShadow = Element.prototype.attachShadow;
const getClientRects = Element.prototype.getClientRects;

// Chrome's chrome.dom.openOrClosedShadowRoot, which refuses anything but an HTML element (an svg throws).
function chromeOpenOrClosed(el) {
  if (!(el instanceof HTMLElement)) throw new TypeError('Error in invocation of dom.openOrClosedShadowRoot(HTMLElement element)');
  return closedRoots.get(el) ?? null;
}

let clock;
let recorder;

function advance(ms) {
  clock += ms;
  jest.advanceTimersByTime(ms);
}

function press(el, { pressOnly = false } = {}) {
  el.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  if (!pressOnly) el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

function item(icon, label) {
  return `<li><div role="button" id="ember9${label.length}" class="artdeco-dropdown__item artdeco-dropdown__item--is-dropdown ember-view" tabindex="0"><svg role="none" aria-hidden="true" data-test-icon="${icon}"></svg> ${label} </div></li>`;
}

function post(n, { urn = true } = {}) {
  const id = `urn:li:activity:7000${n}`;
  return `
    <div class="org-update-card ember-view" id="ember1${n}" ${urn ? `data-urn="${id}"` : ''} data-tracking-token="s3cret">
     <div class="org-update-card__inner">
      <div class="org-update-card__header">
        <span class="header-item">By Sample Person</span><span class="header-item">12/12/2026</span>
        <span class="header-item"><div class="artdeco-dropdown org-update-actions-dropdown ember-view">
          <button class="artdeco-dropdown__trigger artdeco-button--tertiary" aria-expanded="false" aria-label="Open control menu" id="ember2${n}"><svg data-test-icon="overflow-web-ios-medium"></svg></button>
          <div class="artdeco-dropdown__content" hidden>
            <ul>${item('edit-medium', 'Edit post')}${item('trash-medium', 'Delete post and article')}${item('link-medium', 'Copy link to post')}</ul>
          </div>
        </div></span>
      </div>
      <div class="update-components-actor"><a href="/company/sample/?trk=actor">Sample Page</a><span>9 followers</span></div>
      <div class="update-components-text"><span>Post ${n} text</span></div>
      ${urn ? `<a class="update-components-actor__sub-description" href="/feed/update/${id}/?utm_source=share">9h</a>` : ''}
      <div class="social-actions"><button>Like</button><button>Comment</button><button>Repost</button></div>
      <div class="boost-banner"><button>Boost</button></div>
     </div>
    </div>`;
}

// The layout the live admin list appears to use: the … sits in a "By … • date" row above the post,
// the element carrying the post's id is beside that row, and the first card is boosted (an extra
// class and a Boost banner), so it does not look like the others.
function adminPost(n) {
  const id = `urn:li:activity:7000${n}`;
  return `
    <div class="org-page-post-card ember-view${n === 1 ? ' org-page-post-card--boosted' : ''}" id="ember1${n}">
      ${n === 1 ? '<div class="boost-banner"><span>Get more impressions by boosting this post.</span><button>Boost</button></div>' : ''}
      <div class="org-update-card__header">
        <span class="header-item">By Sample Person</span><span class="header-item">12/12/2026</span>
        <span class="header-item"><div class="artdeco-dropdown org-update-actions-dropdown ember-view">
          <button class="artdeco-dropdown__trigger artdeco-button--tertiary" aria-expanded="false" aria-label="Open control menu" id="ember2${n}"><svg data-test-icon="overflow-web-ios-medium"></svg></button>
          <div class="artdeco-dropdown__content" hidden>
            <ul>${item('edit-medium', 'Edit post')}${item('trash-medium', 'Delete post and article')}${item('link-medium', 'Copy link to post')}</ul>
          </div>
        </div></span>
      </div>
      <div class="feed-shared-update-v2" data-urn="${id}">
        <div class="update-components-actor"><a href="/company/sample/">Sample Page</a><span>9 followers</span></div>
        <div class="update-components-text"><span>Post ${n} text</span></div>
        <a href="/feed/update/${id}/">9h</a>
        <div class="social-actions"><button>Like</button><button>Comment</button><button>Repost</button></div>
      </div>
      <div class="comments-box"><button>Comment as Sample Page</button></div>
    </div>`;
}

function buildPage({ urn = true, posts = 4, opensOnPress = false, layout = 'card' } = {}) {
  const CARD = layout === 'admin' ? '.org-page-post-card' : '.org-update-card';
  const cards = Array.from({ length: posts }, (_, i) => (layout === 'admin' ? adminPost(i + 1) : post(i + 1, { urn })));
  document.body.innerHTML = `
    <header><a href="/company/sample/?trk=nav">Sample Page</a></header>
    <main>
      <div class="org-page-posts">${cards.join('')}</div>
      <button class="scaffold-finite-scroll__load-button">Show more results</button>
    </main>
    <div id="artdeco-modal-outlet"></div>
    <div class="artdeco-toasts" aria-live="polite"></div>`;

  let pending = null;
  const triggers = [...document.querySelectorAll(CARD)].map((card) => {
    const trigger = card.querySelector('.artdeco-dropdown__trigger');
    const content = card.querySelector('.artdeco-dropdown__content');
    trigger.addEventListener(opensOnPress ? 'pointerdown' : 'click', () => {
      content.hidden = !content.hidden;
      trigger.setAttribute('aria-expanded', String(!content.hidden));
    });
    const del = [...content.querySelectorAll('[role="button"]')].find((el) => el.textContent.includes('Delete'));
    del.addEventListener(opensOnPress ? 'pointerdown' : 'click', () => {
      content.hidden = true;
      pending = card;
      // The confirmation is mounted elsewhere in the document, not in the post.
      document.getElementById('artdeco-modal-outlet').innerHTML = `
        <div class="artdeco-modal-overlay"><div role="alertdialog" class="artdeco-modal" aria-labelledby="dialog-header">
          <h2 id="dialog-header">Delete post?</h2><p>Are you sure you want to permanently remove this post from LinkedIn?</p>
          <button class="artdeco-modal__dismiss" aria-label="Dismiss"><svg data-test-icon="close-medium"></svg></button>
          <button class="artdeco-button--secondary">Cancel</button><button class="artdeco-button--primary">Delete</button>
        </div></div>`;
      document.querySelector('.artdeco-button--primary').addEventListener('click', () => {
        document.getElementById('artdeco-modal-outlet').innerHTML = '';
        pending.remove();
        document.querySelector('.artdeco-toasts').textContent = 'Post deleted.';
      });
    });
    return trigger;
  });

  const deleteItem = (i = 0) => [...document.querySelectorAll(CARD)][i].querySelectorAll('[role="button"]')[1];
  const confirm = () => document.querySelector('.artdeco-button--primary');
  return { triggers, deleteItem, confirm };
}

function deleteFirst(page) {
  press(page.triggers[0]);
  advance(POLL_MS);
  press(page.deleteItem());
  advance(POLL_MS);
  press(page.confirm());
  advance(POLL_MS);
}

beforeAll(() => {
  Element.prototype.attachShadow = function (init) {
    const root = attachShadow.call(this, init);
    if (init.mode === 'closed') closedRoots.set(this, root);
    return root;
  };
  // jsdom lays nothing out: an element has a box unless it, or anything above it, is hidden.
  Element.prototype.getClientRects = function () {
    for (let node = this; node; node = linkedin.deepParent(node)) if (node.hidden || node.hasAttribute('data-unmeasurable')) return [];
    return this.isConnected ? [{}] : [];
  };
});

afterAll(() => {
  Element.prototype.attachShadow = attachShadow;
  Element.prototype.getClientRects = getClientRects;
});

beforeEach(() => {
  jest.useFakeTimers();
  clock = 0;
  global.chrome = { dom: { openOrClosedShadowRoot: chromeOpenOrClosed } };
  recorder = createRecorder({ now: () => clock });
});

afterEach(() => {
  recorder.stop();
  jest.useRealTimers();
  delete global.chrome;
});

describe('describing the page', () => {
  it('finds the posts by their urn:li ids, the list they form, who they are by, and the first one’s controls', () => {
    buildPage();
    recorder.start();

    const { page } = recorder.report();

    expect(page.postContainers).toEqual([expect.objectContaining({ shape: 'div org-update-card', count: 4, outermost: 4, attrNames: expect.arrayContaining(['data-urn', 'id']) })]);
    expect(page.lists).toEqual([expect.objectContaining({ items: 4, itemsWithPostId: 4, parent: { tag: 'div', cls: 'org-page-posts' } })]);
    expect(page.actorCounts).toEqual({ 'company/sample': 4 });
    expect(page.pageLinks).toEqual({ 'company/sample': 1 });
    expect(page.firstPost).toMatchObject({ foundBy: 'urn', tag: 'div', attrs: expect.objectContaining({ 'data-urn': 'urn:li:activity:70001' }) });
    expect(page.firstPost.text).toMatch(/^By Sample Person/);
    expect(page.firstPost.controls).toContainEqual(
      expect.objectContaining({ tag: 'button', cls: expect.stringContaining('artdeco-dropdown__trigger'), attrs: expect.objectContaining({ 'aria-label': 'Open control menu', 'aria-expanded': 'false' }), icon: 'overflow-web-ios-medium' }),
    );
    expect(page.firstPost.controls).toContainEqual(expect.objectContaining({ attrs: expect.objectContaining({ role: 'button' }), label: 'Delete post and article', icon: 'trash-medium', hidden: true }));
  });

  it('finds the post list from its look-alike blocks when no post carries an id', () => {
    buildPage({ urn: false });
    recorder.start();

    const { page } = recorder.report();

    expect(page.postContainers).toEqual([]);
    expect(page.lists[0]).toMatchObject({ items: 4, itemsWithPostId: 0, itemShape: expect.stringContaining('org-update-card') });
    expect(page.firstPost).toMatchObject({ foundBy: 'list', attrs: expect.objectContaining({ id: 'ember11' }) });
    expect(page.actorCounts).toEqual({ 'company/sample': 4 });
  });

  it('describes the whole card around the post’s id when the menu sits beside it, not in it', () => {
    buildPage({ layout: 'admin' });
    recorder.start();

    const { page } = recorder.report();

    expect(page.postContainers).toEqual([expect.objectContaining({ shape: 'div feed-shared-update-v2', count: 4, outermost: 4 })]);
    expect(page.firstPost).toMatchObject({ foundBy: 'urn', attrs: expect.objectContaining({ id: 'ember11' }), postIdOn: { attrs: expect.objectContaining({ 'data-urn': 'urn:li:activity:70001' }) } });
    expect(page.firstPost.cls).toContain('org-page-post-card--boosted');
    expect(page.firstPost.controls).toContainEqual(expect.objectContaining({ attrs: expect.objectContaining({ 'aria-label': 'Open control menu' }) }));
    expect(page.firstPost.controls).toContainEqual(expect.objectContaining({ tag: 'button', label: 'Boost' }));
  });

  it('reads controls through a closed shadow root, should any part of the page use one', () => {
    buildPage();
    const holder = document.createElement('x-actions');
    document.querySelector('.org-update-card').append(holder);
    holder.attachShadow({ mode: 'closed' }).innerHTML = '<button aria-label="Hidden away">Hidden away</button>';
    recorder.start();

    const button = recorder.report().page.firstPost.controls.find((c) => c.label === 'Hidden away');
    expect(button.ancestry).toContain('#shadow-root(closed)');
    expect(recorder.report().page.shadowHosts).toEqual({ 'x-actions (closed)': 1 });
  });
});

describe('recording a delete', () => {
  it('records the menu item, the confirmation mounted elsewhere, the toast, and the post going away', () => {
    const page = buildPage();
    recorder.start();

    deleteFirst(page);

    const { steps, post } = recorder.report();
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatchObject({ clicked: { tag: 'button', attrs: expect.objectContaining({ 'aria-label': 'Open control menu' }) }, inTrackedPost: true });
    expect(steps[0].appeared).toContainEqual(
      expect.objectContaining({ attrs: expect.objectContaining({ role: 'button' }), label: 'Delete post and article', icon: 'trash-medium', container: expect.objectContaining({ cls: 'artdeco-dropdown__content' }) }),
    );
    expect(steps[1]).toMatchObject({ clicked: { label: 'Delete post and article' }, inTrackedPost: true });
    expect(steps[1].appeared).toContainEqual(expect.objectContaining({ tag: 'button', label: 'Delete', container: expect.objectContaining({ attrs: expect.objectContaining({ role: 'alertdialog' }) }) }));
    expect(steps[1].appeared).toContainEqual(expect.objectContaining({ tag: 'div', attrs: expect.objectContaining({ role: 'alertdialog', 'aria-labelledby': 'dialog-header' }) }));
    expect(steps[2]).toMatchObject({ clicked: { tag: 'button', label: 'Delete' }, inTrackedPost: false });
    expect(steps[2].announced).toEqual([expect.objectContaining({ attrs: { 'aria-live': 'polite' }, text: 'Post deleted.' })]);

    expect(post).toMatchObject({ tag: 'div', id: 'urn:li:activity:70001', trackedBy: 'urn', gone: true });
    expect(post.ancestry[0]).toBe('div.org-update-card.ember-view');
    expect(post.states[0]).toMatchObject({ connected: true, shown: true, linksShown: 1 });
    expect(post.states.at(-1)).toMatchObject({ connected: false, linksShown: 0 });
    expect(recorder.summary()).toMatchObject({ recording: true, clicks: 3, postGone: true });
  });

  it('tracks the boosted first card, whose id sits beside its menu, as the post', () => {
    const page = buildPage({ layout: 'admin' });
    recorder.start();

    deleteFirst(page);

    const { post, steps } = recorder.report();
    expect(post).toMatchObject({ trackedBy: 'control', id: 'urn:li:activity:70001', idsInside: ['urn:li:activity:70001'], attrs: expect.objectContaining({ id: 'ember11' }), gone: true });
    expect(post.states[0]).toMatchObject({ connected: true, shown: true, linksShown: 1 });
    expect(steps[0].inTrackedPost).toBe(true);
  });

  it('tracks the post around the clicked menu button when no post carries an id', () => {
    const page = buildPage({ urn: false });
    recorder.start();

    deleteFirst(page);

    expect(recorder.report().post).toMatchObject({ id: null, idsInside: [], trackedBy: 'control', attrs: expect.objectContaining({ id: 'ember11' }), gone: true });
    expect(recorder.report().post.states[0]).toMatchObject({ connected: true, shown: true, linksShown: 1 });
  });

  it('tracks the post by its place in the list when the first click is on no control', () => {
    buildPage({ urn: false });
    recorder.start();

    press(document.querySelector('.header-item'));
    advance(POLL_MS);

    expect(recorder.report().post).toMatchObject({ trackedBy: 'list', attrs: expect.objectContaining({ id: 'ember11' }) });
  });

  it('does not take the whole page for the post when the clicked control is the only one of its kind', () => {
    buildPage({ urn: false });
    const only = document.createElement('button');
    only.setAttribute('aria-label', 'Only one');
    document.querySelector('.org-update-card .social-actions').append(only);
    recorder.start();

    press(only);
    advance(POLL_MS);

    expect(recorder.report().post).toMatchObject({ trackedBy: 'list', attrs: expect.objectContaining({ id: 'ember11' }) });
  });

  it('notes on stop how many posts are left and what follows the last one', () => {
    const page = buildPage();
    recorder.start();
    deleteFirst(page);

    recorder.stop();

    expect(recorder.report().end).toMatchObject({ posts: 3, largestList: 3 });
    expect(recorder.report().end.controlsAfterLastPost).toEqual([expect.objectContaining({ tag: 'button', label: 'Show more results' })]);
  });

  it('measures what follows the last post from its whole card, when its id sits beside the menu', () => {
    const page = buildPage({ layout: 'admin' });
    recorder.start();
    deleteFirst(page);

    recorder.stop();

    expect(recorder.report().end).toMatchObject({ posts: 3 });
    expect(recorder.report().end.controlsAfterLastPost).toEqual([expect.objectContaining({ tag: 'button', label: 'Show more results' })]);
  });

  it('does not call a post gone that never measured as shown', () => {
    const { triggers } = buildPage();
    document.querySelector('.org-update-card').setAttribute('data-unmeasurable', '');
    recorder.start();

    press(triggers[0]);
    advance(POLL_MS);

    expect(recorder.report().post.states[0]).toMatchObject({ connected: true, shown: false });
    expect(recorder.summary().postGone).toBe(false);
  });

  it('blanks values that look like secrets and drops query strings from links', () => {
    const page = buildPage();
    recorder.start();
    deleteFirst(page);

    const text = JSON.stringify(recorder.report());

    expect(recorder.report().page.postContainers[0].sample.attrs['data-tracking-token']).toBe('[redacted]');
    expect(recorder.report().page.firstPost.actorLinks[0].attrs.href).toBe('/company/sample/');
    expect(text).not.toMatch(/s3cret|utm_source|trk=/);
  });

  it('reports how long its page walks took', () => {
    const { triggers } = buildPage();
    recorder.start();
    press(triggers[0]);
    advance(POLL_MS);
    recorder.stop();

    expect(recorder.report().timing).toEqual({
      describeMs: expect.any(Number),
      describeEndMs: expect.any(Number),
      trackMs: expect.any(Number),
      slowestPressMs: expect.any(Number),
      slowestTickMs: expect.any(Number),
      ticks: expect.any(Number),
    });
  });

  it('catches a menu that opens on press rather than on click', () => {
    const { triggers } = buildPage({ opensOnPress: true });
    recorder.start();

    press(triggers[0]);
    advance(POLL_MS);

    expect(recorder.report().steps[0].appeared).toContainEqual(expect.objectContaining({ label: 'Delete post and article' }));
  });

  it('credits what appears after a press to that press, not to the click before it', () => {
    const { triggers, deleteItem } = buildPage({ opensOnPress: true });
    recorder.start();

    press(triggers[0]);
    advance(POLL_MS);
    press(deleteItem(), { pressOnly: true });
    advance(POLL_MS);
    deleteItem().dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    advance(POLL_MS);

    const { steps } = recorder.report();
    expect(steps[0].appeared).not.toContainEqual(expect.objectContaining({ attrs: expect.objectContaining({ role: 'alertdialog' }) }));
    expect(steps[1].appeared).toContainEqual(expect.objectContaining({ attrs: expect.objectContaining({ role: 'alertdialog' }) }));
  });

  it('lists only what appeared within the window after each press', () => {
    const { triggers } = buildPage();
    const content = document.querySelector('.artdeco-dropdown__content');
    recorder.start();

    press(triggers[0]);
    content.hidden = true;
    advance(APPEAR_WINDOW_MS + POLL_MS);
    content.hidden = false;
    advance(POLL_MS);

    expect(recorder.report().steps[0].appeared).toEqual([]);
  });
});

describe('starting and stopping', () => {
  it('stops listening when stopped, and starts fresh the next time', () => {
    const { triggers } = buildPage();
    recorder.start();
    press(triggers[0]);
    recorder.stop();

    press(triggers[1]);
    expect(recorder.summary()).toMatchObject({ recording: false, clicks: 1, hasReport: true });

    recorder.start();
    expect(recorder.report()).toMatchObject({ steps: [], post: null, end: null });
  });

  it('refuses a second start while recording', () => {
    buildPage();
    expect(recorder.start()).toEqual({ ok: true });
    expect(recorder.start()).toEqual({ ok: false, reason: 'already recording' });
  });

  it('has no report before the first recording', () => {
    expect(recorder.report()).toBeNull();
    expect(recorder.summary()).toEqual({ recording: false, clicks: 0, postGone: null, hasReport: false });
  });

  it('stops by itself after ten minutes', () => {
    buildPage();
    recorder.start();
    advance(10 * 60 * 1000 + POLL_MS);
    expect(recorder.summary().recording).toBe(false);
  });
});
