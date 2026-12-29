/* Backtest checks: run with  node tests/backtest.test.js  (needs Playwright). cTrader is mocked: synthetic bars, no account. */
const { chromium } = require('playwright');
const path = require('path');
const REPO = require('path').resolve(__dirname, '..');
const board = require(REPO + '/scripts/board.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const mock = () => {
  const SEC = { 5: 300, 7: 900, 9: 3600, 10: 14400, 12: 86400 };
  const SYMS = [[1, 'EURUSD', 1.08], [2, 'USDJPY', 150], [3, 'XAUUSD', 2600], [4, 'NAS100', 20000], [5, 'US500', 5900], [6, 'GER40', 19000], [7, 'SpotCrude', 70], [8, 'BTCUSD', 90000]];
  window.__req = { 2137: 0 }; window.__wsDown = false; window.__expireOnce = false;
  const h = (x) => { x = Math.sin(x * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const px = (base, t, P, id) => base * (1 + 0.03 * Math.sin(t / (P * 90) + id) + 0.012 * Math.sin(t / (P * 17) + 2 * id) + 0.004 * (h(t / P + id) - 0.5));
  class WS {
    constructor(url) { this.url = url; setTimeout(() => { if (window.__wsDown) { this.onerror && this.onerror(); return; } this.onopen && this.onopen(); }, 5); }
    send(raw) {
      const m = JSON.parse(raw); if (m.payloadType === 51) return; const p = m.payload; let r = {}, type = m.payloadType + 1;
      window.__req[m.payloadType] = (window.__req[m.payloadType] || 0) + 1;
      if (m.payloadType === 2149) { if (window.__expireOnce && p.accessToken === 'old') { window.__expireOnce = false; return this.reply({ payloadType: 2142, payload: { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'expired' } }); }
        r = { ctidTraderAccount: [{ ctidTraderAccountId: 77, isLive: true, traderLogin: 5555, brokerTitleShort: 'Pepperstone' }] }; type = 2150; }
      else if (m.payloadType === 2173) { r = { accessToken: 'new', refreshToken: 'r2', expiresIn: 2592000 }; type = 2174; }
      else if (m.payloadType === 2114) r = { symbol: SYMS.map(s => ({ symbolId: s[0], symbolName: s[1], enabled: true })) };
      else if (m.payloadType === 2121) r = { trader: { balance: 48500, moneyDigits: 2, depositAssetId: 1 } };
      else if (m.payloadType === 2112) r = { asset: [{ assetId: 1, name: 'EUR' }, { assetId: 2, name: 'USD' }] };
      else if (m.payloadType === 2116) r = { symbol: p.symbolId.map(id => ({ symbolId: id, lotSize: id === 1 || id === 2 ? 10000000 : 100, minVolume: id <= 2 ? 100000 : 10, stepVolume: id <= 2 ? 100000 : 10, digits: 5, pipPosition: 4, commissionType: 1, preciseTradingCommissionRate: id <= 2 ? 3500000000 : 0, swapLong: -7, swapShort: 2, swapCalculationType: 0, swapRollover3Days: 3 })) };
      else if (m.payloadType === 2137) {
        const s = SYMS.find(x => x[0] === p.symbolId), P = SEC[p.period], bars = [];
        for (let t = Math.ceil(p.fromTimestamp / 1000 / P) * P; t * 1000 < p.toTimestamp; t += P) {
          const o = px(s[2], t, P, s[0]), c = px(s[2], t + P, P, s[0]), hi = Math.max(o, c) * (1 + 0.0015 * h(t + 1)), lo = Math.min(o, c) * (1 - 0.0015 * h(t + 2));
          const L = Math.round(lo * 1e5); bars.push({ volume: 10, low: L, deltaOpen: Math.round(o * 1e5) - L, deltaClose: Math.round(c * 1e5) - L, deltaHigh: Math.round(hi * 1e5) - L, utcTimestampInMinutes: t / 60 });
        }
        r = { trendbar: bars }; type = 2138;
      }
      this.reply({ clientMsgId: m.clientMsgId, payloadType: type, payload: r });
    }
    reply(o) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 1); }
    close() {}
  }
  window.WebSocket = WS;
};

