/**
 * Side panel script.
 *
 * Stays open across tab changes and re-reads the active tab, so it always names the page whose
 * posts the next run would clear. Deleting is irreversible, so Start takes two clicks: the first
 * arms it and names the page, the second (after CONFIRM_MIN_MS, so a double-click is not a
 * confirmation, and within CONFIRM_WINDOW_MS) sends "start" with that page's id and name, and the
 * page refuses if it is no longer that page's Published list.
 *
 * Run status from a page is shown only while that page's tab is the one in view; switching back
 * asks the page for its last status, so a result reached while away is not lost. Answers from an
 * earlier tab are dropped (detectSeq).
 *
 * The recorder (recorder.js) sits under "Something not working?": starting it needs the Published
 * list, but a recording can be stopped and its report copied from any LinkedIn page, since the page
 * keeps both when LinkedIn moves to another address without reloading. While it records, the panel
 * asks the page for its summary every POLL_MS.
 */

const CONFIRM_WINDOW_MS = 5000;
const CONFIRM_MIN_MS = 700;
const POLL_MS = 1000;
const LINKEDIN_HOST = 'www.linkedin.com';
const OPEN_THE_LIST = 'Open your company page’s posts as an admin: Page posts, then Published. The address ends in /admin/page-posts/published/.';
const NO_NAME = 'The tab’s title does not name the company page, so its own posts cannot be told apart from others. Reload the page. (The extension reads LinkedIn in English.)';

const elPlace = document.getElementById('place');
const elStatus = document.getElementById('status-box');
const elRecordStatus = document.getElementById('record-status');
const elReport = document.getElementById('report');
const btnStart = document.getElementById('btn-start');
const btnStop = document.getElementById('btn-stop');
const btnRecord = document.getElementById('btn-record');
const btnCopy = document.getElementById('btn-copy');
const chkDebug = document.getElementById('chk-debug');

let activeTabId = null;
let pageId = null;
let page = { reachable: false, name: null, running: false, stopping: false, recording: false };
let armedAt = 0;
let armedUntil = 0;
let detectSeq = 0;
let poll = null;

chrome.storage.sync.get('debugMode', ({ debugMode }) => {
  chkDebug.checked = !!debugMode;
});

chkDebug.addEventListener('change', () => {
  chrome.storage.sync.set({ debugMode: chkDebug.checked });
});

async function detectTab() {
  const seq = ++detectSeq;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (seq !== detectSeq || !tab) return;
  activeTabId = tab.id;
  disarm();
  stopPolling();
  clearReport();
  elRecordStatus.textContent = '';
  page = { reachable: false, name: null, running: false, stopping: false, recording: false };

  // Without the "tabs" permission, Chrome gives the URL only of linkedin.com tabs; any other tab has none.
  const url = tab.url ? new URL(tab.url) : null;
  pageId = null;
  if (!url || url.hostname !== LINKEDIN_HOST) {
    elPlace.textContent = 'Not on LinkedIn';
    setStatus(OPEN_THE_LIST, 'error');
    updateButtons();
    return;
  }
  pageId = LinkedInAdapter.pageId(url.pathname);
  elPlace.textContent = pageId ? 'Company page posts, Published' : 'Not a company page’s published posts';
  updateButtons();
  refresh(seq);
}

function refresh(seq = detectSeq) {
  chrome.tabs.sendMessage(activeTabId, { action: 'status' }, (resp) => {
    if (seq !== detectSeq) return;
    if (chrome.runtime.lastError || !resp) {
      stopPolling();
      page.reachable = false;
      updateButtons();
      setStatus('Reload the page once so the extension can reach it.', 'error');
      return;
    }
    show(resp, seq);
  });
}

