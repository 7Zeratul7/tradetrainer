/* Trade review: run with  node tests/review.test.js  (needs Playwright). cTrader is mocked: two made-up trades on made-up 5-minute bars. */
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
(async () => {
  const br = await chromium.launch();
  for (const W of [390, 1440]) {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(mock, T0);
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    await pg.evaluate(() => localStorage.setItem('tt_ctr', JSON.stringify({ id: 'x', secret: 'y', token: 't', host: 'live', last: { t: Date.now(), bal: 485, syms: {} } })));
    await pg.reload();
    ok(await pg.textContent('#verTag') === 'v4.8.3', W + ': version 4.8.3');
    const bal = await pg.$('[data-acc="bal"]'); if (bal) { await bal.fill('485'); await pg.fill('[data-acc="risk"]', '2'); }
    await pg.click('[data-a="tr"]'); await pg.click('[data-td="30"]'); await pg.click('#trGo');
    await pg.waitForSelector('#trOut .ltable', { timeout: 60000 });
    const txt = (await pg.textContent('#trOut')).replace(/\s+/g, ' ');
    ok(await pg.evaluate(() => window.__blocked === 1 && window.__req[2133] >= 2), W + ': rate limit (BLOCKED_PAYLOAD_TYPE) waited and asked again instead of stopping');
    ok(/2 closed trades/.test(txt), W + ': two closed trades found');
    const late = await pg.evaluate(() => TT.tr.positions(
      [{ positionId: 300, symbolId: 1, executionTimestamp: 1e12, executionPrice: 2000, tradeSide: 1, dealStatus: 2, filledVolume: 100 },
       { positionId: 300, symbolId: 1, executionTimestamp: 1e12 + 6e5, executionPrice: 1980, tradeSide: 2, dealStatus: 2, filledVolume: 100, closePositionDetail: { entryPrice: 2000, grossProfit: -2000, swap: 0, commission: 0, closedVolume: 100, moneyDigits: 2 } }],
      [{ orderId: 31, positionId: 300, orderType: 1, executionPrice: 2000, tradeData: { symbolId: 1, tradeSide: 1, openTimestamp: 1e12 } },
       { orderId: 32, positionId: 300, orderType: 'STOP_LOSS_TAKE_PROFIT', stopPrice: 1980, tradeData: { symbolId: 1, tradeSide: 2, openTimestamp: 1e12 + 1e4 } }], { 1: 'XAUUSD' }));
    ok(late.length === 1 && late[0].sl === 1980, W + ': a stop added after entry (stop-loss order) is found');
    ok(/\+9\.40/.test(txt) || /\u2212?10\.80/.test(txt) || /€/.test(txt), W + ': net money shown');
    const rows = await pg.$$eval('#trOut .ltable', t => t[t.length - 1].innerText);
    ok(/closed early/.test(rows), W + ': the buy closed at +0.5R before a +2.35R move is "closed early"');
    ok(/stopped, then \+3R/.test(rows), W + ': the stopped sell that went on to +3.8R is flagged');
    ok(/\+0\.50R/.test(rows) && /\u22121\.00R/.test(rows), W + ': R taken +0.50 and -1.00 from the stops in the orders (absolute and relative)');
    ok(/take profit too early/.test(txt) && /stop was in the noise/.test(txt), W + ': summary explains exits and stops');
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#trExp')]);
    const F = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    ok(F.kind === 'trade-review' && F.trades.length === 2 && F.trades.every(x => x.rp && x.rp.taken != null), W + ': export has both trades with their replay');
    ok(F.trades.every(x => F.paths[x.id] && F.paths[x.id].length > 100 && F.paths[x.id][0][0] <= x.t0 - 86000), W + ': export has the 5m price path from a day before entry');
    ok(!/"(token|secret|refresh)"/.test(JSON.stringify(F)) && !JSON.stringify(F).includes('"y"'), W + ': export contains no keys');
    ok(/Saved tradetrainer-review-/.test(await pg.textContent('#trLog')), W + ': export says what was saved');
    await pg.click('#trClose');
    ok(/Last review/.test(await pg.textContent('#hmTr')), W + ': box on the Trade screen');
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
