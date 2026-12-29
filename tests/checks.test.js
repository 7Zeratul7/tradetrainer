/* Live checks on the order card: run with  node tests/checks.test.js  (needs Playwright). The board is a made-up board.json. */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const now = Math.floor(Date.now() / 1000);
function cell(px, sec, step, atr, s) {
  const b = []; for (let i = 0; i < 60; i++) { const p = px - (59 - i) * step; b.push([p - step / 2, p + atr * 0.3, p - atr * 0.3, p]); }
  return { s: s || 'tu', now: 'pb', px, t: Math.floor(now / sec) * sec - sec, atr, b, e: b.map(x => x[3] - step * 2), sd: atr };
}
/* EURUSD: daily range 0.0080, yesterday 1.1600-1.1700; price 1.1650 (middle). A strong day: up 0.012 since the open */
const D = cell(1.1650, 86400, 0.001, 0.008, 'tu'); D.b[59] = [1.162, 1.170, 1.160, 1.165];
const H1 = cell(1.1650, 3600, 0.0005, 0.002, 'tu');
const board = { at: now, src: 'test', m: { EURUSD: { '15': cell(1.1650, 900, 0.0001, 0.0008), '60': H1, '240': cell(1.165, 14400, 0.001, 0.004), '1440': D } } };
(async () => {
  const br = await chromium.launch();
  for (const W of [390, 1440]) {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.route('**/board.json*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(board) }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('file://' + REPO + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.34.1', W + ': version 4.8.0');
    ok(await pg.isVisible('#verTag'), W + ': the version shows in the top bar on every screen size');
    const bal = await pg.$('[data-acc="bal"]'); if (bal) { await bal.fill('485'); await pg.fill('[data-acc="risk"]', '2'); }
    /* hours */
    const hrs = await pg.evaluate(() => [[2026, 11, 16, 9], [2026, 11, 16, 12], [2026, 11, 16, 3], [2026, 11, 19, 10], [2026, 11, 16, 15], [2026, 11, 16, 16]].map(a => TT.ck.hour(new Date(Date.UTC(a[0], a[1], a[2], a[3] - 1)))[0]));
    ok(JSON.stringify(hrs) === JSON.stringify(['up', 'dn', 'dn', 'dn', 'dn', 'up']), W + ': hours 10:00 Wed green, 12:00 red, 04:00 red, Saturday red, 15:00 (US open) red, 16:00 green: ' + hrs);
    await pg.waitForSelector('[data-bc="EURUSD:60"]', { timeout: 15000 });
    ok((await pg.textContent('#hmBoard .hbkey')).includes('Bright border: something to do now') && /White border/.test(await pg.textContent('#hmBoard .hbkey')), W + ': the board explains its borders right under it');
    const X = await pg.evaluate(() => TT.ck.day('EURUSD'));
    ok(X && Math.abs(X.yh - 1.170) < 1e-9 && Math.abs(X.yl - 1.160) < 1e-9 && Math.abs(X.pos - 0.5) < 1e-6, W + ': yesterday high/low and position from the daily cell');
    /* a buy with a 5-pip stop: stop = 6% of the daily range -> red; costs high -> red/amber; middle of the range -> amber */
    await pg.click('[data-sit="tu"]'); await pg.click('[data-ch="count"]');
    await pg.fill('[data-h="entry"]', '1.16500'); await pg.fill('[data-h="stop"]', '1.16450'); await pg.fill('[data-h="rr"]', '1.5');
    const ck = await pg.$$eval('.hmck', e => e.map(x => x.className.replace('hmck ', '') + ': ' + x.textContent.slice(0, 50)));
    console.log('   ' + ck.join('\n   '));
    ok(ck.some(t => /^dn: Stop = 6%/.test(t)), W + ': tiny stop is red');
    ok(ck.some(t => /^(dn|am): Costs = /.test(t)), W + ': costs flagged');
    ok(ck.some(t => /^am: Yesterday: high/.test(t)), W + ': middle of yesterday\'s range is amber');
    ok(ck.some(t => /^am: Target 1.5R/.test(t)), W + ': let winners run hint');
    ok(/15 losses in a row/.test(await pg.textContent('.hmcks')), W + ': losing-streak note');
    const ex = (await pg.textContent('.hmexit')).replace(/\s+/g, ' ');
    ok(/Take profit at 1\.16650 \(3R\)/.test(ex) && /alert at 1\.16550 \(\+1R\)/.test(ex) && /move the stop to 1\.16502/.test(ex) && /22:00/.test(ex) && /first hour/.test(ex) && /the way you read the chart/.test(ex) && /To try later/.test(ex) && /5\.0 pips \(1R\)/.test(ex), W + ': exit plan step 1: 3R take profit, alert at +1R and break-even, out by 22:00; step 2 trail: ' + ex.slice(0, 160));
    await pg.evaluate(() => { TT.live.s = { t: Date.now(), open: [{ mk: 'XAUUSD', d: 1 }], today: 5, lastLoss: Date.now() - 5 * 60000 }; });
    await pg.fill('[data-h="entry"]', '1.16501'); await pg.fill('[data-h="entry"]', '1.16500');
    const lv = (await pg.textContent('.hmcks')).replace(/\s+/g, ' ');
    ok(/already have 1 position open \(Gold buy\)/i.test(lv) && /trade 6 today/.test(lv) && /Wait until/.test(lv), W + ': account checks: position open, trade 6 today, 15 min after a loss');
    await pg.evaluate(() => { TT.live.s = { t: Date.now(), open: [], today: 1, lastLoss: 0 }; });
    await pg.fill('[data-h="entry"]', '1.16501'); await pg.fill('[data-h="entry"]', '1.16500');
    const lv2 = (await pg.textContent('.hmcks')).replace(/\s+/g, ' ');
    ok(/No other position open/.test(lv2) && /trade 2 today/.test(lv2) && !/Wait until/.test(lv2), W + ': account checks green on a quiet day');
    /* wide stop: 30 pips = 37% -> green; costs low -> green */
    await pg.fill('[data-h="stop"]', '1.16200'); await pg.fill('[data-h="rr"]', '3');
    const ck2 = await pg.$$eval('.hmck', e => e.map(x => x.className.replace('hmck ', '') + ': ' + x.textContent.slice(0, 30)));
    ok(ck2.some(t => /^up: Stop = 38%/.test(t)) && ck2.some(t => /^up: Costs = /.test(t)) && !ck2.some(t => /Target/.test(t)), W + ': wide stop and low costs green, no target hint at 3R');
    /* board cell text shows yesterday's high/low */
    await pg.click('[data-bc="EURUSD:60"]');
    ok(/yesterday's high 1\.17000, low 1\.16000/.test(await pg.textContent('.hbwhy')), W + ': board shows yesterday\'s high and low');
    await pg.screenshot({ path: '/tmp/checks-' + W + '.png', fullPage: true });
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