function show(resp, seq) {
  page = {
    reachable: true,
    name: resp.pageName ?? null,
    running: !!resp.running,
    stopping: !!resp.stopping,
    recording: !!resp.recorder?.recording,
  };
  if (pageId && page.name) elPlace.textContent = `${page.name}: posts, Published`;
  updateButtons();
  if (page.running) {
    if (resp.last?.type === 'progress') render(resp.last);
    else setStatus('Deleting…');
  } else if (page.stopping) {
    setStatus('Stopping after the post in hand.');
  } else if (resp.last && resp.last.type !== 'progress') {
    render(resp.last);
  } else if (!pageId) {
    setStatus(OPEN_THE_LIST, 'error');
  } else if (!page.name) {
    setStatus(NO_NAME, 'error');
  } else {
    setStatus(readyLine(resp.preview));
  }
  if (resp.recorder) showRecorder(resp.recorder, seq);
}

// What the page found, read without pressing anything, so a run that cannot work says so before it starts.
function readyLine(preview) {
  const ready = `Ready to delete ${page.name}'s published posts.`;
  if (!preview) return ready;
  const lines = [ready];
  if (preview.posts === 0) lines.push('None of the page’s posts are on the list yet; more load as it scrolls.');
  else lines.push(`Found ${preview.posts} of the page’s posts on the list so far; more load as it scrolls.`);
  if (preview.others) lines.push(`${preview.others} other post(s) on the list (reposts, or another page's) will be left alone.`);
  if (preview.posts && !preview.firstButton) {
    lines.push('The first one’s … menu button was not found yet. It may still be loading; if this stays, a run would likely stop at once.');
  }
  return lines.join('\n');
}

function updateButtons() {
  const { reachable, name, running, stopping, recording } = page;
  btnStart.disabled = !reachable || !pageId || !name || running || stopping || recording;
  btnStop.disabled = !running;
  btnRecord.disabled = !reachable || running || stopping || (!recording && !pageId);
  btnRecord.textContent = recording ? 'Stop recording' : 'Record a delete';
  btnRecord.classList.toggle('recording', recording);
}

// The port tells background.js which window's panel is open; reconnect if the service worker restarts.
chrome.windows.getCurrent().then(({ id }) => {
  const connect = () => chrome.runtime.connect({ name: `sidepanel:${id}` }).onDisconnect.addListener(connect);
  connect();
});

chrome.tabs.onActivated.addListener(() => detectTab());
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (tabId === activeTabId && (info.status === 'complete' || info.url)) detectTab();
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.tab?.id === activeTabId) render(msg);
});

function render(msg) {
  if (msg.type === 'progress') {
    setStatus(`Deleted ${msg.deleted} post(s)…${msg.skipped ? `\nSkipped ${msg.skipped} with no Delete post option.` : ''}`);
  }
  if (msg.type === 'done') {
    const notes = [
      msg.skipped ? `Skipped ${msg.skipped} with no Delete post option.` : '',
      msg.unconfirmed ? `${msg.unconfirmed} did not disappear; reload and run again to retry them.` : '',
      msg.others ? `Left ${msg.others} post(s) on the list that are not plainly the page's own (reposts, or another page's); delete those by hand.` : '',
    ].filter(Boolean);
    const summary = msg.empty
      ? 'Found none of the page’s posts to delete on this list. If it still shows them, the extension could not recognize them (it reads LinkedIn in English).'
      : `Done. Deleted ${msg.deleted} post(s).`;
    setStatus([summary, ...notes].join('\n'), 'done');
    finished();
  }
  if (msg.type === 'error') {
    setStatus(msg.message, 'error');
    finished();
  }
}

function finished() {
  page.running = false;
  page.stopping = false;
  updateButtons();
}

const START_REFUSALS = {
  'not on page posts': OPEN_THE_LIST,
  'no page name': NO_NAME,
  'page changed': 'The tab is on a different page now. Check the name above and start again.',
  'already running': 'It is already running on this page.',
  stopping: 'Still finishing the last post. Try again in a few seconds.',
  recording: 'Stop the recording first.',
};

