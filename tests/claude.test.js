/* Review for Claude: run with  node tests/claude.test.js  (needs Playwright). cTrader and GitHub are mocked.
   With Sync connected, a review goes to a second private gist ("Trade Trainer review for Claude"), and it runs by itself when the last one is old. */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const T0 = Math.floor(Date.now() / 1000 / 300) * 300 - 3 * 86400;   /* three days ago */
/* EURUSD 5m bars: flat at 1.1000, then the path below (index from T0) */
function px(i) {
  if (i < 0) return 1.1000;
  if (i < 12) return 1.1000 + i * 0.0001;            /* trade 1: buy 1.1000, stop 1.0980, closed at 1.1010 after 1h */
  if (i < 48) return 1.1011 + (i - 12) * 0.0001;     /* then on to 1.1047: closed early */
  if (i < 60) return 1.1047;
  if (i < 66) return 1.1047 + (i - 60) * 0.0004;     /* trade 2: sell 1.1047, stop 1.1067, stopped out at 1.1067 */
  if (i < 90) return 1.1067 - (i - 66) * 0.0004;     /* then down to 1.0971: +4R for the sell */
  return 1.0971;
}
const mock = (T0) => {
  const P = (i) => { if (i < 0) return 1.1; if (i < 12) return 1.1 + i * 1e-4; if (i < 48) return 1.1011 + (i - 12) * 1e-4; if (i < 60) return 1.1047; if (i < 66) return 1.1047 + (i - 60) * 4e-4; if (i < 90) return 1.1067 - (i - 66) * 4e-4; return 1.0971; };
  const ms = (i) => (T0 + i * 300) * 1000;
  const deals = [
    { dealId: 1, orderId: 11, positionId: 100, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms(0), executionPrice: 1.1000, tradeSide: 1, dealStatus: 2, moneyDigits: 2 },
    { dealId: 2, orderId: 12, positionId: 100, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms(12), executionPrice: 1.1010, tradeSide: 2, dealStatus: 2, moneyDigits: 2,
      closePositionDetail: { entryPrice: 1.1000, grossProfit: 1000, swap: 0, commission: -60, balance: 48600, closedVolume: 1000, moneyDigits: 2 } },
    { dealId: 3, orderId: 13, positionId: 200, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms(60), executionPrice: 1.1047, tradeSide: 2, dealStatus: 2, moneyDigits: 2 },
    { dealId: 4, orderId: 14, positionId: 200, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms(65), executionPrice: 1.1067, tradeSide: 1, dealStatus: 2, moneyDigits: 2,
      closePositionDetail: { entryPrice: 1.1047, grossProfit: -2000, swap: 0, commission: -60, balance: 46540, closedVolume: 1000, moneyDigits: 2 } }];
  const orders = [{ orderId: 11, positionId: 100, executionPrice: 1.1, stopLoss: 1.0980, tradeData: { symbolId: 1, tradeSide: 1, openTimestamp: ms(0) } },
    { orderId: 13, positionId: 200, executionPrice: 1.1047, relativeStopLoss: 200, tradeData: { symbolId: 1, tradeSide: 2, openTimestamp: ms(60) } }];
  window.__req = {};
  class WS {
    constructor() { setTimeout(() => this.onopen && this.onopen(), 5); }
    send(raw) {
      const m = JSON.parse(raw); if (m.payloadType === 51) return; const p = m.payload; let r = {}; window.__req[m.payloadType] = (window.__req[m.payloadType] || 0) + 1;
      if (m.payloadType === 2149) r = { ctidTraderAccount: [{ ctidTraderAccountId: 77, isLive: true, traderLogin: 5555 }] };
      else if (m.payloadType === 2114) r = { symbol: [{ symbolId: 1, symbolName: 'EURUSD' }, { symbolId: 9, symbolName: 'AUDCAD' }] };
      if (m.payloadType === 2133 && !window.__blocked) { window.__blocked = 1; setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ clientMsgId: m.clientMsgId, payloadType: 2142, payload: { errorCode: 'BLOCKED_PAYLOAD_TYPE', description: 'You are being rate limited' } }) }), 1); return; }
      else if (m.payloadType === 2133) r = { deal: deals.filter(d => d.executionTimestamp >= p.fromTimestamp && d.executionTimestamp < p.toTimestamp), hasMore: false };
      else if (m.payloadType === 2175) r = { order: orders.filter(o => o.tradeData.openTimestamp >= p.fromTimestamp && o.tradeData.openTimestamp < p.toTimestamp), hasMore: false };
      else if (m.payloadType === 2137) { const bars = []; for (let t = Math.ceil(p.fromTimestamp / 300000) * 300; t * 1000 < p.toTimestamp; t += 300) { const i = (t - T0) / 300, o = P(i - 1), c = P(i), L = Math.round(Math.min(o, c) * 1e5);
          bars.push({ low: L, deltaOpen: Math.round(o * 1e5) - L, deltaClose: Math.round(c * 1e5) - L, deltaHigh: Math.round(Math.max(o, c) * 1e5) - L, utcTimestampInMinutes: t / 60 }); } r = { trendbar: bars }; }
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ clientMsgId: m.clientMsgId, payloadType: m.payloadType + 1, payload: r }) }), 1);
    }
    close() {}
  }
  window.WebSocket = WS;
};

