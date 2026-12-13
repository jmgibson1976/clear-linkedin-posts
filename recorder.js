/**
 * Records how LinkedIn's page behaves while you delete one post by hand, so the automatic delete
 * is written against the real page rather than a guess. It never clicks anything.
 *
 * On start it describes the page: which elements carry a post's urn:li id (the post containers),
 * the lists of look-alike blocks a post list is made of (for when no id is on the page), the
 * controls inside the first post, and which pages and people the posts link to. Then, for each
 * click you make, it records the clicked element's path through the page, the controls, menus,
 * and dialogs that appear and the messages announced before the next press (within
 * APPEAR_WINDOW_MS), and what happens to the post you clicked in. On stop it notes how many posts
 * the list holds and what follows the last one, which shows how more posts load.
 *
 * Values that look like secrets are blanked, and links lose their query strings, so the report can
 * be pasted; it still holds names, the page's address, and the deleted post's id.
 */

const APPEAR_WINDOW_MS = 8000;
const POLL_MS = 400;
const PRESS_TO_CLICK_MS = 2000;
const MAX_RECORDING_MS = 10 * 60 * 1000;
const MAX_STEPS = 30;
const MAX_APPEARED = 40;
const VALUE_MAX = 100;
const CLASS_MAX = 120;
const DEEP_PATH_ENTRIES = 6;
const LIST_MIN_ITEMS = 3;
const LIST_ITEM_MIN_ELEMENTS = 20;