btnStart.addEventListener('click', () => {
  const { name } = page;
  if (!pageId || !name) return;
  if (Date.now() > armedUntil) {
    armedAt = Date.now();
    armedUntil = armedAt + CONFIRM_WINDOW_MS;
    btnStart.textContent = `Yes, delete ${name}'s posts`;
    btnStart.classList.add('confirming');
    setStatus(
      `This deletes every post on ${name}'s Published list that LinkedIn lets you delete, one at a time. It cannot be undone.\nClick again within ${CONFIRM_WINDOW_MS / 1000} seconds to start.`
    );
    setTimeout(() => {
      if (Date.now() > armedUntil) disarm();
    }, CONFIRM_WINDOW_MS + 50);
    return;
  }
  if (Date.now() - armedAt < CONFIRM_MIN_MS) return;
  disarm();
  page.running = true;
  updateButtons();
  setStatus('Deleting…');
  chrome.tabs.sendMessage(activeTabId, { action: 'start', pageId, pageName: name }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) {
      setStatus(START_REFUSALS[resp?.reason] ?? 'Could not reach the page. Reload it and try again.', 'error');
      page.running = resp?.reason === 'already running';
      updateButtons();
    }
  });
});

btnStop.addEventListener('click', () => {
  chrome.tabs.sendMessage(activeTabId, { action: 'stop' }, () => void chrome.runtime.lastError);
  page.running = false;
  page.stopping = true;
  updateButtons();
  setStatus('Stopping after the post in hand.');
});

function disarm() {
  armedUntil = 0;
  btnStart.textContent = 'Delete the page’s posts';
  btnStart.classList.remove('confirming');
}

function setStatus(text, cls = '') {
  elStatus.textContent = text;
  elStatus.className = cls;
}

// Recorder

function postLine({ clicks, postGone }) {
  if (postGone !== null) return postGone ? 'The post is gone from the page.' : 'The post is still on the page.';
  return clicks ? 'No post found around that click. Stop recording and copy the report before deleting anything.' : 'No post clicked yet.';
}

function showRecorder(summary, seq) {
  if (summary.recording) {
    elRecordStatus.textContent = `Recording. ${summary.clicks} click(s) so far. ${postLine(summary)}`;
    startPolling();
    return;
  }
  stopPolling();
  // Nothing recorded yet: leave the line alone, it may say why recording was refused.
  if (!summary.hasReport) return;
  elRecordStatus.textContent = `Recorded ${summary.clicks} click(s). ${postLine(summary)}\nCopy the report below.`;
  loadReport(seq);
}

function loadReport(seq) {
  chrome.tabs.sendMessage(activeTabId, { action: 'report' }, (report) => {
    if (seq !== detectSeq || chrome.runtime.lastError || !report) return;
    elReport.value = JSON.stringify(report, null, 1);
    elReport.hidden = false;
    btnCopy.disabled = false;
  });
}

function clearReport() {
  elReport.value = '';
  elReport.hidden = true;
  btnCopy.disabled = true;
}

function startPolling() {
  if (!poll) poll = setInterval(() => refresh(), POLL_MS);
}

function stopPolling() {
  clearInterval(poll);
  poll = null;
}

const RECORD_REFUSALS = {
  'not on page posts': OPEN_THE_LIST,
  running: 'Stop the delete run first.',
};

btnRecord.addEventListener('click', () => {
  const seq = detectSeq;
  btnRecord.disabled = true;
  if (!page.recording) clearReport();
  chrome.tabs.sendMessage(activeTabId, { action: page.recording ? 'record-stop' : 'record' }, (resp) => {
    if (chrome.runtime.lastError) {
      elRecordStatus.textContent = 'Could not reach the page. Reload it and try again.';
      updateButtons();
      return;
    }
    if (resp?.ok === false && RECORD_REFUSALS[resp.reason]) elRecordStatus.textContent = RECORD_REFUSALS[resp.reason];
    refresh(seq);
  });
});

btnCopy.addEventListener('click', () => {
  navigator.clipboard.writeText(elReport.value).then(
    () => (elRecordStatus.textContent = 'Report copied.'),
    () => {
      elReport.focus();
      elReport.select();
      elRecordStatus.textContent = 'Could not copy automatically. The report is selected; press Cmd+C (Ctrl+C on Windows).';
    },
  );
});

detectTab();
