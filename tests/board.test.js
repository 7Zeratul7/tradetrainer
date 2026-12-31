/* The market board on cTrader prices: run with  node tests/board.test.js  (needs Playwright).
   cTrader is mocked: gold and EURUSD trend up on every timeframe; the scheduled (Yahoo) board is a made-up one. */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const now = Math.floor(Date.now() / 1000);
const yahoo = { at: now - 3 * 3600, src: 'Yahoo Finance', m: { XAUUSD: { '15': null, '60': null, '240': null, '1440': null } } };
const mock = (fail) => {
  window.__bars = 0;
  const base = { 1: 3600, 2: 1.10 };   /* symbol 1 gold, symbol 2 EURUSD */
  class WS {
    constructor() { if (fail) { setTimeout(() => this.onerror && this.onerror(), 5); return; } setTimeout(() => this.onopen && this.onopen(), 5); }
    send(raw) {
      const m = JSON.parse(raw); if (m.payloadType === 51) return; const p = m.payload; let r = {};
      if (m.payloadType === 2149) r = { ctidTraderAccount: [{ ctidTraderAccountId: 77, isLive: true, traderLogin: 5555, brokerTitleShort: 'Pepperstone' }] };
      else if (m.payloadType === 2137) {
        window.__bars++;
        const sec = { 7: 900, 9: 3600, 10: 14400, 12: 86400 }[p.period], b0 = base[p.symbolId], step = b0 * 0.0004, bars = [];
        for (let t = Math.ceil(p.fromTimestamp / 1000 / sec) * sec; t * 1000 < p.toTimestamp; t += sec) {
          const i = t / sec - Math.floor(Date.now() / 1000 / sec) + 2000, w = (i % 3) - 1, c = b0 + i * step * 0.5 + w * step * 0.3, o = c - step * 0.6, L = Math.round((Math.min(o, c) - step * 0.3) * 1e5);
          bars.push({ low: L, deltaOpen: Math.round(o * 1e5) - L, deltaClose: Math.round(c * 1e5) - L, deltaHigh: Math.round((Math.max(o, c) + step * 0.3) * 1e5) - L, utcTimestampInMinutes: t / 60 });
        }
        r = { trendbar: bars };
      }
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ clientMsgId: m.clientMsgId, payloadType: m.payloadType + 1, payload: r }) }), 1);
    }
    close() {}
  }
  window.WebSocket = WS;
};
const CT = { id: 'x', secret: 'y', token: 't', host: 'live', last: { t: Date.now(), bal: 485, cur: 'EUR', broker: 'Pepperstone', syms: { XAUUSD: { id: 1, name: 'XAUUSD', lot: 100, min: 0.01, step: 0.01, digits: 2, pip: 2, raw: {} }, EURUSD: { id: 2, name: 'EURUSD', lot: 100000, min: 0.01, step: 0.01, digits: 5, pip: 4, raw: {} } } } };
(async () => {
  const br = await chromium.launch();
  for (const fail of [false, true]) {
    const pg = await br.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(mock, fail);
    await pg.addInitScript((ct) => { if (!localStorage.getItem('tt_ctr')) localStorage.setItem('tt_ctr', JSON.stringify(ct)); }, CT);
    await pg.route('**/board.json*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(yahoo) }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.37.0', (fail ? 'fail' : 'ok') + ': version 4.29.0');
    if (!fail) {
      await pg.waitForFunction(() => /cTrader account/.test((document.querySelector('#hmBoard') || {}).textContent || ''), null, { timeout: 20000 });
      const foot = (await pg.textContent('#hmBoard')).replace(/\s+/g, ' ');
      ok(/prices from your cTrader account \(Pepperstone\)/.test(foot) && !/not from your broker/.test(foot) && !/board is behind/.test(foot), 'footer names cTrader, no "behind": ' + foot.slice(-140));
      const cells = await pg.$$eval('[data-bc^="XAUUSD:"], [data-bc^="EURUSD:"]', e => e.map(x => x.getAttribute('data-bc') + '=' + x.className));
      ok(cells.filter(c => / tu/.test(c)).length === 8, 'gold and EURUSD read from cTrader on all four timeframes: ' + cells.join(' '));
      const n = await pg.evaluate(() => window.__bars);
      ok(n >= 8, 'trendbars asked from cTrader (' + n + ')');
      await pg.click('[data-a="bload"]'); await pg.waitForTimeout(4500);
      const n2 = await pg.evaluate(() => window.__bars);
      ok(n2 - n === 8, 'Refresh only asks the new bars, one request per chart (' + (n2 - n) + ')');
      await pg.click('[data-bc="XAUUSD:60"]'); await pg.waitForTimeout(300);
      const why = await pg.textContent('#hmBoard .hbwhy');
      ok(/Gold, 1-hour: trend up/.test(why), 'tapped box explains the cTrader chart: ' + why.slice(0, 80));
      const sug = await pg.$('.hmsug'); const st = sug ? await sug.textContent() : '';
      ok(!/fixed gap/.test(st), 'no "fixed gap from your broker" warning on cTrader prices');
    } else {
      await pg.waitForSelector('#hmBoard .hbgrid', { timeout: 15000 }); await pg.waitForTimeout(800);
      const foot = (await pg.textContent('#hmBoard')).replace(/\s+/g, ' ');
      ok(/prices from Yahoo Finance, not from your broker/.test(foot) && /cTrader could not be read/.test(foot), 'cTrader down: Yahoo board with the reason: ' + foot.slice(-160));
    }
    ok(!errs.length, (fail ? 'fail' : 'ok') + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close();
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
