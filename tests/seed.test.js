/* The history that ships with the app: run with  node tests/seed.test.js  (needs Playwright). No cTrader at all. */
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
const REPO = path.resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const br = await chromium.launch(); const pg = await br.newPage({ viewport: { width: 390, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.addInitScript(() => { window.TT_SEED_URL = 'https://seed.test/'; });
  await pg.route('https://seed.test/**', r => { const f = path.join(REPO, 'data/history', path.basename(new URL(r.request().url()).pathname)); r.fulfill(fs.existsSync(f) ? { status: 200, body: fs.readFileSync(f), headers: { 'access-control-allow-origin': '*' } } : { status: 404, body: '' }); });
  await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
  await pg.goto('file://' + REPO + '/index.html');
  /* decoding gives back the exact bars */
  const idx = JSON.parse(fs.readFileSync(path.join(REPO, 'data/history/index.json')));
  ok(Object.keys(idx.files).length === 40, '40 charts shipped');
  const got = await pg.evaluate(() => new Promise(r => TT.bx.seed('EURUSD:60', b => r(b && [b.length, b[0], b[5000], b[b.length - 1]]))));
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(REPO, 'data/history/EURUSD_60.json.gz'))));
  ok(got && got[0] === idx.files['EURUSD:60'][1] && got[1].t === idx.files['EURUSD:60'][2] && got[3].t === idx.files['EURUSD:60'][3], 'EURUSD 1h decoded: ' + (got && got[0]) + ' bars, first and last time match');
  ok(got && Math.abs(got[2].c - 1) < 0.5 && got[2].h >= got[2].l && got[2].h >= got[2].c && got[2].l <= got[2].o, 'bar 5000 is a sane EURUSD bar: ' + JSON.stringify(got && got[2]));
  /* a backtest on a fresh phone with no cTrader */
  const bal = await pg.$('[data-acc="bal"]'); if (bal) { await bal.fill('485'); await pg.fill('[data-acc="risk"]', '2'); }
  await pg.click('[data-a="bx"]');
  for (const m of ['XAUUSD', 'NQ', 'ES', 'USDJPY', 'CL', 'BTCUSD']) await pg.click('[data-bm="' + m + '"]');
  for (const t of ['5', '15', '1440']) await pg.click('[data-bt="' + t + '"]');
  ok(/come with the app/.test(await pg.textContent('#sheet')), 'screen says the history comes with the app');
  await pg.click('#bxGo'); await pg.waitForSelector('#bxOut .ltable', { timeout: 120000 });
  const txt = await pg.textContent('#bxOut'); const n = txt.match(/(\d+) trades/);
  ok(n && +n[1] > 50, 'backtest ran on the shipped history without cTrader: ' + (n && n[1]) + ' trades');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await br.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
