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
  const orders = [{ orderId: 30, positionId: 300, executionPrice: 1.0971, stopLoss: 1.0951, tradeData: { symbolId: 1, tradeSide: 1, openTimestamp: ms(100) } }, { orderId: 11, positionId: 100, executionPrice: 1.1, stopLoss: 1.0980, tradeData: { symbolId: 1, tradeSide: 1, openTimestamp: ms(0) } },
    { orderId: 13, positionId: 200, executionPrice: 1.1047, relativeStopLoss: 200, tradeData: { symbolId: 1, tradeSide: 2, openTimestamp: ms(60) } }];
  window.__req = {};
  class WS {
    constructor() { setTimeout(() => this.onopen && this.onopen(), 5); }
    send(raw) {
      const m = JSON.parse(raw); if (m.payloadType === 51) return; const p = m.payload; let r = {}; window.__req[m.payloadType] = (window.__req[m.payloadType] || 0) + 1;
      if (m.payloadType === 2149) r = { ctidTraderAccount: [{ ctidTraderAccountId: 77, isLive: true, traderLogin: 5555 }] };
      else if (m.payloadType === 2124) r = { position: window.__open ? [{ positionId: 300, price: 1.0971, stopLoss: window.__sl || 1.0971, takeProfit: 1.1031, swap: 0, commission: -30, moneyDigits: 2, tradeData: { symbolId: 1, volume: 1000, tradeSide: 1, openTimestamp: ms(100) } }] : [] };
      else if (m.payloadType === 2114) r = { symbol: [{ symbolId: 1, symbolName: 'EURUSD' }, { symbolId: 9, symbolName: 'AUDCAD' }] };
      if (m.payloadType === 2133 && !window.__blocked) { window.__blocked = 1; setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ clientMsgId: m.clientMsgId, payloadType: 2142, payload: { errorCode: 'BLOCKED_PAYLOAD_TYPE', description: 'You are being rate limited' } }) }), 1); return; }
      else if (m.payloadType === 2133) r = { deal: deals.concat(window.__extra || []).filter(d => d.executionTimestamp >= p.fromTimestamp && d.executionTimestamp < p.toTimestamp), hasMore: false };
      else if (m.payloadType === 2175) r = { order: orders.filter(o => o.tradeData.openTimestamp >= p.fromTimestamp && o.tradeData.openTimestamp < p.toTimestamp), hasMore: false };
      else if (m.payloadType === 2137) { const bars = []; for (let t = Math.ceil(p.fromTimestamp / 300000) * 300; t * 1000 < p.toTimestamp; t += 300) { const i = (t - T0) / 300, o = P(i - 1), c = P(i), L = Math.round(Math.min(o, c) * 1e5);
          bars.push({ low: L, deltaOpen: Math.round(o * 1e5) - L, deltaClose: Math.round(c * 1e5) - L, deltaHigh: Math.round(Math.max(o, c) * 1e5) - L, utcTimestampInMinutes: t / 60 }); } r = { trendbar: bars }; }
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ clientMsgId: m.clientMsgId, payloadType: m.payloadType + 1, payload: r }) }), 1);
      /* live prices: after a spot subscription cTrader pushes bid/ask (in 1/100000); after a live-bar subscription the bar comes along */
      const ev = (pl) => setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ payloadType: 2131, payload: Object.assign({ ctidTraderAccountId: 77, symbolId: 1, timestamp: Date.now() }, pl) }) }), 20);
      if (m.payloadType === 2127 && window.__spot) ev({ bid: Math.round(window.__spot.bid * 1e5), ask: Math.round(window.__spot.ask * 1e5) });
      if (m.payloadType === 2135 && window.__lbar) { const sec = { 5: 300, 7: 900, 9: 3600, 10: 14400, 12: 86400 }[p.period], t = Math.floor(Date.now() / 1000 / sec) * sec, B = window.__lbar, L = Math.round(B.l * 1e5);
        ev({ bid: Math.round(window.__spot.bid * 1e5), trendbar: [{ period: p.period, low: L, deltaOpen: Math.round(B.o * 1e5) - L, deltaHigh: Math.round(B.h * 1e5) - L, deltaClose: Math.round(B.c * 1e5) - L, utcTimestampInMinutes: t / 60, volume: 10 }] }); }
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
    ok(await pg.textContent('#verTag') === 'v4.38.0', W + ': version 4.10.0');
    const bal = await pg.$('[data-acc="bal"]'); if (bal) { await bal.fill('485'); await pg.fill('[data-acc="risk"]', '2'); }
    await pg.click('[data-a="tr"]'); await pg.click('[data-td="30"]'); await pg.click('#trGo');
    await pg.waitForSelector('#trOut .ltable', { timeout: 60000 });
    const txt = (await pg.textContent('#trOut')).replace(/\s+/g, ' ');
    ok(await pg.evaluate(() => window.__blocked === 1 && window.__req[2133] >= 2), W + ': rate limit (BLOCKED_PAYLOAD_TYPE) waited and asked again instead of stopping');
    ok(/2 closed trades/.test(txt), W + ': two closed trades found');
    const lk = await pg.evaluate(() => JSON.parse(localStorage.tt_tr).last.T.map(x => [x.rp.lk === x.rp.taken, x.rp.lkOn, x.rp.be === x.rp.taken, typeof x.rp.beOn].join()));
    ok(lk.every(v => v === 'true,false,true,boolean'), W + ': replay stores what the +1R lock and break-even would have done (neither trade reached them) ' + JSON.stringify(lk));
    const sim = await pg.evaluate(() => { const b = []; const t0 = 1e9; const px = [1.1, 1.1016, 1.1032, 1.1018, 1.1015, 1.1040];   /* buy 1.1000, stop 1.0980: +1.6R, back to +0.75R, close +2R */
      px.forEach((p, i) => b.push({ t: t0 + i * 300, o: p, h: p + 0.0001, l: p - 0.0001, c: p })); return TT.tr.replay({ d: 1, e: 1.1, sl: 1.098, x: 1.104, t0: t0, t1: t0 + 6 * 300, gross: 1 }, b, 10); });
    ok(sim && sim.lkOn && sim.lk === 1 && sim.beOn && sim.be === 2, W + ': a trade that went +1.6R, dipped to +0.75R and closed +2R: the lock would have exited at +1R, break-even would have kept +2R (' + JSON.stringify(sim && [sim.lk, sim.be, sim.taken]) + ')');
    ok(sim && sim.ex && sim.ex.h1 === 1.5 && sim.ex.h2 === 2 && sim.ex.t1 === 2 && sim.ex.ts2 === null, W + ': other management replayed: half off at +1R = +1.5R, half at +2R = +2R, trail after +1R never hit = +2R, no time stop on a 30-min trade ' + JSON.stringify(sim && sim.ex));
    const flat = await pg.evaluate(() => { const b = []; const t0 = 1e9; for (let i = 0; i < 40; i++) b.push({ t: t0 + i * 300, o: 1.1002, h: 1.1003, l: 1.1001, c: 1.1002 });
      return TT.tr.replay({ d: 1, e: 1.1, sl: 1.098, x: 1.1002, t0: t0, t1: t0 + 40 * 300, gross: 1 }, b, 10).ex; });
    ok(flat && flat.ts2 === 0.1 && flat.ts4 === null && flat.t1 === 0.1 && flat.best === 0.15, W + ': a trade flat for 3h20 is closed by the 2-hour time stop at +0.1R, the 4-hour one never came, the trail never switched on (last price counts), the chart offered +0.15R ' + JSON.stringify(flat));
    const past = await pg.evaluate(() => { const b = []; const t0 = 1e9; const px = [1.1, 1.101, 1.102, 1.103, 1.104, 1.105, 1.106, 1.107, 1.1082, 1.105];   /* buy 1.1000, stop 1.0980, closed +2R at bar 4, the chart went on to +4R */
      px.forEach((p, i) => b.push({ t: t0 + i * 300, o: p, h: p + 0.0001, l: p - 0.0001, c: p })); return TT.tr.replay({ d: 1, e: 1.1, sl: 1.098, x: 1.104, t0: t0, t1: t0 + 4 * 300 + 10, gross: 1 }, b, 10).ex; });
    ok(past && past.tp4 === 4 && past.tp5 === 2.5 && past.tp2 === 2 && past.best >= 4, W + ': targets run on the chart past your exit: closed at +2R, a +4R target would have filled later, +5R never came (last price +2.5R) ' + JSON.stringify(past && [past.tp2, past.tp4, past.tp5, past.best]));
    const solo = await pg.evaluate(() => { const mk = (big, small) => Array.from({ length: 20 }, (_, i) => ({ id: 'L' + i, mk: 'EURUSD', d: 1, t0: 1.79e9 + i * 86400, t1: 1.79e9 + i * 86400 + 3600, net: 1, rp: { taken: 0, mfe: 0.5, by: 'stop', ex: { ch: i === 0 ? big : small } } }));
      const st = T => TT.st.lab(T).filter(r => r.sp.k === 'ch')[0]; const a = st(mk(20, 0.02)), b = st(mk(20, 0.2)); return [a.s, b.s]; });
    ok(solo[0] !== 'up' && solo[1] === 'up', W + ': rule lab: a rule carried by one lucky trade is not active, the same rule with steady small gains is ' + JSON.stringify(solo));
    const vr = await pg.evaluate(() => { const T = Array.from({ length: 20 }, (_, i) => ({ id: 'V' + i, mk: 'EURUSD', d: 1, t0: 1.79e9 + i * 86400, t1: 1.79e9 + i * 86400 + 3600, net: 1, rp: { taken: 0, mfe: 0.5, by: 'stop', ex: { tp2: 0.3, tp3: 0.5, ch: 0.2 } } }));
      const R = TT.st.lab(T).filter(r => ['tp:2', 'tp:3', 'ch'].includes(r.id)); return R.map(r => r.id + ':' + r.s + (r.vs ? '>' + r.vs.id : '')); });
    ok(JSON.stringify(vr) === JSON.stringify(['tp:3:up', 'tp:2:alt>tp:3', 'ch:alt>tp:3']), W + ': rule lab: of several proven exit plans only the best is active, the others are variants of it ' + JSON.stringify(vr));
    const tie = await pg.evaluate(() => { const T = Array.from({ length: 30 }, (_, i) => ({ id: 'W' + i, mk: 'EURUSD', d: 1, t0: 1.79e9 + i * 86400, t1: 1.79e9 + i * 86400 + 3600, net: 1, rp: { taken: 0, mfe: 0.5, by: 'stop', ex: { tp2: 0.3, sw1: i < 20 ? 0.5 : null, sw13: i < 20 ? 0.5 : -0.05 } } }));
      return TT.st.lab(T).filter(r => ['sw:m1', 'sw13'].includes(r.id)).map(r => r.id + ':' + r.s + ':' + r.dR.toFixed(1)); });
    ok(tie[0] === 'sw13:up:9.5' && tie[1] === 'sw:m1:alt:10.0', W + ': rule lab: a plan with a target on every trade wins a near tie with one that covers only some trades ' + JSON.stringify(tie));
    const late = await pg.evaluate(() => TT.tr.positions(
      [{ positionId: 300, symbolId: 1, executionTimestamp: 1e12, executionPrice: 2000, tradeSide: 1, dealStatus: 2, filledVolume: 100 },
       { positionId: 300, symbolId: 1, executionTimestamp: 1e12 + 6e5, executionPrice: 1980, tradeSide: 2, dealStatus: 2, filledVolume: 100, closePositionDetail: { entryPrice: 2000, grossProfit: -2000, swap: 0, commission: 0, closedVolume: 100, moneyDigits: 2 } }],
      [{ orderId: 31, positionId: 300, orderType: 1, executionPrice: 2000, tradeData: { symbolId: 1, tradeSide: 1, openTimestamp: 1e12 } },
       { orderId: 32, positionId: 300, orderType: 'STOP_LOSS_TAKE_PROFIT', stopPrice: 1980, tradeData: { symbolId: 1, tradeSide: 2, openTimestamp: 1e12 + 1e4 } }], { 1: 'XAUUSD' }));
    ok(late.length === 1 && late[0].sl === 1980, W + ': a stop added after entry (stop-loss order) is found');
    const rev = await pg.evaluate(() => TT.tr.positions(
      [{ positionId: 400, symbolId: 2, executionTimestamp: 1e12, executionPrice: 7373.8, tradeSide: 1, dealStatus: 2, filledVolume: 25 },
       { positionId: 400, symbolId: 2, executionTimestamp: 1e12 + 6e4, executionPrice: 7330, tradeSide: 2, dealStatus: 2, filledVolume: 75, closePositionDetail: { entryPrice: 7373.8, grossProfit: -1020, swap: 0, commission: -2, closedVolume: 25, moneyDigits: 2 } },
       { positionId: 400, symbolId: 2, executionTimestamp: 1e12 + 9e6, executionPrice: 7268, tradeSide: 1, dealStatus: 2, filledVolume: 50, closePositionDetail: { entryPrice: 7330, grossProfit: 2880, swap: 0, commission: -4, closedVolume: 50, balance: 54820, moneyDigits: 2 } }],
      [{ orderId: 41, positionId: 400, orderType: 1, executionPrice: 7373.8, stopLoss: 7351.1, takeProfit: 7400.7, tradeData: { symbolId: 2, tradeSide: 1, openTimestamp: 1e12 } },
       { orderId: 42, positionId: 400, orderType: 1, executionPrice: 7330, tradeData: { symbolId: 2, tradeSide: 2, openTimestamp: 1e12 + 6e4 } },
       { orderId: 43, positionId: 400, orderType: 'STOP_LOSS_TAKE_PROFIT', stopPrice: 7352, limitPrice: 7200, tradeData: { symbolId: 2, tradeSide: 1, openTimestamp: 1e12 + 12e4 } }], { 2: 'ES' }));
    const rv = rev.map(x => [x.id, x.d, x.e, x.x, x.vol, x.sl, x.tp, x.net].join(' '));
    ok(JSON.stringify(rv) === JSON.stringify(['400-1 1 7373.8 7330 25 7351.1 7400.7 -10.22', '400 -1 7330 7268 50 7352 7200 28.76']), W + ': a position that turned from buy to sell is two trades, each with its own side, entry, stop and money ' + JSON.stringify(rv));
    ok(/\+9\.40/.test(txt) || /\u2212?10\.80/.test(txt) || /€/.test(txt), W + ': net money shown');
    const rows = await pg.$$eval('#trOut .ltable', t => t[t.length - 1].innerText);
    ok(/closed early/.test(rows), W + ': the buy closed at +0.5R before a +2.35R move is "closed early"');
    ok(/stopped, then \+3R/.test(rows), W + ': the stopped sell that went on to +3.8R is flagged');
    ok(/\+0\.50R/.test(rows) && /\u22121\.00R/.test(rows), W + ': R taken +0.50 and -1.00 from the stops in the orders (absolute and relative)');
    ok(/take profit too early/.test(txt) && /stop was in the noise/.test(txt), W + ': summary explains exits and stops');
    ok(/FTMO ready\? \d of 6 met/.test(txt) && await pg.$$eval('#ftMeter .hmck', e => e.length) === 6 && await pg.$eval('[data-ft="count"]', e => e.className.includes('dn')) && await pg.$eval('[data-ft="day"]', e => e.className.includes('up')), W + ': FTMO meter: 6 criteria, 2 trades is "not yet" for count, a -1R day is fine');
    ok(/FTMO ready: \d of 6/.test(await pg.evaluate(() => { document.querySelector('#trClose').click(); return document.querySelector('#hmTr').textContent; })) , W + ': Trade screen box shows the FTMO score');
    await pg.click('[data-a="tr"]');
    const ft = await pg.evaluate(() => { const D = 86400, base = Date.UTC(2026, 0, 5, 9) / 1000, T = [];
      for (let i = 0; i < 120; i++) { const t0 = base + Math.floor(i / 2) * D * 1.1 + (i % 2) * 7200, r = i % 3 === 0 ? -1 : 1; T.push({ t0, t1: t0 + 3600, net: r * 10, rp: { taken: r, mfe: Math.max(r, 0.5) } }); }
      const good = TT.tr.ftmo(T);
      const bad = T.map(x => ({ ...x, rp: { ...x.rp } })); for (let i = 100; i < 108; i++) { bad[i].t0 = base + 70 * D + (i - 100) * 600; bad[i].t1 = bad[i].t0 + 300; bad[i].net = -10; bad[i].rp = { taken: -1, mfe: 1.2 }; }
      const b = TT.tr.ftmo(bad); return { g: good.C.map(c => c.k + ':' + c.s).join(' '), ready: good.ready, b: b.C.map(c => c.k + ':' + c.s).join(' '), day: b.a1.day, dd: b.a1.dd }; });
    ok(ft.ready && /count:up profit:up day:up dd:up be:up wait:up/.test(ft.g), W + ': 120 steady trades over 2 months = FTMO ready (' + ft.g + ')');
    ok(/day:dn/.test(ft.b) && /be:dn/.test(ft.b) && /wait:dn/.test(ft.b) && ft.day >= 8, W + ': 8 quick losses in one day fail worst day, break-even and 15-minute wait (' + ft.b + ', day ' + ft.day + '%)');
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#trExp')]);
    const F = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    ok(F.kind === 'trade-review' && F.trades.length === 2 && F.trades.every(x => x.rp && x.rp.taken != null), W + ': export has both trades with their replay');
    ok(F.trades.every(x => F.paths[x.id] && F.paths[x.id].length > 100 && F.paths[x.id][0][0] <= x.t0 - 86000), W + ': export has the 5m price path from a day before entry');
    ok(!/"(token|secret|refresh)"/.test(JSON.stringify(F)) && !JSON.stringify(F).includes('"y"'), W + ': export contains no keys');
    ok(/Saved tradetrainer-review-/.test(await pg.textContent('#trLog')), W + ': export says what was saved');
    const code = await pg.evaluate(() => { const S = JSON.parse(localStorage.tt_ctr); return 'TTC1:' + btoa(JSON.stringify({ id: S.id, secret: S.secret, token: S.token, refresh: 'r1' })); });
    await pg.click('#trClose');
    await pg.evaluate(() => { const S = JSON.parse(localStorage.tt_ctr); localStorage.tt_ctr_bak = localStorage.tt_ctr; delete S.token; localStorage.tt_ctr = JSON.stringify(S); });
    await pg.click('[data-a="tr"]');
    ok(await pg.$('#trCt') && /openapi\.ctrader\.com\/apps/.test(await pg.innerHTML('.ctHelp')) && await pg.$eval('.ctHelp', d => d.open), W + ': not connected: link to the connection screen and phone help shown on the review');
    await pg.click('#trCt'); await pg.fill('#ctPaste', 'nonsense'); await pg.click('#ctUse');
    ok(/not a connection code/.test(await pg.textContent('#ctLog')), W + ': a wrong code is refused');
    await pg.fill('#ctPaste', code); await pg.click('#ctUse'); await pg.waitForTimeout(300);
    ok(await pg.evaluate(() => { const S = JSON.parse(localStorage.tt_ctr); return S.token === 't' && S.refresh === 'r1' && S.id === 'x'; }), W + ': a connection code from another device fills in the keys');
    ok(await pg.$('#ctCopy') !== null, W + ': a connected device offers "Copy connection code"');
    await pg.click('#ctClose');

    ok(/Last review/.test(await pg.textContent('#hmTr')), W + ': box on the Trade screen');
    /* the Stats tab runs the review right on the page, for the window picked next to the button */
    await pg.evaluate(() => { localStorage.removeItem('tt_tr'); window.__blocked = 1; localStorage.tt_slog = JSON.stringify({ '100': { mk: 'EURUSD', d: 1, e: 1.1, t0: 1, sl0: 1.098, sl: 1.1, tp: null, seen: Math.floor(Date.now() / 1000), mv: [{ t: 2, k: 'sl', from: 1.098, to: 1.1, r: 0.6 }] } }); });
    await pg.click('nav [data-view="mystats"]');
    ok(await pg.$$eval('[data-rd]', b => b.map(x => x.textContent).join(',')) === '30 days,90 days,1 year', W + ': Stats tab: review window chips next to the button');
    await pg.click('[data-rd="30"]'); ok(await pg.evaluate(() => JSON.parse(localStorage.tt_tr).days === 30) && await pg.$eval('[data-rd="30"]', b => b.classList.contains('on')), W + ': Stats tab: picking 30 days is saved');
    await pg.click('#stRev');
    await pg.waitForFunction(() => /Updated/.test((document.getElementById('stLog') || {}).textContent || ''), null, { timeout: 60000 });
    ok(!(await pg.isVisible('#modal.on')) && await pg.isVisible('#view-mystats'), W + ': Stats tab: the review ran without opening a window');
    /* "Update to now": nothing new -> says so; a new closed trade -> only the last day of deals is read and the trade is added */
    const n0 = await pg.evaluate(() => JSON.parse(localStorage.tt_tr).last.T.length);
    await pg.click('#stNow');
    await pg.waitForFunction(() => /Up to date/.test((document.getElementById('stLog') || {}).textContent || ''), null, { timeout: 30000 });
    ok(true, W + ': Update to now with nothing new says it is up to date');
    const q0 = await pg.evaluate(() => { const ms = Date.now() - 2 * 36e5; window.__extra = [
      { dealId: 7, orderId: 17, positionId: 700, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms, executionPrice: 1.0971, tradeSide: 1, dealStatus: 2, moneyDigits: 2 },
      { dealId: 8, orderId: 18, positionId: 700, volume: 1000, filledVolume: 1000, symbolId: 1, executionTimestamp: ms + 36e5, executionPrice: 1.0981, tradeSide: 2, dealStatus: 2, moneyDigits: 2,
        closePositionDetail: { entryPrice: 1.0971, grossProfit: 1000, swap: 0, commission: -60, balance: 47480, closedVolume: 1000, moneyDigits: 2 } }];
      return Object.assign({}, window.__req); });
    await pg.click('#stNow');
    await pg.waitForFunction(() => /Updated/.test((document.getElementById('stLog') || {}).textContent || ''), null, { timeout: 30000 });
    const inc = await pg.evaluate((q0) => { const L = JSON.parse(localStorage.tt_tr).last; const x = L.T.find(t => t.id === '700'); return [L.T.length, (window.__req[2133] || 0) - (q0[2133] || 0), !!(x && x.rp), L.full < L.at, L.added]; }, q0);
    ok(inc[0] === n0 + 1 && inc[1] === 1 && inc[2] && inc[3] && inc[4] === 1, W + ': Update to now adds the new closed trade from one read of the last day, replayed, old trades kept ' + JSON.stringify(inc) + ' was ' + n0);
    await pg.evaluate(() => { window.__extra = []; });
    /* open trades, live: one buy with its stop moved to entry; first stop from the opening order */
    await pg.evaluate(() => { window.__open = 1; const S = JSON.parse(localStorage.tt_ctr); S.last = Object.assign(S.last || {}, { syms: { EURUSD: { id: 1, name: 'EURUSD', lot: 100000, min: 0.01, step: 0.01, digits: 5 } } }); localStorage.tt_ctr = JSON.stringify(S); });
    /* open trades live on the Trade tab now; the Dashboard links to them */
    ok(await pg.$('#myStatsBody #stOpen') === null && /open trades?|Your open trades/i.test(await pg.textContent('.sttotrade')), W + ': Dashboard has no copy of the open trades, only a link to the Trade tab');
    await pg.click('.sttotrade [data-totrade="hmLive"]');
    ok(await pg.isVisible('#view-home') && await pg.$('#homeBody #hmLive #stOpen') !== null, W + ': the link opens the Trade tab with the open trades');
    await pg.click('#stORef');
    await pg.waitForSelector('#stOpen .stoc', { timeout: 30000 });
    ok(await pg.evaluate(() => document.getElementById('hmJumpN').textContent === '1' && !document.getElementById('hmJumpN').hidden), W + ': the jump bar counts the open trade');
    const op = (await pg.textContent('#stOpen')).replace(/\s+/g, ' ');
    ok(/Buy EURUSD/.test(op) && /Now\s*[+−]0\.\d\dR/.test(op) && /Stop\s*\+0\.00R/.test(op), W + ': open trade shows R now, best and the stop in R from the first stop (' + op.slice(0, 160) + ')');
    const ch = await pg.evaluate(() => { const g = document.querySelector('#stOpen .stoch svg'); return g ? [g.querySelectorAll('rect').length, [...g.querySelectorAll('text')].map(t => t.textContent).join('|')] : null; });
    ok(ch && ch[0] >= 3 && /Entry 1\.09710/.test(ch[1]) && /SL \+0\.0R 1\.09710/.test(ch[1]) && /First SL 1\.09510/.test(ch[1]) && /TP \+3\.0R 1\.10310/.test(ch[1]), W + ': open trade has a candle chart with entry, first stop, stop now and target ' + JSON.stringify(ch));
    const none = await pg.evaluate(() => { const b = []; const t0 = 1.79e9; for (let i = 0; i < 400; i++) b.push({ t: t0 + i * 300, o: 2000, h: 2000.5, l: 1999.5, c: 2000 });
      const o = TT.st.openOne({ id: '9', mk: 'XAUUSD', d: -1, e: 2000, sl: 2030, slNow: 2030, tp: null, t0: t0 + 300 * 300, cost: 0 }, b); return [o.swPx, o.dist]; });
    ok(none[0] == null && none[1] === 30, W + ': a sell with a wide stop and no low +0.5R below in the day before has no swing target ' + JSON.stringify(none));
    const late2 = await pg.evaluate(() => { const L = JSON.parse(localStorage.tt_slog || '{}'); L['77'] = { mk: 'USDJPY', d: 1, e: 162.729, t0: 1798469558, sl0: 162.485, tp0: 163.239, sl: 162.485, tp: 163.239, seen: Math.floor(Date.now() / 1000), mv: [] }; localStorage.tt_slog = JSON.stringify(L);
      const R = TT.st.slRecord([{ id: '77', mk: 'USDJPY', d: 1, e: 162.729, t0: 1798469558, slNow: 162.485, tp: 163.239, sl0: 162.023 }], null); return R['77']; });
    ok(late2.sl0 === 162.023 && late2.mv.length === 1 && late2.mv[0].t == null && late2.mv[0].from === 162.023 && late2.mv[0].to === 162.485, W + ': first stop learnt later from the order history: the earlier move shows as "before" ' + JSON.stringify(late2 && late2.mv));
    /* Mark's EURUSD sell, 31 Dec: stop moved past entry (in profit); the old app took that stop for the first stop and the card said "no stop" */
    const prof = await pg.evaluate(() => { const L = JSON.parse(localStorage.tt_slog || '{}'); L['88'] = { mk: 'EURUSD', d: -1, e: 1.06577, t0: 1798500000, sl0: 1.06353, tp0: 1.05293, sl: 1.06353, tp: 1.05293, seen: Math.floor(Date.now() / 1000),
        mv: [{ t: null, k: 'sl', from: 1.06353, to: 1.06935, r: null }, { t: 1798502000, k: 'sl', from: 1.06935, to: 1.06353, r: 2.7 }] }; localStorage.tt_slog = JSON.stringify(L);
      const f = TT.st.slFirst(L['88']); const R = TT.st.slRecord([{ id: '88', mk: 'EURUSD', d: -1, e: 1.06577, t0: 1798500000, slNow: 1.06353, tp: 1.05293, sl0: f }], null)['88'];
      const b = []; for (let i = 0; i < 300; i++) b.push({ t: 1798500000 - 86400 + i * 300, o: 1.064, h: 1.0642, l: 1.0638, c: 1.064 });
      const o = TT.st.openOne({ id: '88', mk: 'EURUSD', d: -1, e: 1.06577, sl: f, slNow: 1.06353, tp: 1.05293, t0: 1798500000, cost: 0 }, b);
      const o2 = TT.st.openOne({ id: '89', mk: 'EURUSD', d: -1, e: 1.06577, sl: null, slNow: 1.06353, tp: 1.05293, t0: 1798500000, cost: 0 }, b);
      const r2 = TT.st.openRules(o2, []).map(x => x.t).join('|');
      return { f, sl0: R.sl0, mv: R.mv.length, from: R.mv[0] && R.mv[0].from, stopR: o.stopR != null ? +o.stopR.toFixed(2) : null, r: o.r != null, r2 }; });
    ok(prof.f === 1.06935 && prof.sl0 === 1.06935 && prof.mv === 1 && prof.from === 1.06935 && prof.stopR === 0.63 && prof.r && /past entry at 1\.06353/.test(prof.r2) && !/Set a stop/.test(prof.r2),
      W + ': a stop moved past entry is recognised: the real first stop is put back, the stop shows +0.63R, and without a first stop the card says the stop is past entry ' + JSON.stringify(prof));
    const auto = await pg.evaluate(() => { clearTimeout(TT.tr.A().due); TT.tr.A().due = 0; TT.tr.seen(['300', '301']); const a = !!TT.tr.A().due; TT.tr.seen(['300', '301']); TT.tr.seen(['300']); const b = !!TT.tr.A().due; clearTimeout(TT.tr.A().due); TT.tr.A().due = 0; return [a, b]; });
    ok(!auto[0] && auto[1], W + ': a position that disappears (closed) schedules a review by itself ' + JSON.stringify(auto));
    await pg.click('#stOpen .stobig');
    await pg.waitForFunction(() => { const B = TT.big.S(); return document.querySelector('#bigCh canvas') && Object.keys(B.bars).length > 10 && B.lines.length >= 5; }, null, { timeout: 30000 });
    const bg = await pg.evaluate(() => { const B = TT.big.S(); return [Object.keys(B.bars).length, B.lines.map(l => l.options().title).join(','), document.getElementById('bigUp').textContent]; });
    ok(/Entry/.test(bg[1]) && /First SL/.test(bg[1]) && /SL/.test(bg[1]) && /TP \+3\.0R/.test(bg[1]) && /SL \+0\.0R/.test(bg[1]) && /\+1R/.test(bg[1]) && /Prices updated \d\d:\d\d:\d\d/.test(bg[2]), W + ': big chart opens full screen with candles from cTrader, entry, stops, target and R lines, and when the prices were last updated ' + JSON.stringify(bg));
    { const r0 = await pg.evaluate(() => window.__req[2137] || 0); await pg.click('#bigRf');
      await pg.waitForFunction(() => { const b = document.getElementById('bigRf'); return b && !b.disabled && /Refresh$/.test(b.textContent); }, null, { timeout: 30000 });
      const rf = await pg.evaluate((r0) => [(window.__req[2137] || 0) > r0, Object.keys(TT.big.S().bars).length > 10, /stop and target read \d\d:\d\d:\d\d/.test(document.getElementById('bigUp').textContent)], r0);
      ok(rf.every(Boolean), W + ': Refresh on the big chart reads the prices, stop and target again ' + JSON.stringify(rf)); }
    await pg.click('#bigCh [data-tf="60"]'); await pg.waitForFunction(() => TT.big.S().tf === '60' && Object.keys(TT.big.S().bars).length > 10, null, { timeout: 30000 });
    ok(/Swing target \+\d+\.\dR at 1\.10670/.test(await pg.textContent('#bigNote')), W + ': the big chart says where the swing target is');
    await pg.keyboard.press('Escape'); ok(await pg.evaluate(() => !document.getElementById('bigCh') && !TT.big.S().api), W + ': timeframe switch works, Escape closes it and the cTrader link');
    /* live bid/ask from cTrader: the card and the big chart use the price a position closes at (bid for a buy, ask for a sell), not the last closed bar */
    await pg.evaluate(() => { window.__spot = { bid: 1.0991, ask: 1.0992 }; window.__lbar = { o: 1.0971, h: 1.0995, l: 1.0965, c: 1.0991 }; });
    await pg.click('#stORef'); await pg.waitForFunction(() => /Now\s*\+1\.00R/.test(document.getElementById('stOpen').textContent.replace(/\s+/g, ' ')), null, { timeout: 30000 }).catch(() => {});
    ok(/Now\s*\+1\.00R/.test((await pg.textContent('#stOpen')).replace(/\s+/g, ' ')), W + ': open-trade card R comes from the live bid (+1.00R at bid 1.09910), not the last closed 5-minute bar');
    const sell = await pg.evaluate(() => { const b = [{ t: 1.79e9, o: 2005, h: 2006, l: 2004, c: 2005 }]; const o = TT.st.openOne({ id: '8', mk: 'XAUUSD', d: -1, e: 2000, sl: 2030, slNow: 2030, tp: null, t0: 1.79e9, cost: 0 }, b, { bid: 1990, ask: 1991, at: Date.now() }); return [o.px, +o.r.toFixed(2)]; });
    ok(sell[0] === 1991 && sell[1] === 0.3, W + ': a sell is valued at the ask, like cTrader ' + JSON.stringify(sell));
    await pg.click('#stOpen .stobig'); await pg.click('#bigCh [data-tf="60"]').catch(() => {});
    await pg.waitForFunction(() => { const B = TT.big.S(); return B.tf === '60' && B.q && /1\.09910 bid/.test(document.getElementById('bigNow').textContent); }, null, { timeout: 30000 }).catch(() => {});
    const lv = await pg.evaluate(() => { const B = TT.big.S(), k = Math.max(...Object.keys(B.bars).map(Number)), b = B.bars[k]; return [document.getElementById('bigNow').textContent, document.getElementById('bigUp').textContent, b.close, (B.bars[Math.floor(Date.now() / 3600000) * 3600] || {}).high, true]; });
    ok(/1\.09910 bid/.test(lv[0]) && /\+1\.00R/.test(lv[0]) && /Live price \d\d:\d\d:\d\d/.test(lv[1]) && /bid 1\.09910 \/ ask 1\.09920/.test(lv[1]) && lv[2] === 1.0991 && lv[3] === 1.0995 && lv[4], W + ': big chart: live bid/ask in the header, R from the bid, the forming bar from the live bar ' + JSON.stringify(lv));
    await pg.keyboard.press('Escape'); await pg.evaluate(() => { window.__spot = null; window.__lbar = null; });
    for (const sel of ['#stOpen .stoch svg', '#stOpen .stobig2']) { await pg.click(sel, { position: sel.endsWith('svg') ? { x: 120, y: 60 } : undefined });
      await pg.waitForSelector('#bigCh', { timeout: 10000 }).catch(() => {}); ok(await pg.$('#bigCh') !== null, W + ': tapping ' + (sel.endsWith('svg') ? 'anywhere on the small chart' : 'the big full-width button') + ' opens the big chart');
      await pg.keyboard.press('Escape'); await pg.waitForFunction(() => !document.getElementById('bigCh') && !TT.big.S().api, null, { timeout: 10000 }); }
    ok(/Stop and target moves/.test(op) && /before: stop −1\.0R → \+0\.0R/.test(op) && /stop to entry\+/.test(op), W + ': the stop already moved before the app saw it is logged against the first stop');
    await pg.evaluate(() => { window.__sl = 1.0981; }); await pg.click('#stORef');
    await pg.waitForFunction(() => /stop \+0\.0R → \+0\.5R/.test(document.getElementById('stOpen').textContent), null, { timeout: 30000 });
    const lg = await pg.evaluate(() => JSON.parse(localStorage.tt_slog)['300']);
    ok(lg && lg.mv.length === 2 && lg.mv[1].t > 0 && lg.mv[1].to === 1.0981 && lg.mv[1].r != null && lg.sl0 === 1.0951, W + ': a new stop move is logged with its time, the new level and price in R then (' + JSON.stringify(lg && lg.mv[1]) + ')');
    { await pg.click('#stOpen [data-ttf$=":15"]'); const tf = await pg.evaluate(() => ({ m: JSON.parse(localStorage.tt_ttf || '{}'), on: [...document.querySelectorAll('#stOpen .stttf button.on')].map(b => b.textContent) }));
      ok(Object.values(tf.m).includes('15') && tf.on.length === 1 && tf.on[0] === '15m', W + ': tapping "15m" on an open trade saves its entry chart and shows it chosen (' + JSON.stringify(tf) + ')');
      if (W === 390) { const c = await pg.$('#stOpen .stoc'); if (c) await c.screenshot({ path: '/tmp/open-ttf-390.png' }); }
      await pg.click('#stOpen [data-ttf$=":15"]'); ok(await pg.evaluate(() => !Object.keys(JSON.parse(localStorage.tt_ttf || '{}')).length), W + ': tapping it again clears it'); }
    /* the small chart follows the chart you entered on, with an EMA 20 line you can switch off; the big chart opens on it too */
    { const info = () => pg.evaluate(() => { const g = document.querySelector('#stOpen .stoch svg'); if (!g) return null; const t = [...g.querySelectorAll('rect')], x = t.map(r => +r.getAttribute('x'));
        return { lab: g.getAttribute('aria-label'), n: t.length, gap: x.length > 1 ? x[1] - x[0] : 0, ema: !!g.querySelector('polyline'), bar: (document.querySelector('#stOpen .stchtf') || {}).textContent || '' }; });
      const c15 = await info();
      ok(c15 && /^15-minute/.test(c15.lab) && c15.ema && /15-minute chart \(tap/.test(c15.bar), W + ': without a tap the small chart is 15-minute with the EMA 20 ' + JSON.stringify(c15));
      await pg.click('#stOpen [data-ttf$=":60"]'); await pg.waitForFunction(() => /^1-hour/.test((document.querySelector('#stOpen .stoch svg') || { getAttribute: () => '' }).getAttribute('aria-label')), null, { timeout: 30000 }).catch(() => {});
      const c60 = await info();
      ok(c60 && /^1-hour/.test(c60.lab) && c60.n >= 3 && c60.gap > c15.gap && /^1-hour chart\s*EMA 20$/.test(c60.bar.trim()), W + ': tapping 1h turns the small chart into 1-hour candles ' + JSON.stringify(c60));
      if (W === 390) { const c = await pg.$('#stOpen .stoc'); if (c) await c.screenshot({ path: '/tmp/open-1h-390.png' }); }
      await pg.click('#stOpen [data-ema]'); const off = await info();
      ok(off && !off.ema && (await pg.evaluate(() => localStorage.tt_ema)) === '0', W + ': the EMA 20 button hides the line and remembers it ' + JSON.stringify(off));
      await pg.click('#stOpen [data-ema]'); ok((await info()).ema, W + ': and shows it again');
      await pg.click('#stOpen .stobig'); await pg.waitForFunction(() => { const B = TT.big.S(); return B.tf === '60' && Object.keys(B.bars).length > 25; }, null, { timeout: 30000 }).catch(() => {});
      const bt = await pg.evaluate(() => { const B = TT.big.S(); return [B.tf, document.querySelector('#bigCh [data-tf].on').textContent, B.ema ? B.ema.data().length : 0, B.ema ? B.ema.options().visible : null]; });
      ok(bt[0] === '60' && bt[1] === '1h' && bt[2] > 0 && bt[3] === true, W + ': the big chart opens on 1h too, with the EMA 20 line ' + JSON.stringify(bt));
      await pg.keyboard.press('Escape'); await pg.waitForFunction(() => !document.getElementById('bigCh'), null, { timeout: 10000 }).catch(() => {});
      await pg.click('#stOpen [data-ttf$=":60"]'); }
    ok(/No active rules yet/.test(op) && !/Lock \+1R now/.test(op) && !/No target plan has proven itself/.test(op) && !/Week.s focus:/.test(op) && !/(Red|Green) cell/.test(op) && /rules kept/.test(op), W + ': open trade: with two trades no rule is proven yet, so none is checked (no lock, no fixed target, no unproven extras)');
    ok(await pg.evaluate(() => { const x = JSON.parse(localStorage.tt_tr).last.T.find(x => x.id === '100'); return x && x.mv && x.mv[0].kind === 'stop to entry+ before +1R' && x.mv[0].toR === 0; }), W + ': the review joins the logged moves to the closed trade');
    await pg.click('nav [data-view="mystats"]');
    ok(/stop to entry\+ before \+1R/.test(await pg.textContent('#stOut')), W + ': Stats shows how the moves worked out');
    { const x0 = await pg.evaluate(() => JSON.parse(localStorage.tt_tr).last.T.find(x => x.id === '100').mv[0].alt);
      ok(x0 && x0.hit === null && x0.by === 'you' && x0.eur === 0, W + ': trade 1: the old stop 1.0980 was never hit and you closed yourself, so the stop move made no difference ' + JSON.stringify(x0));
      const so = (await pg.textContent('#stOut')).replace(/\s+/g, ' ');
      ok(/Old level hit/.test(so) && /old stop hit\? No/.test(so) && /The move made you/.test(so), W + ': Stats shows per move whether the old level was hit and what the move made you');
      /* made-up buy: entry 100, first stop 99, target 103. 5m bars from t=1000: up to 101.5, back to 99.6, up to 103.2 */
      const r = await pg.evaluate(() => { const b = [], P = [100, 100.5, 101, 101.5, 101, 100.4, 99.6, 100.5, 101.5, 102.5, 103.2, 103.2]; P.forEach((c, i) => { const o = i ? P[i - 1] : 100; b.push({ t: 1000 + i * 300, o, h: Math.max(o, c), l: Math.min(o, c), c }); });
        const base = { d: 1, e: 100, sl: 99, tp: 103, t0: 1000, x: 100.5, gross: 5, vol: 1 };
        /* stop to entry at bar 3, stopped there at bar 5 (exit 100.5? no: exit at 100.0) */
        const A = Object.assign({}, base, { x: 100, t1: 1000 + 5 * 300, mv: [{ t: 1000 + 3 * 300, k: 'sl', from: 99, to: 100 }] });
        const a = TT.tr.moveAlt(A, b, A.mv[0], 10);
        /* stop tighter to 99.8 at bar 3: stopped at 99.8 on bar 6; the old stop 99 never hit, target 103 hit on bar 10 */
        const B = Object.assign({}, base, { x: 99.8, t1: 1000 + 6 * 300, mv: [{ t: 1000 + 3 * 300, k: 'sl', from: 99, to: 99.8 }] });
        const c = TT.tr.moveAlt(B, b, B.mv[0], 10);
        /* target closer to 101.5 at bar 1: taken on bar 3; left at 103 it was hit on bar 10 */
        const C = Object.assign({}, base, { x: 101.5, t1: 1000 + 3 * 300, mv: [{ t: 1000 + 300, k: 'tp', from: 103, to: 101.5 }] });
        const e = TT.tr.moveAlt(C, b, C.mv[0], 10);
        /* stop wider to 99.5 at bar 1, closed by you at 101.5 on bar 8: the old stop 99 not hit -> no difference */
        const D = Object.assign({}, base, { x: 101.5, t1: 1000 + 8 * 300, mv: [{ t: 1000 + 300, k: 'sl', from: 99, to: 99.5 }] });
        const f = TT.tr.moveAlt(D, b, D.mv[0], 10);
        return [a, c, e, f]; });
      ok(r[0] && r[0].by === 'sl' && r[0].hit === 'tp' && r[0].r === 3 && r[0].eur === -30, W + ': stop to entry, stopped at entry: left at the first stop the trade reached its 3R target, the move cost €30 ' + JSON.stringify(r[0]));
      ok(r[1] && r[1].hit === 'tp' && r[1].eur === -32, W + ': tighter stop hit, old stop never hit: the move cost €32 ' + JSON.stringify(r[1]));
      ok(r[2] && r[2].by === 'tp' && r[2].hit === 'tp' && r[2].r === 3 && r[2].eur === -15, W + ': target closer: left at 103 it was hit too, the move cost €15 ' + JSON.stringify(r[2]));
      ok(r[3] && r[3].hit === null && r[3].eur === 0, W + ': wider stop, old stop never hit, you closed yourself: no difference ' + JSON.stringify(r[3])); }
    { const so = (await pg.textContent('#stOut')).replace(/\s+/g, ' '); ok(/Best plan/i.test(so) && /What price did/i.test(so) && /(Reached|never got past) [+−]\d/.test(so) && /(Your exit|Just hold|Target \+|Swing target)/.test(so), W + ': What the chart offered names the best plan per trade and what price did'); }
    ok(/TRADES\s*2/i.test(await pg.textContent('#stOut')) && /last 30 days/.test(await pg.textContent('#myStatsBody')), W + ': Stats tab: numbers repainted from the new review');
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
