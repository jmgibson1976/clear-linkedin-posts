// The delete loop, driven through createClearer with a fake adapter and instant sleeps.

let createClearer;
let MAX_EMPTY_SCROLLS;
let MAX_FAILURES_IN_A_ROW;
let MAX_MISSES_BEFORE_ANY_DELETE;
let MAX_MISSES_IN_A_ROW;

beforeAll(() => {
  global.log = jest.fn();
  global.warn = jest.fn();
  ({ createClearer, MAX_EMPTY_SCROLLS, MAX_FAILURES_IN_A_ROW, MAX_MISSES_BEFORE_ANY_DELETE, MAX_MISSES_IN_A_ROW } = require('../content'));
});

afterAll(() => {
  delete global.log;
  delete global.warn;
});

// A page's Published list of its posts by urn; `results` says what deleting each one does (default: it goes).
function fakeAdapter(ids, { results = {}, onList = true, loadOnScroll = [], others = 0 } = {}) {
  let shown = [...ids];
  const pending = [...loadOnScroll];
  const deleted = [];
  return {
    deleted,
    scrolls: 0,
    id: onList ? 'sample' : null,
    name: 'Sample Co',
    others,
    inFlight: 0,
    maxInFlight: 0,
    loadMore() {
      this.scrolls++;
      if (pending.length) shown.push(pending.shift());
    },
    pageId() {
      return this.id;
    },
    pageName() {
      return this.name;
    },
    preview() {
      return { name: this.name, posts: shown.length, others: this.others, firstButton: shown.length ? true : null };
    },
    getPosts: () => shown.map((urn) => ({ urn, card: { scrollIntoView: jest.fn() } })),
    deletePost: jest.fn(async function ({ urn }) {
      this.inFlight++;
      this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
      this.inFlight--;
      const result = results[urn] ?? { status: 'deleted' };
      if (result.status === 'deleted') {
        shown = shown.filter((u) => u !== urn);
        deleted.push(urn);
      }
      return result;
    }),
  };
}