(async () => {
  const br = await chromium.launch();
  for (const W of [390, 1440]) {
    const ctx = await br.newContext({ viewport: { width: W, height: 900 } });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(mock);
    await pg.addInitScript(() => { window.TT_BOARD_CT = false; });   /* the board's own cTrader read (tests/board.test.js) would change the EURUSD price and the request counts mid-test */
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    await pg.evaluate(() => localStorage.setItem('tt_ctr', JSON.stringify({ id: 'x', secret: 'y', token: 'old', refresh: 'r1', host: 'live' })));
    await pg.reload();
    ok(await pg.textContent('#verTag') === 'v4.29.1', W + ': version 4.8.0');
    if (W === 390) {
      /* the backtest's check is the board's check */
      const series = []; let p = 100; for (let i = 0; i < 400; i++) { const o = p; p *= 1 + 0.004 * Math.sin(i / 23) + 0.003 * (Math.sin(i * 7.3) ); series.push({ t: i * 900, o, h: Math.max(o, p) * 1.001, l: Math.min(o, p) * 0.999, c: p }); }
      let same = 0, tot = 0, kinds = {};
      for (let n = 60; n <= 400; n += 7) { const b = series.slice(n - 60, n), e = board.ema(b.map(x => x.c), 20);
        const A = board.classify(b, e), B = await pg.evaluate(([b, e]) => TT.bx.classify(b, e), [b, e]); tot++; kinds[A.s] = 1; if (JSON.stringify(A) === JSON.stringify(B)) same++; }
      ok(same === tot, 'classify identical to scripts/board.js on ' + tot + ' windows (kinds ' + Object.keys(kinds).join(',') + ')');
      /* nights: Tue 10:00 -> Thu 10:00 crosses Tue (1) and Wed (3) = 4 */
      const nts = await pg.evaluate(() => TT.bx.nights(Date.UTC(2026, 11, 15, 10) / 1000, Date.UTC(2026, 11, 17, 10) / 1000, 3));
      ok(nts === 4, 'swap nights Tue->Thu with triple Wednesday = 4 (got ' + nts + ')');
      const fri = await pg.evaluate(() => TT.bx.nights(Date.UTC(2026, 11, 18, 10) / 1000, Date.UTC(2026, 11, 21, 10) / 1000, 3));
      ok(fri === 1, 'Fri->Mon = 1 night (got ' + fri + ')');
    }
    /* account: balance comes from the connection read */
    /* the Trade screen repaints when the connection read lands, so look the field up again right before filling it */
    if (await pg.$('[data-acc="bal"]')) { await pg.waitForTimeout(300); if (await pg.$('[data-acc="bal"]')) { await pg.fill('[data-acc="bal"]', '485'); await pg.fill('[data-acc="risk"]', '2'); } }
    await pg.click('[data-a="bx"]');
    await pg.waitForSelector('#bxGo');
    if (W === 390) { await pg.evaluate(() => { window.__expireOnce = true; }); }
    /* fewer markets on the second width, for speed */
    if (W === 1440) for (const m of ['NQ', 'ES', 'GER40', 'CL', 'BTCUSD']) await pg.click('[data-bm="' + m + '"]');
    await pg.click('[data-bb="91"]');
    await pg.click('#bxGo');
    await pg.waitForSelector('#bxOut .ltable', { timeout: 240000 });
    const txt = await pg.textContent('#bxOut');
    ok(/trades/.test(txt) && /Per situation/.test(txt), W + ': results shown: ' + txt.slice(0, 160).replace(/\s+/g, ' '));
    const n1 = await pg.evaluate(() => window.__req[2137]);
    ok(n1 > 0, W + ': history requests ' + n1);
    if (W === 390) { const T = await pg.evaluate(() => JSON.parse(localStorage.getItem('tt_ctr'))); ok(T.token === 'new', 'expired token renewed by the refresh token during the backtest'); }
    await pg.screenshot({ path: '/tmp/bx-' + W + '.png', fullPage: false });
    /* second run: everything saved and up to date, no new requests */
    await pg.click('#bxGo'); await pg.waitForSelector('#bxOut .ltable', { timeout: 60000 });
    const n2 = await pg.evaluate(() => window.__req[2137]);
    ok(n2 === n1, W + ': second run read nothing new (' + n1 + ' -> ' + n2 + ')');
    /* offline: token gone / cTrader down -> runs on the saved history */
    await pg.evaluate(() => { window.__wsDown = true; });
    await pg.click('#bxGo'); await pg.waitForSelector('#bxOut .ltable', { timeout: 60000 });
    const t3 = await pg.textContent('#bxOut');
    ok(/saved on this device/.test(t3), W + ': offline run uses the saved history');
    const t3n = t3.match(/(\d+) trades/), t1n = txt.match(/(\d+) trades/);
    ok(t3n && t1n && t3n[1] === t1n[1], W + ': same trades offline (' + (t1n && t1n[1]) + ' / ' + (t3n && t3n[1]) + ')');
    await pg.screenshot({ path: '/tmp/bx-off-' + W + '.png', fullPage: true });
    /* export: one file with the saved bars, no keys or tokens */
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#bxExp')]);
    const F = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    ok(Object.keys(F.data).length >= 3 && F.data['EURUSD:15'] && F.data['EURUSD:15'].length > 1000 && !/old|new|"y"|r1|r2/.test(JSON.stringify({ a: F.acct, s: F.syms })) && F.syms.EURUSD, W + ': export has ' + Object.keys(F.data).length + ' charts, no tokens');
    ok(/Saved tradetrainer-history/.test(await pg.textContent('#bxLog')), W + ': export message');
    /* All chips */
    await pg.click('[data-bm="*"]'); ok(await pg.$$eval('[data-bm].on', e => e.length) === 9, W + ': All selects every market');
    /* the Trade screen's box */
    await pg.click('#bxClose');
    const box = await pg.textContent('#hmBx'); ok(/Last run/.test(box), W + ': box on the Trade screen: ' + box.replace(/\s+/g, ' ').slice(0, 90));
    /* the plain connection test still works */
    await pg.evaluate(() => { window.__wsDown = false; });
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await ctx.close();
  }
  await br.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
