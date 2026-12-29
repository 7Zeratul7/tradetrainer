/* "I enter on" picker on the board, its order-card check, the board at entry in each review, and its rules in the lab.
   Run with  node tests/entrychart.test.js  (needs Playwright). The board is a made-up board.json. */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const now = Math.floor(Date.now() / 1000);
function cell(px, sec, step, atr, s, nw) {
  const b = []; for (let i = 0; i < 60; i++) { const p = px - (59 - i) * step; b.push([p - step / 2, p + atr * 0.3, p - atr * 0.3, p]); }
  return { s, now: nw || '', px, t: Math.floor(now / sec) * sec - sec, atr, b, e: b.map(x => x[3] - step * 2), sd: atr };
}
/* gold: 1h trend up; 15m trend down with a pullback (a sell signal against the 1h box) */
const board = { at: now, src: 'test', m: {
  XAUUSD: { '15': cell(3600, 900, -0.2, 2, 'td', 'pb'), '60': cell(3600, 3600, 1, 6, 'tu', 'pb'), '240': cell(3600, 14400, 2, 15, 'tu'), '1440': cell(3600, 86400, 5, 40, 'x') },
  EURUSD: { '15': cell(1.165, 900, 0.0001, 0.0008, 'tu', 'pb'), '60': cell(1.165, 3600, 0, 0.002, 'x'), '240': cell(1.165, 14400, 0, 0.004, 'x'), '1440': cell(1.165, 86400, 0, 0.008, 'x') } } };
(async () => {
  const br = await chromium.launch();
  for (const W of [390, 1440]) {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(() => { window.TT_BOARD_CT = false; });
    await pg.route('**/board.json*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(board) }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.31.0', W + ': version 4.31.0');
    await pg.waitForSelector('[data-bc="XAUUSD:60"]', { timeout: 15000 });
    ok(!(await pg.$('#hmBoard .hbgrid.side')) && /Pick the chart you enter on/.test(await pg.textContent('#hmBoard')), W + ': no entry chart picked: the plain board with a hint');
    ok((await pg.$$('#hmBoard [data-etf]')).length === 4, W + ': four entry charts to pick (5m, 15m, 1h, 4h)');
    /* 15m */
    await pg.click('#hmBoard [data-etf="15"]');
    ok(await pg.evaluate(() => localStorage.getItem('tt_etf')) === '15', W + ': the choice is saved (tt_, so it syncs)');
    ok(!!(await pg.$('#hmBoard .hbgrid.side')), W + ': 15m: a "Your side" column');
    const sides = await pg.$$eval('#hmBoard .hbsd', e => e.map(x => x.textContent));
    ok(sides[0] === '\u25B2 buys only' && sides.includes('both ways'), W + ': gold 1h up -> buys only; EURUSD 1h unclear -> both ways: ' + sides);
    ok(/dim/.test(await pg.$eval('[data-bc="XAUUSD:240"]', e => e.className)) && !/dim/.test(await pg.$eval('[data-bc="XAUUSD:15"]', e => e.className)) && !/dim/.test(await pg.$eval('[data-bc="XAUUSD:60"]', e => e.className)), W + ': 15m: 4h and daily faded, 15m and 1h not');
    const chips = await pg.$$eval('#hmBoard .hmchip[data-bc]', e => e.map(x => x.textContent));
    ok(!chips.some(t => /Gold|XAUUSD/i.test(t) && /sell/.test(t)) && chips.some(t => /15m/.test(t)) && !chips.some(t => / 1h:/.test(t)), W + ': Now list: only 15m, no gold sell against the 1h box: ' + chips);
    const ck = await pg.evaluate(() => { const o = []; TT.hb.etfCheck('XAUUSD', -1, (c, t) => o.push(c + ': ' + t)); TT.hb.etfCheck('XAUUSD', 1, (c, t) => o.push(c + ': ' + t)); return o; });
    ok(/^(am|dn): Against the 1-hour board \(trend up\)/.test(ck[0]) && /^up: With the 1-hour board/.test(ck[1]), W + ': order card: a sell on gold is flagged against the 1h board, a buy is fine: ' + ck.join(' | '));
    /* 1h */
    await pg.click('#hmBoard [data-etf="60"]');
    ok(!(await pg.$('#hmBoard .hbgrid.side')) && /no box on the board helped them/.test(await pg.textContent('#hmBoard')), W + ': 1h: no side column, says no box helped');
    ok(/dim/.test(await pg.$eval('[data-bc="XAUUSD:240"]', e => e.className)) && !/dim/.test(await pg.$eval('[data-bc="XAUUSD:60"]', e => e.className)), W + ': 1h: the 4h box is faded');
    const ck1 = await pg.evaluate(() => { const o = []; TT.hb.etfCheck('XAUUSD', -1, (c, t) => o.push(t)); return o.length; });
    ok(ck1 === 0, W + ': 1h: no board check on the order card');
    await pg.click('#hmBoard [data-etf="60"]');
    ok(await pg.evaluate(() => localStorage.getItem('tt_etf')) === '' && !(await pg.$('#hmBoard .hbgrid.side')), W + ': tapping the picked chart again clears it');
    if (W === 390) {
      /* the board at entry, from 5m bars: a steady climb is a 1h trend up -> 1 for a buy, -1 for a sell */
      const r = await pg.evaluate(() => { const b = []; let p = 100; const t0 = 1796000000 - 1796000000 % 3600 - 12 * 86400;
        for (let i = 0; i < 12 * 288; i++) { const o = p; p += 0.01 + 0.03 * Math.sin(i / 5); b.push({ t: t0 + i * 300, o, h: Math.max(o, p) + 0.02, l: Math.min(o, p) - 0.02, c: p }); }
        const i = b.length - 10, T = b[i].t + 60; return [TT.hb.boardAt(b, i, T, 3600, 0, 1), TT.hb.boardAt(b, i, T, 3600, 0, -1), TT.hb.boardAt(b.slice(-100), 90, T, 3600, 0, 1)]; });
      ok(r[0] === 1 && r[1] === -1 && r[2] === null, W + ': board at entry: with = 1, against = -1, too few bars = null: ' + r);
      /* the lab tests the board rules */
      const lab = await pg.evaluate(() => { const T = []; for (let k = 0; k < 40; k++) { const bad = k % 2 === 0, t0 = 1796000000 + k * 7200;
          T.push({ id: 'x' + k, mk: 'XAUUSD', d: 1, t0, t1: t0 + 3600, e: 1, x: 1, net: bad ? -10 : 5, rp: { taken: bad ? -1 : 0.5, mfe: 1, mae: -1, tf: k % 4 < 2 ? '15' : '60', by: 'stop', ex: { b1: bad ? -1 : 1, b4: bad ? 1 : -1 } } }); }
        return TT.st.lab(T).filter(r => /^b[dw]/.test(r.id)).map(r => [r.id, r.n, +r.dR.toFixed(1)]); });
      const g = id => lab.find(x => x[0] === id);
      ok(g('bd1:lo') && g('bd1:lo')[1] === 10 && g('bd1:lo')[2] === 10 && !g('bd1'), W + ': lab "5m/15m not against the 1h board": 10 trades skipped, +10R: ' + JSON.stringify(lab));
      ok(g('bw4:60') && g('bd4:60'), W + ': lab also tests the two 1h-vs-4h rules');
    }
    ok(!errs.length, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