function run(adapter) {
  const sent = [];
  let finish;
  let finished;
  const next = () => {
    finished = new Promise((resolve) => {
      finish = resolve;
    });
  };
  next();
  const clearer = createClearer({
    adapter,
    send: (msg) => {
      sent.push(msg);
      if (msg.type === 'done' || msg.type === 'error') finish(msg);
    },
    sleep: () => Promise.resolve(),
    pause: () => 0,
  });
  return {
    clearer,
    sent,
    get finished() {
      return finished;
    },
    next,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const noDelete = { status: 'no-delete', seen: ['Edit post', 'Copy link to post'] };
const noConfirm = { status: 'no-confirm', seen: ['Dismiss', 'Cancel'] };
const notGone = { status: 'not-gone' };

describe('createClearer', () => {
  it('deletes every post, asks the adapter for more, and reports the count when nothing new loads', async () => {
    const adapter = fakeAdapter(['A', 'B'], { loadOnScroll: ['C'] });
    const { clearer, finished } = run(adapter);

    expect(clearer.start({ pageId: 'sample', pageName: 'Sample Co' })).toEqual({ ok: true });
    const done = await finished;

    expect(adapter.deleted).toEqual(['A', 'B', 'C']);
    expect(done).toEqual({ type: 'done', deleted: 3, skipped: 0, unconfirmed: 0 });
    expect(adapter.scrolls).toBe(1 + MAX_EMPTY_SCROLLS);
  });

  it('says how many posts on the list it left as not the page’s own', async () => {
    const { clearer, finished } = run(fakeAdapter(['A'], { others: 2 }));

    clearer.start();

    expect(await finished).toEqual({ type: 'done', deleted: 1, skipped: 0, unconfirmed: 0, others: 2 });
  });

  it('stops early, saying what the menu showed, when the first posts have no Delete post', async () => {
    const ids = ['A', 'B', 'C', 'D', 'E'];
    const adapter = fakeAdapter(ids, { results: Object.fromEntries(ids.map((u) => [u, noDelete])) });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(MAX_MISSES_BEFORE_ANY_DELETE);
    expect(error.type).toBe('error');
    expect(error.message).toBe('The post\'s menu had no "Delete post", so nothing was deleted. The menu showed: Edit post, Copy link to post.');
    expect(clearer.isRunning()).toBe(false);
  });

  it('stops early, saying what the dialog showed, when Delete post is never confirmable', async () => {
    const ids = ['A', 'B', 'C'];
    const adapter = fakeAdapter(ids, { results: Object.fromEntries(ids.map((u) => [u, noConfirm])) });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(MAX_MISSES_BEFORE_ANY_DELETE);
    expect(error.message).toBe(
      '"Delete post" was chosen, but no Delete button appeared to confirm it, so nothing was deleted. The dialog showed: Dismiss, Cancel.'
    );
  });

  it('says what the menu showed when the only post had no Delete post', async () => {
    const adapter = fakeAdapter(['A'], { results: { A: noDelete } });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(error.type).toBe('error');
    expect(error.message).toMatch(/The menu showed: Edit post, Copy link to post\./);
  });

  it('once a post is deleted, a post with no Delete post is a skip, not a stop', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C', 'D'], { results: { B: noDelete, C: noDelete, D: noDelete } });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const done = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(4);
    expect(done).toEqual({ type: 'done', deleted: 1, skipped: 3, unconfirmed: 0 });
  });

  it('stops after posts stay on the list several times in a row, without claiming why', async () => {
    const ids = ['A', 'B', 'C', 'D', 'E'];
    const adapter = fakeAdapter(ids, { results: Object.fromEntries(ids.map((u) => [u, notGone])) });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(MAX_FAILURES_IN_A_ROW);
    expect(error.message).toBe(
      `${MAX_FAILURES_IN_A_ROW} posts in a row did not go. The last was confirmed but stayed on the list; reload the page to see whether it went, then run it again. Deleted 0.`
    );
    expect(clearer.isRunning()).toBe(false);
  });

  it('a deleted post resets the in-a-row count', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C', 'D', 'E'], { results: { A: notGone, B: notGone, D: notGone, E: notGone } });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const done = await finished;

    expect(done).toEqual({ type: 'done', deleted: 1, skipped: 0, unconfirmed: 4 });
  });

  it('refuses to start off a page’s Published list', () => {
    const adapter = fakeAdapter(['A'], { onList: false });
    const { clearer } = run(adapter);

    expect(clearer.start()).toEqual({ ok: false, reason: 'not on page posts' });
    expect(adapter.deletePost).not.toHaveBeenCalled();
  });

  it('refuses to start when the title does not name the page', () => {
    const adapter = fakeAdapter(['A']);
    adapter.name = null;
    const { clearer } = run(adapter);

    expect(clearer.start()).toEqual({ ok: false, reason: 'no page name' });
    expect(adapter.deletePost).not.toHaveBeenCalled();
  });

  it.each([
    [{ pageId: 'other', pageName: 'Sample Co' }],
    [{ pageId: 'sample', pageName: 'Other Co' }],
  ])('refuses to start on a page other than the one the panel confirmed (%o)', (expected) => {
    const adapter = fakeAdapter(['A']);
    const { clearer } = run(adapter);

    expect(clearer.start(expected)).toEqual({ ok: false, reason: 'page changed' });
    expect(clearer.isRunning()).toBe(false);
    expect(adapter.deletePost).not.toHaveBeenCalled();
  });

  it('starts when the confirmed page is the page’s, whatever its case and spacing', async () => {
    const harness = run(fakeAdapter(['A']));

    expect(harness.clearer.start({ pageId: 'SAMPLE', pageName: ' sample co ' })).toEqual({ ok: true });
    expect(await harness.finished).toMatchObject({ type: 'done', deleted: 1 });
  });

  it('refuses a second start while running, and stop ends the loop', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C']);
    adapter.deletePost.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      clearer.stop();
      return { status: 'deleted' };
    });
    const { clearer, finished } = run(adapter);

    expect(clearer.start()).toEqual({ ok: true });
    expect(clearer.start()).toEqual({ ok: false, reason: 'already running' });
    const done = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(1);
    expect(done).toMatchObject({ type: 'done', deleted: 1 });
  });

  it('refuses Start while a stopped run finishes its post, so two loops never click at once', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C', 'D']);
    const harness = run(adapter);
    const { clearer } = harness;

    clearer.start();
    clearer.stop();

    expect(clearer.status()).toMatchObject({ running: false, stopping: true });
    expect(clearer.start()).toEqual({ ok: false, reason: 'stopping' });
    await harness.finished;
    await settle();

    harness.next();
    expect(clearer.start()).toEqual({ ok: true });
    await harness.finished;
    expect(adapter.maxInFlight).toBe(1);
    expect(adapter.deleted).toEqual(['A', 'B', 'C', 'D']);
  });

  it('stops when the page moves to another page’s list mid-run', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C']);
    adapter.deletePost.mockImplementationOnce(async () => {
      adapter.id = 'elsewhere';
      return { status: 'deleted' };
    });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(1);
    expect(error).toEqual({ type: 'error', deleted: 1, message: "The page left Sample Co's list of published posts, so the run stopped. Deleted 1." });
  });

  it('stops when the title stops naming the page mid-run', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C']);
    adapter.deletePost.mockImplementationOnce(async () => {
      adapter.name = 'Other Co';
      return { status: 'deleted' };
    });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(1);
    expect(error).toEqual({ type: 'error', deleted: 1, message: "The page no longer reads as Sample Co's admin page, so the run stopped. Deleted 1." });
  });

  it('counts a post whose menu would not open, or could not be found, as skipped', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C', 'D'], { results: { B: { status: 'no-menu', seen: [] }, C: { status: 'no-button', seen: [] } } });
    const { clearer, finished } = run(adapter);

    clearer.start();

    expect(await finished).toMatchObject({ type: 'done', deleted: 2, skipped: 2 });
  });

  it('says so when the post’s menu does not open', async () => {
    const ids = ['A', 'B', 'C'];
    const adapter = fakeAdapter(ids, { results: Object.fromEntries(ids.map((u) => [u, { status: 'no-menu', seen: [] }])) });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(MAX_MISSES_BEFORE_ANY_DELETE);
    expect(error.message).toBe("The post's … menu button was pressed, but its menu did not open, so nothing was deleted.");
  });

  it('says so when the post’s menu button cannot be found', async () => {
    const ids = ['A', 'B', 'C'];
    const adapter = fakeAdapter(ids, { results: Object.fromEntries(ids.map((u) => [u, { status: 'no-button', seen: [] }])) });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(MAX_MISSES_BEFORE_ANY_DELETE);
    expect(error.message).toBe("The post's … menu button could not be found, so nothing was deleted.");
  });

  it('stops at once, saying what was open, when a menu or dialog will not close', async () => {
    const adapter = fakeAdapter(['A', 'B', 'C'], { results: { B: { status: 'blocked', seen: ['Cancel', 'Delete'] } } });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(2);
    expect(error).toEqual({
      type: 'error',
      deleted: 1,
      message: 'A post menu or Delete dialog stayed open, so the run stopped rather than guess which post it belonged to. It showed: Cancel, Delete. Deleted 1.',
    });
  });

  it('after a delete, stops on a streak of posts with no Delete post instead of opening every menu', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `P${i}`);
    const results = Object.fromEntries(ids.slice(1).map((u) => [u, noDelete]));
    const adapter = fakeAdapter(ids, { results });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(adapter.deletePost).toHaveBeenCalledTimes(1 + MAX_MISSES_IN_A_ROW);
    expect(error.message).toBe(
      `${MAX_MISSES_IN_A_ROW} posts in a row had no Delete to press. The post's menu had no "Delete post". The menu showed: Edit post, Copy link to post. Deleted 1.`
    );
  });

  it('says so when it found no posts at all, rather than a bare zero', async () => {
    const { clearer, finished } = run(fakeAdapter([]));

    clearer.start();

    expect(await finished).toEqual({ type: 'done', deleted: 0, skipped: 0, unconfirmed: 0, empty: true });
  });

  it('reports the real count when the loop crashes partway', async () => {
    const adapter = fakeAdapter(['A', 'B']);
    adapter.deletePost.mockImplementationOnce(async () => ({ status: 'deleted' }));
    adapter.deletePost.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    const { clearer, finished } = run(adapter);

    clearer.start();
    const error = await finished;

    expect(error).toEqual({ type: 'error', deleted: 1, message: 'Something went wrong: boom' });
    await settle();
    expect(clearer.status()).toMatchObject({ running: false, stopping: false });
  });

  it('keeps the last status for a panel that reconnects', async () => {
    const { clearer, finished } = run(fakeAdapter(['A']));

    expect(clearer.status()).toEqual({ running: false, stopping: false, last: null });
    clearer.start();
    const done = await finished;

    expect(clearer.status().last).toEqual(done);
  });
});
