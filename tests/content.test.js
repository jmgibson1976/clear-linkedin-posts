// The content script's messages, with the content scripts loaded together as Chrome loads them.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const source = manifest.content_scripts[0].js.map((file) => fs.readFileSync(path.join(root, file), 'utf8')).join('\n;\n');

const PUBLISHED = '/company/sample/admin/page-posts/published/';

function loadPage() {
  const listeners = [];
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => listeners.push(fn) }, sendMessage: () => Promise.resolve() },
    storage: { sync: { get: () => {} }, onChanged: { addListener: () => {} } },
  };
  new Function('chrome', 'module', source)(chrome, undefined);
  return (msg) => {
    let reply;
    listeners[0](msg, {}, (r) => (reply = r));
    return reply;
  };
}

afterEach(() => {
  jest.useRealTimers();
  history.replaceState(null, '', PUBLISHED);
  document.title = '';
  document.body.innerHTML = '';
});

describe('content script', () => {
  it('names the company page whose published posts are in view, with what a run would start on', () => {
    const send = loadPage();
    document.title = 'Sample Co: Company Page Admin | LinkedIn';

    expect(send({ action: 'status' })).toEqual({
      pageId: 'sample',
      pageName: 'Sample Co',
      preview: { name: 'Sample Co', posts: 0, others: 0, firstButton: null },
      running: false,
      stopping: false,
      last: null,
      recorder: { recording: false, clicks: 0, postGone: null, hasReport: false },
    });
  });

  it('refuses to start where the title does not name the page, or while recording', () => {
    const send = loadPage();

    expect(send({ action: 'start', pageId: 'sample', pageName: 'Sample Co' })).toEqual({ ok: false, reason: 'no page name' });
    document.title = 'Sample Co: Company Page Admin | LinkedIn';
    expect(send({ action: 'record' })).toEqual({ ok: true });
    expect(send({ action: 'start', pageId: 'sample', pageName: 'Sample Co' })).toEqual({ ok: false, reason: 'recording' });
  });

  it('refuses to record during a run, and Stop ends it', () => {
    jest.useFakeTimers();
    const send = loadPage();
    document.title = 'Sample Co: Company Page Admin | LinkedIn';

    expect(send({ action: 'start', pageId: 'sample', pageName: 'Sample Co' })).toEqual({ ok: true });
    expect(send({ action: 'record' })).toEqual({ ok: false, reason: 'running' });
    expect(send({ action: 'stop' })).toEqual({ ok: true });
    expect(send({ action: 'status' })).toMatchObject({ running: false, stopping: true });
    expect(send({ action: 'record' })).toEqual({ ok: false, reason: 'running' });
  });

  it('records only on the Published list, and keeps the report after the address changes', () => {
    const send = loadPage();
    history.replaceState(null, '', '/company/sample/admin/page-posts/ads/');

    expect(send({ action: 'record' })).toEqual({ ok: false, reason: 'not on page posts' });
    expect(send({ action: 'status' })).toMatchObject({ pageId: null, recorder: { recording: false, hasReport: false } });

    history.replaceState(null, '', PUBLISHED);
    expect(send({ action: 'record' })).toEqual({ ok: true });
    history.replaceState(null, '', '/feed/');
    expect(send({ action: 'record-stop' })).toEqual({ ok: true });
    expect(send({ action: 'report' })).toMatchObject({ recorder: 'linkedin-1', path: PUBLISHED });
  });
});
