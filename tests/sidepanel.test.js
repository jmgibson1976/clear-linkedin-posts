// The side panel, run against its own HTML with a stand-in chrome API.
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.html'), 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[^>]*><\/script>/g, '');

const PAGE_POSTS = { id: 7, url: 'https://www.linkedin.com/company/sample/admin/page-posts/published/' };
const PAGE_ADS = { id: 7, url: 'https://www.linkedin.com/company/sample/admin/page-posts/ads/' };
const OTHER_SITE = { id: 8 }; // without the "tabs" permission, Chrome omits a non-LinkedIn tab's URL
const NOT_RECORDING = { recording: false, clicks: 0, postGone: null, hasReport: false };
const IDLE = { pageId: 'sample', pageName: 'Sample Co', running: false, stopping: false, last: null, recorder: NOT_RECORDING };

let listeners;
let sent;
let page;
let currentTab;

function installChrome() {
  listeners = { activated: [], updated: [], message: [] };
  sent = [];
  global.chrome = {
    runtime: {
      lastError: undefined,
      connect: () => ({ onDisconnect: { addListener: () => {} } }),
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
    storage: { sync: { get: (_key, cb) => cb({ debugMode: false }), set: jest.fn() } },
    windows: { getCurrent: () => Promise.resolve({ id: 1 }) },
    tabs: {
      query: jest.fn(() => Promise.resolve([currentTab])),
      onActivated: { addListener: (fn) => listeners.activated.push(fn) },
      onUpdated: { addListener: (fn) => listeners.updated.push(fn) },
      sendMessage: jest.fn((tabId, msg, cb) => {
        sent.push({ tabId, msg });
        const reply = page(msg, tabId);
        if (reply === 'unreachable') {
          chrome.runtime.lastError = { message: 'Could not establish connection.' };
          cb(undefined);
          chrome.runtime.lastError = undefined;
        } else cb(reply);
      }),
    },
  };
}

// A page whose recorder behaves like recorder.js: start, stop, a summary, and a report.
function recordingPage(base = IDLE) {
  const recorder = { ...NOT_RECORDING };
  return (msg) => {
    if (msg.action === 'status') return { ...base, recorder: { ...recorder } };
    if (msg.action === 'record') Object.assign(recorder, { recording: true, hasReport: true, clicks: 0 });
    if (msg.action === 'record-stop') Object.assign(recorder, { recording: false, clicks: 3, postGone: true });
    if (msg.action === 'report') return { recorder: 'linkedin-1', steps: [] };
    return { ok: true };
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};
const $ = (id) => document.getElementById(id);

async function openPanel(tab, reply = (msg) => (msg.action === 'status' ? { ...IDLE } : { ok: true })) {
  currentTab = tab;
  page = reply;
  document.body.innerHTML = body;
  jest.isolateModules(() => require('../sidepanel'));
  await flush();
}

function clickStartTwice(gapMs = 2000) {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  $('btn-start').click();
  now.mockReturnValue(1_000_000 + gapMs);
  $('btn-start').click();
  now.mockRestore();
}

beforeAll(() => {
  global.LinkedInAdapter = require('../linkedin').LinkedInAdapter;
});

beforeEach(() => {
  jest.useFakeTimers();
  installChrome();
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

afterAll(() => {
  delete global.chrome;
  delete global.LinkedInAdapter;
});

describe('side panel: deleting', () => {
  it('names the page in view and readies Start and Record', async () => {
    await openPanel(PAGE_POSTS);

    expect($('place').textContent).toBe('Sample Co: posts, Published');
    expect($('status-box').textContent).toBe("Ready to delete Sample Co's published posts.");
    expect($('btn-start').disabled).toBe(false);
    expect($('btn-stop').disabled).toBe(true);
    expect($('btn-record').disabled).toBe(false);
    expect($('btn-copy').disabled).toBe(true);
  });

  it('says before a run how many of the page’s posts the list shows, the others it leaves, and whether the first can be reached', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, preview: { name: 'Sample Co', posts: 12, others: 0, firstButton: true } }));
    expect($('status-box').textContent).toBe("Ready to delete Sample Co's published posts.\nFound 12 of the page’s posts on the list so far; more load as it scrolls.");

    await openPanel(PAGE_POSTS, () => ({ ...IDLE, preview: { name: 'Sample Co', posts: 3, others: 2, firstButton: false } }));
    expect($('status-box').textContent).toMatch(/\n2 other post\(s\) on the list \(reposts, or another page's\) will be left alone\./);
    expect($('status-box').textContent).toMatch(/The first one’s … menu button was not found yet\. It may still be loading/);
    expect($('btn-start').disabled).toBe(false);

    await openPanel(PAGE_POSTS, () => ({ ...IDLE, preview: { name: 'Sample Co', posts: 0, others: 0, firstButton: null } }));
    expect($('status-box').textContent).toMatch(/None of the page’s posts are on the list yet/);
  });

  it('refuses another site without asking it anything', async () => {
    await openPanel(OTHER_SITE);

    expect($('place').textContent).toBe('Not on LinkedIn');
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-record').disabled).toBe(true);
    expect(sent).toEqual([]);
  });

  it('refuses the Page ads tab and any other LinkedIn page', async () => {
    await openPanel(PAGE_ADS, () => ({ ...IDLE, pageId: null, pageName: null }));

    expect($('place').textContent).toBe('Not a company page’s published posts');
    expect($('status-box').textContent).toMatch(/\/admin\/page-posts\/published\//);
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-record').disabled).toBe(true);
  });

  it('keeps Start off when the title does not name the page', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, pageName: null }));

    expect($('status-box').textContent).toMatch(/^The tab’s title does not name the company page/);
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-record').disabled).toBe(false);
  });

  it('needs a second click to start, and starts on the page it named', async () => {
    await openPanel(PAGE_POSTS);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

    $('btn-start').click();
    expect(sent.map((s) => s.msg.action)).toEqual(['status']);
    expect($('btn-start').textContent).toBe("Yes, delete Sample Co's posts");
    expect($('status-box').textContent).toMatch(/^This deletes every post on Sample Co's Published list that LinkedIn lets you delete, one at a time\. It cannot be undone\./);

    now.mockReturnValue(1_002_000);
    $('btn-start').click();
    now.mockRestore();
    expect(sent.at(-1)).toEqual({ tabId: 7, msg: { action: 'start', pageId: 'sample', pageName: 'Sample Co' } });
    expect($('btn-stop').disabled).toBe(false);
  });

  it('does not take a double-click as the confirmation', async () => {
    await openPanel(PAGE_POSTS);

    clickStartTwice(150);

    expect(sent.map((s) => s.msg.action)).toEqual(['status']);
    expect($('btn-start').textContent).toBe("Yes, delete Sample Co's posts");
  });

  it('disarms Start when the confirmation window passes', async () => {
    await openPanel(PAGE_POSTS);

    $('btn-start').click();
    jest.advanceTimersByTime(5100);

    expect($('btn-start').textContent).toBe('Delete the page’s posts');
  });

  it('says why the page refused to start', async () => {
    await openPanel(PAGE_POSTS, (msg) => (msg.action === 'status' ? { ...IDLE } : { ok: false, reason: 'page changed' }));

    clickStartTwice();

    expect($('status-box').textContent).toMatch(/different page now/);
    expect($('btn-start').disabled).toBe(false);
    expect($('btn-stop').disabled).toBe(true);
  });

  it('shows status only from the tab in view', async () => {
    await openPanel(PAGE_POSTS);
    const deliver = (msg, tabId) => listeners.message.forEach((fn) => fn(msg, { tab: { id: tabId } }));

    deliver({ type: 'done', deleted: 9, skipped: 0, unconfirmed: 0 }, 99);
    expect($('status-box').textContent).toBe("Ready to delete Sample Co's published posts.");

    deliver({ type: 'progress', deleted: 2, skipped: 1 }, 7);
    expect($('status-box').textContent).toBe('Deleted 2 post(s)…\nSkipped 1 with no Delete post option.');

    deliver({ type: 'done', deleted: 4, skipped: 0, unconfirmed: 0 }, 7);
    expect($('status-box').textContent).toBe('Done. Deleted 4 post(s).');
  });

  it('says plainly when a run found no posts at all', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, last: { type: 'done', deleted: 0, skipped: 0, unconfirmed: 0, empty: true } }));

    expect($('status-box').textContent).toMatch(/^Found none of the page’s posts to delete on this list\. .*reads LinkedIn in English/);
  });

  it('shows the result a run reached while the panel was looking elsewhere, with what it left', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, last: { type: 'done', deleted: 5, skipped: 1, unconfirmed: 1, others: 2 } }));

    expect($('status-box').textContent).toBe(
      "Done. Deleted 5 post(s).\nSkipped 1 with no Delete post option.\n1 did not disappear; reload and run again to retry them.\nLeft 2 post(s) on the list that are not plainly the page's own (reposts, or another page's); delete those by hand.",
    );
  });

  it('shows a run’s error', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, last: { type: 'error', deleted: 1, message: 'Stopped. Deleted 1.' } }));

    expect($('status-box').textContent).toBe('Stopped. Deleted 1.');
    expect($('status-box').className).toBe('error');
  });

  it('keeps Start off while a stopped run finishes its post, and after Stop is pressed', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, stopping: true }));
    expect($('status-box').textContent).toBe('Stopping after the post in hand.');
    expect($('btn-start').disabled).toBe(true);

    await openPanel(PAGE_POSTS, (msg) => (msg.action === 'status' ? { ...IDLE, running: true } : { ok: true }));
    $('btn-stop').click();
    expect(sent.at(-1)).toEqual({ tabId: 7, msg: { action: 'stop' } });
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-stop').disabled).toBe(true);
  });

  it('keeps Start and Record off when the page cannot be reached', async () => {
    await openPanel(PAGE_POSTS, () => 'unreachable');

    expect($('status-box').textContent).toMatch(/Reload the page/);
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-record').disabled).toBe(true);
  });

  it('keeps Start off while a recording runs, and Record off while a run goes', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, recorder: { ...NOT_RECORDING, recording: true } }));
    expect($('btn-start').disabled).toBe(true);
    expect($('btn-record').textContent).toBe('Stop recording');

    await openPanel(PAGE_POSTS, () => ({ ...IDLE, running: true }));
    expect($('btn-record').disabled).toBe(true);
  });
});

