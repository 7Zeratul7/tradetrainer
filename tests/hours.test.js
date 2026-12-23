/* Market hours and holiday closes: run with  node tests/hours.test.js  (needs Playwright). Times are fixed moments around Christmas 2026. */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const br = await chromium.launch();
  const open = async (W, iso) => {
    const pg = await br.newPage({ viewport: { width: W, height: 1000 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.route('**/nfs.faireconomy.media/**', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    pg.errs = errs; return pg;
  };
  /* the pure state, at fixed moments */
  const pg = await open(1440, '2026-12-23T21:00:00Z');
  ok(await pg.textContent('#verTag') === 'v4.12.0', 'version 4.12.0');
  const L = await pg.evaluate(() => { const at = s => Date.parse(s), f = (m, t) => TT.hours.line(m, at(t)); return {
    gerWed: f('GER40', '2026-12-23T21:00:00Z'), goldThu: f('XAUUSD', '2026-12-24T10:00:00Z'), gerThu: f('GER40', '2026-12-24T10:00:00Z'), nqThu: f('NQ', '2026-12-24T10:00:00Z'),
    fxXmas: f('EURUSD', '2026-12-25T12:00:00Z'), btcXmas: f('BTCUSD', '2026-12-25T12:00:00Z'), goldNye: f('XAUUSD', '2026-12-31T12:00:00Z'), nqJan1: f('NQ', '2027-01-01T12:00:00Z'),
    night: f('ES', '2027-01-12T22:30:00Z'), fri: f('EURUSD', '2027-01-15T20:00:00Z'), normal: f('USDJPY', '2027-01-12T09:00:00Z'), summer: TT.hours.state('XAUUSD', at('2027-07-09T15:00:00Z')) }; });
  ok(L.gerWed[0] === 'dn' && /closes 23:00 until Mon 28 Dec 00:00/.test(L.gerWed[2]), 'GER40 on Wed evening: red, last close before Christmas: ' + L.gerWed[2]);
  ok(L.goldThu[0] === 'am' && /closes 19:45 until Mon 28 Dec 00:00/.test(L.goldThu[2]), 'gold on Christmas Eve closes 19:45 Amsterdam (20:45 server): ' + L.goldThu[2]);
  ok(L.gerThu[1] === 'Closed' && /Opens Mon 28 Dec 00:00/.test(L.gerThu[2]), 'GER40 closed on Christmas Eve');
  ok(/19:15/.test(L.nqThu[2]), 'US100 closes 19:15 on Christmas Eve');
  ok(L.fxXmas[1] === 'Closed' && /Sun 27 Dec 23:00/.test(L.fxXmas[2]), 'EURUSD closed on Christmas, opens Sunday 23:00: ' + L.fxXmas[2]);
  ok(L.btcXmas[1] === 'Open', 'bitcoin open on Christmas');
  ok(/20:55 until Mon 4 Jan 00:00/.test(L.goldNye[2]), 'gold on New Year\'s Eve closes 20:55 until Monday: ' + L.goldNye[2]);
  ok(L.nqJan1[1] === 'Closed', 'US100 closed on New Year\'s Day');
  ok(L.night[1] === 'Closed' && /night break/.test(L.night[2]), 'night break 23:00-00:00 on indices');
  ok(L.fri[0] === 'dn' && /22:55/.test(L.fri[2]), 'Friday evening: red, weekend close 22:55');
  ok(L.normal[0] === 'up', 'a normal Tuesday morning is green');
  ok(L.summer.open && Math.round((L.summer.longAt - Date.parse('2027-07-09T15:00:00Z')) / 6e4) === 355, 'summer time: Friday close still 22:55 Amsterdam');
  /* the order card check */
  const C = await pg.evaluate(() => { const o = []; TT.hours.check('GER40', (c, t) => o.push([c, t])); TT.hours.check('BTCUSD', (c, t) => o.push([c, t])); return o; });
  ok(C[0][0] === 'dn' && /closes in 1 h/.test(C[0][1]) && /stop cannot fill/.test(C[0][1]), 'card check on GER40 Wed 22:00 Amsterdam is red: ' + C[0][1]);
  ok(C[1][0] === 'up', 'card check on bitcoin is green');
  await pg.close();
  /* the box on the Trade screen, phone and desktop, on Christmas Eve */
  for (const W of [390, 1440]) {
    const p = await open(W, '2026-12-24T10:00:00Z');
    await p.waitForSelector('#hmHours');
    const t = await p.textContent('#hmHours');
    ok(/Holiday hours\./.test(t) && /Gold/.test(t) && /Closes 19:45/.test(t) && /shut until Mon 28 Dec 00:00/.test(t), W + ': holiday banner on Christmas Eve');
    const v = await p.evaluate(() => ({ rows: document.querySelectorAll('#hmHours .hri').length, open: document.querySelector('#hmHours details').open, shut: document.querySelectorAll('#hmHours td.x').length, early: document.querySelectorAll('#hmHours td.e').length,
      wide: document.querySelector('#hmHours').scrollWidth <= document.querySelector('#hmHours').clientWidth + 1 }));
    ok(v.rows === 8, W + ': one line per market');
    ok(v.open && v.shut >= 7 && v.early >= 4, W + ': 10-day grid open with shut and early-close cells: ' + v.shut + '/' + v.early);
    ok(v.wide, W + ': box fits the screen');
    if (process.env.SHOT) await p.locator('#hmHours').screenshot({ path: process.env.SHOT + '-' + W + '.png' });
    ok(!p.errs.length, W + ': no page errors ' + p.errs.join('; '));
    await p.close();
  }
  await br.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