const POST_URN = /urn:li:(?:activity|share|ugcPost):\d+/i;
const ACTOR_PATH = /^(?:https:\/\/www\.linkedin\.com)?\/(company|showcase|school|in)\/([^/?#]+)/i;
const CONTROLS = [
  'button',
  'a[role]',
  '[role="button"]',
  '[role="menu"]',
  '[role="menuitem"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  'dialog',
  '[aria-haspopup]',
  '[aria-expanded]',
].join(', ');
const REGIONS = '[role="alert"], [role="status"], [aria-live]';
const ICONS = 'svg[data-test-icon], svg[icon-name], li-icon[type]';
const CONTAINER_HINT = /menu|dialog|modal|overlay|popover|popup|toast|dropdown/i;
const SHORT_ATTRS = /^(role|aria-.+|data-.+|icon-name|type|slot|name|id|href|open|disabled|popover|tabindex)$|author|actor|urn|post|menu|delete|overflow|action/i;
const SECRET_NAME = /csrf|token|secret|password|passwd|nonce|cookie|session|email|(^|[-_])(auth|key|sig|signature)($|[-_])/i;

function clip(value, max = VALUE_MAX) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** An attribute's value as the report shows it: secrets blanked, links without query or fragment. */
function safeValue(name, value) {
  if (SECRET_NAME.test(name)) return '[redacted]';
  const text = String(value);
  return clip(/^(https?:\/\/|\/)/i.test(text) ? text.replace(/[?#].*$/s, '') : text);
}

function attributesOf(el, keep) {
  const attrs = {};
  for (const { name, value } of el.attributes) {
    if (name !== 'class' && name !== 'style' && keep(name)) attrs[name] = safeValue(name, value);
  }
  return attrs;
}

function iconOf(el) {
  const icon = el.matches(ICONS) ? el : deepAll(el, ICONS)[0];
  return icon ? icon.getAttribute('data-test-icon') ?? icon.getAttribute('icon-name') ?? icon.getAttribute('type') : null;
}

/** Tag and classes, the shape LinkedIn's look-alike blocks share. */
function signature(el) {
  return `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').trim().split(/\s+/).sort().join('.')}`;
}

/**
 * A short, JSON-safe description of an element. `full` keeps every attribute but style; `deep`
 * adds its text and icon, which costs a walk of its subtree, so ancestors skip it.
 */
function describe(el, { full = false, deep = true } = {}) {
  const out = { tag: el.tagName.toLowerCase() };
  const cls = (el.getAttribute('class') ?? '').trim();
  if (cls) out.cls = clip(cls.replace(/\s+/g, ' '), CLASS_MAX);
  const attrs = attributesOf(el, (name) => full || SHORT_ATTRS.test(name));
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (deep) {
    const label = deepText(el, 80);
    if (label) out.label = clip(label, 60);
    const icon = iconOf(el);
    if (icon) out.icon = icon;
  }
  const shadow = shadowMode(el);
  if (shadow) out.shadow = shadow;
  if (!isShown(el)) out.hidden = true;
  return out;
}

/** The nearest menu- or dialog-like element at or above el, and how many levels up it is. */
function containerOf(el) {
  let depth = 0;
  for (let node = el; node && depth < 25; node = deepParent(node), depth += 1) {
    const role = node.getAttribute('role');
    if (role === 'menu' || role === 'dialog' || role === 'alertdialog' || node.tagName === 'DIALOG' || node.hasAttribute('popover')) {
      return { depth, ...describe(node, { deep: false }) };
    }
    if (depth > 0 && (CONTAINER_HINT.test(node.tagName) || CONTAINER_HINT.test(node.getAttribute('class') ?? ''))) {
      return { depth, ...describe(node, { deep: false }) };
    }
  }
  return null;
}

/** Tags (with their first two classes) from el up toward the document, marking where a shadow boundary is crossed. */
function ancestry(el, limit = 14) {
  const out = [];
  for (let node = el; node && out.length < limit; ) {
    const parent = node.parentNode;
    const classes = (node.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    out.push([node.tagName.toLowerCase(), ...classes].join('.'));
    if (parent && parent.nodeType === 11 && parent.host) {
      out.push(`#shadow-root(${parent.host.shadowRoot ? 'open' : 'closed'})`);
      node = parent.host;
    } else node = node.parentElement;
  }
  return out;
}

/** The post id (urn:li:activity|share|ugcPost:N) this element names in any attribute, or null. */
function postIdOf(el) {
  for (const { value } of el.attributes) {
    const match = POST_URN.exec(value);
    if (match) return match[0];
  }
  return null;
}

function controlsIn(el) {
  return deepAll(el, CONTROLS)
    .slice(0, MAX_APPEARED)
    .map((control) => ({ ...describe(control), ancestry: ancestry(control, 6) }));
}

/** Whether el is one of at least LIST_MIN_ITEMS look-alike siblings big enough to be a post. */
function isListItem(el) {
  const parent = el.parentElement;
  if (!parent) return false;
  const shape = signature(el);
  if ([...parent.children].filter((child) => signature(child) === shape).length < LIST_MIN_ITEMS) return false;
  return deepElements(el).length >= LIST_ITEM_MIN_ELEMENTS;
}

/** Lists of look-alike blocks, the largest first: how a post list is built when no post id is on the page. */
function listsIn(all) {
  const lists = [];
  for (const parent of all) {
    const groups = new Map();
    for (const child of parent.children) {
      const shape = signature(child);
      if (!groups.has(shape)) groups.set(shape, []);
      groups.get(shape).push(child);
    }
    for (const [shape, items] of groups) {
      if (items.length < LIST_MIN_ITEMS || deepElements(items[0]).length < LIST_ITEM_MIN_ELEMENTS) continue;
      lists.push({ parent, shape, items });
    }
  }
  return lists.sort((a, b) => b.items.length - a.items.length);
}

/**
 * The highest ancestor of el (below body) for which count() is 1, provided some ancestor above it
 * counts more: the block that holds el and nothing like it. Null when nothing above counts more.
 */
function highestHolding(el, count) {
  let best = null;
  for (let node = deepParent(el); node && node !== document.body && node !== document.documentElement; node = deepParent(node)) {
    if (count(node) !== 1) return best;
    best = node;
  }
  return null;
}

function controlShape(el) {
  return `${signature(el)}|${el.getAttribute('aria-label') ?? ''}`;
}

/** The block around the clicked control that holds no other control shaped like it: the post, when its id sits beside the menu. */
function aroundControl(elements) {
  const control = elements.find((el) => el.matches(CONTROLS));
  if (!control) return null;
  const shape = controlShape(control);
  return highestHolding(control, (node) => deepAll(node, CONTROLS).filter((el) => controlShape(el) === shape).length);
}

/** The distinct post ids named inside el, in attributes first, then in links. */
function postIdsIn(el) {
  const inside = deepElements(el);
  const fromAttrs = inside.filter((node) => node.tagName !== 'A').map(postIdOf).filter(Boolean);
  const ids = fromAttrs.length ? fromAttrs : inside.filter((node) => node.tagName === 'A').map((a) => POST_URN.exec(a.getAttribute('href') ?? '')?.[0]).filter(Boolean);
  return [...new Set(ids)];
}

/** A click inside a closed shadow root reaches the page as a click on its host; look inside at the click's point. */
function insideClosed(target, event) {
  let el = target;
  for (let depth = 0; depth < 5 && shadowMode(el) === 'closed'; depth += 1) {
    const shadow = shadowRootOf(el);
    const found = typeof shadow.elementFromPoint === 'function' ? shadow.elementFromPoint(event.clientX, event.clientY) : null;
    if (!found || found === el) break;
    el = found;
  }
  return el === target ? null : { ...describe(el), ancestry: ancestry(el, 8) };
}

function outermostPosts(all) {
  const containers = all.filter((el) => el.tagName !== 'A' && postIdOf(el));
  const insidePost = new Set();
  for (const container of containers) for (const el of deepElements(container)) insidePost.add(el);
  return { containers, insidePost, outermost: containers.filter((el) => !insidePost.has(el)) };
}

function actorLinksIn(el) {
  return deepAll(el, 'a[href]').filter((a) => ACTOR_PATH.test(a.getAttribute('href')));
}

function actorKey(a) {
  const [, kind, id] = ACTOR_PATH.exec(a.getAttribute('href'));
  return `${kind.toLowerCase()}/${id}`;
}

function describePage(root) {
  const all = deepElements(root);
  const { containers, insidePost, outermost } = outermostPosts(all);

  const byShape = new Map();
  for (const el of containers) {
    const key = `${el.tagName.toLowerCase()} ${(el.getAttribute('class') ?? '').trim().split(/\s+/)[0]}`.trim();
    const entry = byShape.get(key) ?? { shape: key, count: 0, outermost: 0, attrNames: new Set(), sample: describe(el, { full: true, deep: false }) };
    entry.count += 1;
    if (!insidePost.has(el)) entry.outermost += 1;
    for (const { name } of el.attributes) entry.attrNames.add(name);
    byShape.set(key, entry);
  }

  const lists = listsIn(all);
  const actorCounts = {};
  for (const el of outermost.length ? outermost : lists[0]?.items ?? []) {
    const first = actorLinksIn(el)[0];
    if (!first) continue;
    const key = actorKey(first);
    actorCounts[key] = (actorCounts[key] ?? 0) + 1;
  }

  const aroundFirst = outermost[0] ? highestHolding(outermost[0], (node) => outermost.filter((el) => deepContains(node, el)).length) : null;
  const first = aroundFirst ?? outermost[0] ?? lists[0]?.items[0];
  const firstPost = first
    ? {
        foundBy: outermost[0] ? 'urn' : 'list',
        ...describe(first, { full: true, deep: false }),
        ...(aroundFirst ? { postIdOn: { ...describe(outermost[0], { full: true, deep: false }), ancestry: ancestry(outermost[0], 6) } } : {}),
        ancestry: ancestry(first),
        text: clip(deepText(first, 400), 300),
        controls: controlsIn(first),
        actorLinks: actorLinksIn(first).slice(0, 8).map((a) => describe(a)),
      }
    : null;

  const shadowHosts = {};
  for (const el of all) {
    const mode = shadowMode(el);
    if (!mode) continue;
    const key = `${el.tagName.toLowerCase()} (${mode})`;
    shadowHosts[key] = (shadowHosts[key] ?? 0) + 1;
  }

  const pageLinks = {};
  for (const a of all) {
    if (a.tagName !== 'A' || insidePost.has(a) || !ACTOR_PATH.test(a.getAttribute('href') ?? '')) continue;
    const key = actorKey(a);
    if (key.startsWith('company/')) pageLinks[key] = (pageLinks[key] ?? 0) + 1;
  }

  return {
    elements: all.length,
    title: clip(document.title, 120),
    postContainers: [...byShape.values()].map(({ attrNames, ...rest }) => ({ ...rest, attrNames: [...attrNames] })),
    lists: lists.slice(0, 5).map(({ parent, shape, items }) => ({
      parent: describe(parent, { deep: false }),
      ancestry: ancestry(parent, 8),
      itemShape: clip(shape, CLASS_MAX),
      items: items.length,
      itemsWithPostId: items.filter((item) => postIdOf(item) || deepElements(item).some((el) => el.tagName !== 'A' && postIdOf(el))).length,
      sample: describe(items[0], { full: true, deep: false }),
    })),
    actorCounts,
    firstPost,
    pageLinks,
    shadowHosts,
  };
}

/** How long the list is when the recording stops, and what follows its last post (how more posts load). */
function describeEnd(root, win) {
  const all = deepElements(root);
  const { outermost } = outermostPosts(all);
  const lists = listsIn(all);
  const lastId = outermost.at(-1);
  const last = (lastId && highestHolding(lastId, (node) => outermost.filter((el) => deepContains(node, el)).length)) ?? lastId ?? lists[0]?.items.at(-1);
  const after = last
    ? all.filter((el) => el.matches(CONTROLS) && isShown(el) && !deepContains(last, el) && last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    : [];
  const scroller = document.scrollingElement;
  return {
    posts: outermost.length,
    largestList: lists[0]?.items.length ?? 0,
    controlsAfterLastPost: after.slice(0, 10).map((el) => describe(el)),
    scroll: scroller ? { top: Math.round(scroller.scrollTop), height: scroller.scrollHeight, viewport: win.innerHeight } : null,
  };
}

function createRecorder({ root = document, win = window, now = () => Date.now(), clockMs = () => performance.now() } = {}) {
  let recording = false;
  let startedAt = 0;
  let startPath = null;
  let page = null;
  let end = null;
  let steps = [];
  let post = null;
  let pressed = null;
  let timer = null;
  let timing = null;

  function measure(key, fn) {
    const begun = clockMs();
    const out = fn();
    timing[key] = Math.max(timing[key] ?? 0, Math.round(clockMs() - begun));
    return out;
  }

  /** What is on screen now: the shown controls, and what each announcement region says. */
  function snapshot(all) {
    return {
      controls: new Set(all.filter((el) => el.matches(CONTROLS) && isShown(el))),
      regions: new Map(all.filter((el) => el.matches(REGIONS)).map((el) => [el, deepText(el, 200)])),
    };
  }

  // With a post id, links to the post anywhere on the page count; without one, the links inside the post.
  function postLinks(all) {
    if (post.id) return all.filter((el) => el.tagName === 'A' && POST_URN.exec(el.getAttribute('href') ?? '')?.[0] === post.id);
    return post.el.isConnected ? deepAll(post.el, 'a[href]') : [];
  }

  function postState(all) {
    const changed = {};
    for (const { name, value } of post.el.attributes) {
      if (name !== 'class' && name !== 'style' && post.attrs[name] !== value) changed[name] = safeValue(name, value);
    }
    for (const name of Object.keys(post.attrs)) if (!post.el.hasAttribute(name)) changed[name] = null;
    return {
      connected: post.el.isConnected,
      shown: isShown(post.el),
      linksShown: postLinks(all).filter(isShown).length,
      saysDeleted: /\b(deleted|removed)\b/i.test(deepText(post.el, 2000)),
      ...(Object.keys(changed).length ? { changedAttrs: changed } : {}),
    };
  }

  /** Gone by change from how the post looked at the first click, never by an absolute reading alone. */
  function isGone(state) {
    const first = post.states[0];
    if (!state.connected) return true;
    if (first.shown && !state.shown) return true;
    return first.linksShown > 0 && state.linksShown === 0;
  }

  function watch(step, all, at) {
    for (const el of all) {
      if (step.appeared.length >= MAX_APPEARED) break;
      if (step.before.controls.has(el) || step.seen.has(el) || !el.matches(CONTROLS) || !isShown(el)) continue;
      step.seen.add(el);
      step.appeared.push({ afterMs: at - step.pressedAt, ...describe(el), ancestry: ancestry(el, 10), container: containerOf(el) });
    }
    for (const el of all) {
      if (step.announced.length >= MAX_APPEARED || !el.matches(REGIONS)) continue;
      const text = deepText(el, 200);
      if (!text || text === step.before.regions.get(el) || step.said.get(el) === text) continue;
      step.said.set(el, text);
      step.announced.push({ afterMs: at - step.pressedAt, ...describe(el, { deep: false }), text: clip(text) });
    }
  }

  function tick() {
    const at = now();
    const step = steps.at(-1);
    const watching = step && !step.closed && at - step.pressedAt <= APPEAR_WINDOW_MS;
    if (watching || post) {
      measure('slowestTickMs', () => {
        const all = deepElements(root);
        if (watching) watch(step, all, at);
        if (post) {
          const state = postState(all);
          const key = JSON.stringify(state);
          if (key !== post.lastKey) {
            post.lastKey = key;
            post.states.push({ atMs: at - startedAt, ...state });
          }
        }
      });
      timing.ticks += 1;
    }
    if (recording && at - startedAt > MAX_RECORDING_MS) stop();
  }

  // Only the latest click watches, and only until the next press: what appears is its doing.
  function closeLatest() {
    tick();
    const last = steps.at(-1);
    if (last) last.closed = true;
  }

  // Some menus open on press rather than on click, so what was on screen is taken at the press.
  function onPress() {
    closeLatest();
    pressed = measure('slowestPressMs', () => ({ at: now(), ...snapshot(deepElements(root)) }));
  }

  /**
   * The post is the outermost element on the click's path naming a post id; failing that, the
   * block around the clicked control holding no other control like it; failing that, the nearest
   * look-alike list item.
   */
  function startTracking(elements) {
    const id = elements.map((el) => (el.tagName === 'A' ? null : postIdOf(el))).find(Boolean);
    const byId = id ? elements.filter((el) => el.tagName !== 'A' && postIdOf(el) === id).at(-1) : null;
    const byControl = byId ? null : aroundControl(elements);
    const container = byId ?? byControl ?? elements.find((el) => el !== document.body && el !== document.documentElement && isListItem(el));
    if (!container) return;
    const attrs = {};
    for (const { name, value } of container.attributes) attrs[name] = value;
    const idsInside = byId ? [id] : postIdsIn(container);
    post = {
      el: container,
      id: idsInside.length === 1 ? idsInside[0] : null,
      idsInside: idsInside.slice(0, 5),
      trackedBy: byId ? 'urn' : byControl ? 'control' : 'list',
      ancestry: ancestry(container),
      attrs,
      controls: controlsIn(container),
      lastKey: null,
      states: [],
    };
  }

  function onClick(event) {
    if (steps.length >= MAX_STEPS) return;
    const path = event.composedPath().filter((node) => node.nodeType === 1 || node.nodeType === 11);
    const elements = path.filter((node) => node.nodeType === 1);
    const target = elements[0];
    if (!target) return;
    const fromPress = pressed && now() - pressed.at <= PRESS_TO_CLICK_MS ? pressed : null;
    pressed = null;
    if (!fromPress) closeLatest();
    if (!post) measure('trackMs', () => startTracking(elements));
    const inside = insideClosed(target, event);
    let deepEntries = 0;
    steps.push({
      pressedAt: fromPress?.at ?? now(),
      clicked: describe(target),
      ...(inside ? { clickedInside: inside } : {}),
      path: path.slice(0, 30).map((node) => {
        if (node.nodeType === 11) return `#shadow-root(${node.host?.shadowRoot ? 'open' : 'closed'})`;
        deepEntries += 1;
        return describe(node, { deep: deepEntries <= DEEP_PATH_ENTRIES });
      }),
      inTrackedPost: post ? elements.includes(post.el) : false,
      container: containerOf(target),
      before: fromPress ?? snapshot(deepElements(root)),
      seen: new Set(),
      said: new Map(),
      appeared: [],
      announced: [],
    });
    tick();
  }

  function start() {
    if (recording) return { ok: false, reason: 'already recording' };
    recording = true;
    startedAt = now();
    startPath = location.pathname;
    steps = [];
    post = null;
    end = null;
    pressed = null;
    timing = { ticks: 0 };
    page = measure('describeMs', () => describePage(root));
    win.addEventListener('pointerdown', onPress, true);
    win.addEventListener('click', onClick, true);
    timer = setInterval(tick, POLL_MS);
    return { ok: true };
  }

  function stop() {
    if (!recording) return { ok: false, reason: 'not recording' };
    recording = false;
    tick();
    end = measure('describeEndMs', () => describeEnd(root, win));
    win.removeEventListener('pointerdown', onPress, true);
    win.removeEventListener('click', onClick, true);
    clearInterval(timer);
    timer = null;
    return { ok: true };
  }

  function summary() {
    return {
      recording,
      clicks: steps.length,
      postGone: post?.states.length ? isGone(post.states.at(-1)) : null,
      hasReport: page !== null,
    };
  }

  function report() {
    if (!page) return null;
    return {
      recorder: 'linkedin-1',
      path: startPath,
      closedShadowReadable: typeof globalThis.chrome?.dom?.openOrClosedShadowRoot === 'function',
      timing,
      page,
      steps: steps.map(({ pressedAt, before, seen, said, closed, ...rest }) => ({ atMs: pressedAt - startedAt, ...rest })),
      post: post
        ? {
            tag: post.el.tagName.toLowerCase(),
            id: post.id,
            idsInside: post.idsInside,
            trackedBy: post.trackedBy,
            ancestry: post.ancestry,
            attrs: Object.fromEntries(
              Object.entries(post.attrs)
                .filter(([name]) => name !== 'style')
                .map(([name, value]) => [name, name === 'class' ? clip(value, CLASS_MAX) : safeValue(name, value)]),
            ),
            controls: post.controls,
            states: post.states,
            gone: post.states.length ? isGone(post.states.at(-1)) : null,
          }
        : null,
      end,
    };
  }

  return { start, stop, summary, report, tick };
}

if (typeof module !== 'undefined') {
  module.exports = { createRecorder, describe, describePage, safeValue, signature, APPEAR_WINDOW_MS, POLL_MS, MAX_STEPS };
}