describe('side panel: recording', () => {

  it('records, follows the page while recording, then shows and copies the report', async () => {
    const writeText = jest.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openPanel(PAGE_POSTS, recordingPage());

    $('btn-record').click();
    await flush();
    expect(sent.at(-2)).toEqual({ tabId: 7, msg: { action: 'record' } });
    expect($('btn-record').textContent).toBe('Stop recording');
    expect($('record-status').textContent).toMatch(/^Recording\. 0 click\(s\)/);

    const polls = chrome.tabs.sendMessage.mock.calls.length;
    jest.advanceTimersByTime(1000);
    expect(chrome.tabs.sendMessage.mock.calls.length).toBeGreaterThan(polls);

    $('btn-record').click();
    await flush();
    expect($('btn-record').textContent).toBe('Record a delete');
    expect($('record-status').textContent).toMatch(/Recorded 3 click\(s\)\. The post is gone from the page\./);
    expect(JSON.parse($('report').value)).toEqual({ recorder: 'linkedin-1', steps: [] });
    expect($('report').hidden).toBe(false);

    const afterStop = chrome.tabs.sendMessage.mock.calls.length;
    jest.advanceTimersByTime(3000);
    expect(chrome.tabs.sendMessage.mock.calls.length).toBe(afterStop);

    $('btn-copy').click();
    await flush();
    expect(writeText).toHaveBeenCalledWith($('report').value);
    expect($('record-status').textContent).toBe('Report copied.');
  });

  it('warns before the delete when no post was found around the first click', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, recorder: { recording: true, clicks: 1, postGone: null, hasReport: true } }));

    expect($('record-status').textContent).toBe('Recording. 1 click(s) so far. No post found around that click. Stop recording and copy the report before deleting anything.');
  });

  it('confirms the post was found once the menu is open', async () => {
    await openPanel(PAGE_POSTS, () => ({ ...IDLE, recorder: { recording: true, clicks: 1, postGone: false, hasReport: true } }));

    expect($('record-status').textContent).toBe('Recording. 1 click(s) so far. The post is still on the page.');
  });

  it('selects the report for copying by hand when the clipboard refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
    await openPanel(PAGE_POSTS, recordingPage());
    $('btn-record').click();
    await flush();
    $('btn-record').click();
    await flush();

    $('btn-copy').click();
    await flush();

    expect($('record-status').textContent).toMatch(/press Cmd\+C/);
  });

  it('says why the page refused to record', async () => {
    await openPanel(PAGE_POSTS, (msg) => (msg.action === 'record' ? { ok: false, reason: 'not on page posts' } : { ...IDLE }));
    $('btn-record').click();
    await flush();
    expect($('record-status').textContent).toMatch(/\/admin\/page-posts\/published\//);

    await openPanel(PAGE_POSTS, (msg) => (msg.action === 'record' ? { ok: false, reason: 'running' } : { ...IDLE }));
    $('btn-record').click();
    await flush();
    expect($('record-status').textContent).toBe('Stop the delete run first.');
  });

  it('keeps a finished report reachable after LinkedIn moves to another address', async () => {
    await openPanel(PAGE_ADS, (msg) =>
      msg.action === 'report' ? { recorder: 'linkedin-1', steps: [] } : { pageId: null, recorder: { recording: false, clicks: 3, postGone: true, hasReport: true } },
    );

    expect(JSON.parse($('report').value)).toEqual({ recorder: 'linkedin-1', steps: [] });
    expect($('btn-copy').disabled).toBe(false);
    expect($('btn-record').disabled).toBe(true);
  });

  it('lets a recording be stopped from a page that left the list', async () => {
    await openPanel(PAGE_ADS, () => ({ pageId: null, recorder: { ...NOT_RECORDING, recording: true, clicks: 2, postGone: false } }));

    expect($('btn-record').disabled).toBe(false);
    expect($('btn-record').textContent).toBe('Stop recording');
  });

  it('drops a status answer from a tab no longer in view', async () => {
    let answer;
    await openPanel(PAGE_POSTS);
    chrome.tabs.sendMessage.mockImplementation((_tabId, _msg, cb) => (answer = cb));
    listeners.activated[0]();
    await flush();

    currentTab = OTHER_SITE;
    listeners.activated[0]();
    await flush();
    answer({ ...IDLE });

    expect($('place').textContent).toBe('Not on LinkedIn');
    expect($('btn-record').disabled).toBe(true);
  });
});
