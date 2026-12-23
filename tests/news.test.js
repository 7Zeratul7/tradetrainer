/* News on the Trade screen: run with  node tests/news.test.js  (needs Playwright). news.json is a made-up calendar around "now". */
const { chromium } = require('playwright');
const REPO = require('path').resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const iso = min => new Date(Date.now() + min * 6e4).toISOString();
const cal = (rows) => JSON.stringify(rows.map(r => ({ title: r[1], country: r[2], date: iso(r[0]), impact: r[3] })));
const week = [[-3000, 'Old thing', 'USD', 'High']];
(async () => {
  const br = await chromium.launch();
  const run = async (W, rows, fn) => {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 200, contentType: 'application/json', body: cal(week.concat(rows)) }));
    await pg.route('**/nfs.faireconomy.media/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: cal(week.concat(rows)) }));
    await pg.goto('file://' + REPO + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.11.1', W + ': version 4.11.1');
    await pg.waitForFunction(() => document.querySelector('#hmNews .hmnv'), null, { timeout: 10000 });
    await fn(pg);
    ok(!errs.length, W + ': no page errors ' + errs.join('; '));
    await pg.close();
  };
  for (const W of [390, 1440]) {
    /* a big USD release in 20 minutes, a EUR one in 5 hours, a medium one, and a GBP one that does not count */
    await run(W, [[20, 'CPI m/m', 'USD', 'High'], [300, 'German ZEW Economic Sentiment', 'EUR', 'High'], [90, 'Pending Home Sales m/m', 'USD', 'Medium'], [40, 'GBP CPI y/y', 'GBP', 'High']], async pg => {
      const t = await pg.textContent('#hmNews');
      ok(/Wait\./.test(t) && /CPI m\/m/.test(t) && /In 20 min|in 20 min|in 19 min/i.test(t), W + ': red "Wait" for CPI in 20 min');
      ok(/German ZEW/.test(t) && /GER40, EURUSD/.test(t), W + ': EUR release lists GER40 and EURUSD');
      ok(!/GBP CPI/.test(t), W + ': GBP release is left out');
      ok(/1 smaller release/.test(t), W + ': medium release behind a fold');
      const v = await pg.evaluate(() => ({ red: document.querySelectorAll('#hmNews .hmbt .hmbs.dn').length, amb: document.querySelectorAll('#hmNews .hmbt .hmbs.am').length, rows: [...document.querySelectorAll('#hmNews .hmni')].map(r => r.className + '|' + r.textContent) }));
      ok(v.red === 2 && v.amb >= 1, W + ': colour bar has 2 red windows and an amber one: ' + v.red + '/' + v.amb);
      ok(/ndn/.test(v.rows[0]) && /Now: no new trades/.test(v.rows[0]) && /Trade again from/.test(v.rows[0]), W + ': row in its window is red with "Trade again from"');
      ok(/nup/.test(v.rows[1]) && /Later/.test(v.rows[1]) && /Trade until/.test(v.rows[1]) && /No entries/.test(v.rows[1]), W + ': later row shows green "Trade until" and red "No entries"');
      /* the card check: on USDJPY the CPI in 20 min is red */
      const chk = await pg.evaluate(() => { const o = []; TT.news.check('USDJPY', (c, t) => o.push([c, t])); TT.news.check('GER40', (c, t) => o.push([c, t])); return o; }).catch(e => 'ERR ' + e.message);
      ok(Array.isArray(chk) && chk[0][0] === 'dn' && /CPI/.test(chk[0][1]), W + ': card news check red on USDJPY: ' + JSON.stringify(chk && chk[0]));
    });
    /* only a EUR release in 90 minutes: careful on EURUSD, green on USDJPY; nothing for the next week when the feed has no future */
    await run(W, [[90, 'ECB President Lagarde Speaks', 'EUR', 'High']], async pg => {
      const t = await pg.textContent('#hmNews');
      ok(/Careful\./.test(t), W + ': amber "Careful" for a release in 90 min');
      ok(await pg.$eval('#hmNews .hmni', e => e.classList.contains('nam') && /Soon: careful/.test(e.textContent)), W + ': row 90 min ahead is amber "Soon: careful"');
      const chk = await pg.evaluate(() => { const o = []; TT.news.check('EURUSD', (c, t) => o.push(c)); TT.news.check('USDJPY', (c, t) => o.push(c)); return o; }).catch(e => 'ERR ' + e.message);
      ok(JSON.stringify(chk) === '["am","up"]', W + ': EURUSD amber, USDJPY green: ' + JSON.stringify(chk));
    });
    await run(W, [[600, 'Core PCE Price Index m/m', 'USD', 'High'], [600, 'Final GDP q/q', 'USD', 'High']], async pg => {
      const r = await pg.$$eval('#hmNews .hmni', e => e.map(x => x.textContent));
      ok(r.length === 1 && /Core PCE.*\+ Final GDP/.test(r[0]), W + ': two releases at the same minute share one row: ' + r.length);
    });
    await run(W, [[-600, 'Retail Sales m/m', 'USD', 'High']], async pg => {
      const t = await pg.textContent('#hmNews');
      ok(/calendar is not out yet/.test(t), W + ': no future releases -> "not out yet" warning');
    });
  }
  await br.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