function github(pg, G) {
  return pg.route('https://api.github.com/**', async (r) => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), body = q.postData() ? JSON.parse(q.postData()) : null;
    G.calls.push(m + ' ' + u.pathname);
    const send = (o, st) => r.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (!/^Bearer ghp_/.test(q.headers()['authorization'] || '')) return send({ message: 'Bad credentials' }, 401);
    if (m === 'GET' && u.pathname === '/gists') return send(Object.keys(G.gists).map(id => ({ id, description: G.gists[id].description, owner: { login: 'markbus7' }, files: Object.fromEntries(Object.keys(G.gists[id].files).map(k => [k, { filename: k }])) })));
    if (m === 'POST' && u.pathname === '/gists') { const id = 'g' + (++G.n); G.gists[id] = { description: body.description, files: {} }; Object.keys(body.files).forEach(k => G.gists[id].files[k] = body.files[k].content); return send({ id, owner: { login: 'markbus7' } }, 201); }
    const id = u.pathname.split('/')[2], g = G.gists[id];
    if (!g) return send({ message: 'Not Found' }, 404);
    if (m === 'GET') { const files = {}; Object.keys(g.files).forEach(k => files[k] = { filename: k, content: g.files[k], truncated: false }); return send({ id, files }); }
    if (m === 'PATCH' && Object.keys(body.files).some(k => body.files[k] === null && !(k in g.files))) return send({ message: 'Validation Failed' }, 422);   /* like GitHub: deleting a file that is not there */
    if (m === 'PATCH') { G.sizes.push(JSON.stringify(body).length); Object.keys(body.files).forEach(k => { if (body.files[k] === null) delete g.files[k]; else g.files[k] = body.files[k].content; }); return send({ id }); }
    return send({}, 400);
  });
}
(async () => {
  const br = await chromium.launch();
  for (const W of [390, 1440]) {
    const G = { gists: { sync1: { description: 'Trade Trainer sync (made by the app, do not edit)', files: {} } }, n: 0, calls: [], sizes: [] };
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(mock, T0);
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await github(pg, G);
    await pg.goto('file://' + REPO + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.39.0', W + ': version 4.13.0');
    /* not synced: the review says how Claude could read it */
    await pg.evaluate(() => localStorage.setItem('tt_ctr', JSON.stringify({ id: 'x', secret: 'y', token: 't', host: 'live', last: { t: Date.now(), bal: 485, syms: {} } })));
    await pg.reload();
    await pg.click('[data-a="tr"]');
    ok(/Connect Sync/.test(await pg.textContent('#trCl')), W + ': without Sync the review explains how to share it with Claude');
    await pg.click('#trClose');
    /* connect Sync, then review */
    await pg.evaluate(() => SYNC.connect('ghp_' + 'a'.repeat(36)));
    await pg.waitForTimeout(600);
    await pg.evaluate(() => { const T = JSON.parse(localStorage.tt_tr || '{}'); T.last = null; localStorage.tt_tr = JSON.stringify(T); });
    await pg.click('[data-a="tr"]'); await pg.click('[data-td="30"]');
    ok(/After the next review/.test(await pg.textContent('#trCl')), W + ': synced, no review gist yet');
    await pg.click('#trGo');
    await pg.waitForFunction(() => /Sent to your gist|Could not send/.test(document.querySelector('#trLog').textContent), null, { timeout: 60000 });
    ok(/Sent to your gist/.test(await pg.textContent('#trLog')), W + ': after the review: "Sent to your gist"');
    const rid = Object.keys(G.gists).find(k => G.gists[k].description === 'Trade Trainer review for Claude (made by the app, do not edit)');
    ok(!!rid && rid !== 'sync1', W + ': a separate review gist was made');
    const R = rid ? G.gists[rid].files : {}, M = JSON.parse(R['review.json'] || '{}');
    ok(M.kind === 'trade-review' && M.trades.length === 2 && M.trades.every(x => x.rp && x.rp.taken != null), W + ': review.json has both trades with their replay');
    ok(M.sync_gist === 'sync1' && M.path_files.length === 1 && M.path_files.every(n => R[n]), W + ': review.json names the sync gist and its price path files');
    const P = JSON.parse(R[M.path_files[0]] || '{}');
    ok(M.trades.every(x => P[x.id] && P[x.id].length > 100), W + ': price paths of both trades are in the gist');
    const all = JSON.stringify(G.gists[rid] || {}) + JSON.stringify(G.gists.sync1.files);
    ok(!all.includes('ghp_') && !/"(secret|refresh)"/.test(all) && !G.gists.sync1.files['tt_ctr.json'], W + ': no GitHub token or cTrader keys in either gist');
    ok(new RegExp('gist.github.com/markbus7/' + rid).test(await pg.innerHTML('#trCl')) && await pg.$('#trClCopy'), W + ': the review shows the gist link with "Copy link"');
    /* same review again: nothing new goes up */
    const before = G.calls.filter(c => c.startsWith('PATCH /gists/' + rid)).length;
    ok((await pg.evaluate(() => new Promise(res => TT.tr.send(false, (e, id) => res(e || id))))) === null, W + ': an unchanged review is not sent again');
    ok(G.calls.filter(c => c.startsWith('PATCH /gists/' + rid)).length === before, W + ': no request for an unchanged review');
    /* big reviews are split into files under 800 KB, stale ones removed */
    const big = await pg.evaluate(async () => { const bars = []; for (let i = 0; i < 9000; i++) bars.push([1.7e9 + i * 300, 1.10001, 1.10011, 1.09991, 1.10005]); const p = {}; for (let i = 0; i < 6; i++) p['p' + i] = bars;
      const id = await SYNC.review({ kind: 'trade-review', trades: [{ id: 'p0' }], acct: {} }, p, true); const id2 = await SYNC.review({ kind: 'trade-review', trades: [{ id: 'p1' }], acct: {} }, { p1: bars }, true); return [id, id2]; });
    const R2 = G.gists[rid].files, M2 = JSON.parse(R2['review.json']);
    ok(big[0] === rid && Math.max(...G.sizes) < 900000, W + ': big review sent in parts, each request under 900 KB (largest ' + Math.max(...G.sizes) + ')');
    ok(M2.path_files.length === 1 && !R2['review-paths-2.json'] && Object.keys(R2).every(k => /^(README\.md|review\.json|review-paths-1\.json)$/.test(k)), W + ': files left over from a bigger review are removed (' + Object.keys(R2).join(',') + ')');
    /* another device already removed a part file this device still lists: the write must not fail with 422 */
    const r3 = await pg.evaluate(async () => { const bars = []; for (let i = 0; i < 9000; i++) bars.push([1.7e9 + i * 300, 1.1, 1.1001, 1.0999, 1.1]); const p = {}; for (let i = 0; i < 3; i++) p['p' + i] = bars;
      await SYNC.review({ kind: 'trade-review', trades: [{ id: 'p0' }], acct: {} }, p, true); return Object.keys(p).length; });
    const n3 = Object.keys(G.gists[rid].files).filter(k => /^review-paths-/.test(k)).length;
    delete G.gists[rid].files['review-paths-' + n3 + '.json'];   /* the other device's smaller review removed the last part */
    const e3 = await pg.evaluate(() => SYNC.review({ kind: 'trade-review', trades: [{ id: 'p1' }], acct: {} }, { p1: [[1.7e9, 1.1, 1.1, 1.1, 1.1]] }, true).then(id => 'ok ' + id, e => 'err ' + e.message));
    const R3 = G.gists[rid].files;
    ok(n3 > 1 && /^ok /.test(e3) && JSON.parse(R3['review.json']).trades[0].id === 'p1' && Object.keys(R3).every(k => /^(README\.md|review\.json|review-paths-1\.json)$/.test(k)), W + ': a part file already removed by another device does not make GitHub refuse the review (' + e3 + ', ' + Object.keys(R3).join(',') + ')');
    await pg.click('#trClose');
    /* automatic: a review older than a day runs again in full by itself when the Trade screen opens, and goes up */
    await pg.evaluate(() => { const T = JSON.parse(localStorage.tt_tr); T.last.at = Date.now() - 25 * 36e5; delete T.last.full; localStorage.tt_tr = JSON.stringify(T); });
    const n0 = G.calls.filter(c => c.startsWith('PATCH /gists/' + rid)).length;
    await pg.reload();
    await pg.waitForFunction(() => { const T = JSON.parse(localStorage.tt_tr); return window.TT && TT.tr && Date.now() - T.last.at < 6e4 && !TT.tr.A().busy; }, null, { timeout: 60000 });
    await pg.waitForTimeout(800);
    ok(G.calls.filter(c => c.startsWith('PATCH /gists/' + rid)).length > n0 && JSON.parse(G.gists[rid].files['review.json']).trades.length === 2, W + ': an old review runs again by itself and is sent to the gist');
    ok(/Last review/.test(await pg.textContent('#hmTr')), W + ': Trade screen box shows the new review');
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
