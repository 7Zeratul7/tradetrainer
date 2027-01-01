/* My stats: run with  node tests/stats.test.js  (needs Playwright). Made-up trades in the saved review; the page is served over http so coach.json loads. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '..');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
/* 40 trades over 20 days: gold wins at 10:00 NL, BTC loses on Saturdays, EURUSD at 15:00 NL loses, and a flip 5 minutes after each EURUSD loss */
const DAY = 86400, base = Math.floor(Date.UTC(2026, 11, 1, 9, 0) / 1000);   /* 1 Dec 2026 10:00 Dutch time */
const T = []; let id = 1;
const add = (mk, d, t0, hold, net, taken, mfe) => T.push({ id: String(id++), mk, sym: 1, d, t0, t1: t0 + hold, e: 1, x: 1, vol: 1, net, gross: net, cost: 0, sl: 0.9, tp: null, name: mk,
  rp: { taken, mfe, lk: mfe >= 1.5 && taken < 1 ? 1 : taken, lkOn: mfe >= 1.5, be: mfe >= 1 && taken < 0 ? 0 : taken, beOn: mfe >= 1, mae: -1, a4: taken, a24: taken, stopped: taken <= -0.9, later: null, hold: hold / 3600, by: 'stop', tf: '15', covered: true } });
for (let i = 0; i < 20; i++) {
  const t = base + i * DAY;
  add('XAUUSD', 1, t, 2 * 3600, i % 4 === 3 ? -5 : 10, i % 4 === 3 ? -1 : 2, 2.5);
  if (i % 2 === 0) { add('EURUSD', 1, t + 5 * 3600, 1800, -6, -1, 0.2); add('EURUSD', -1, t + 5 * 3600 + 1800 + 300, 1200, -4, -0.7, 0.3); }
}
for (let i = 0; i < 4; i++) add('BTCUSD', 1, base + (4 + i * 7) * DAY + 3600, 600, -8, -1, 0.1);   /* Saturdays 5, 12, 19, 26 Dec */
const now = base + 27 * DAY;
const COACH = { date: '26 Dec 2026', trades: 30, upto: base + 10 * DAY, headline: 'Test headline from Claude.', focus: 'Gold in the morning.', notes: [{ s: 'dn', t: 'Stop: test leak', d: 'detail', go: 'do this' }] };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/coach.json') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(COACH)); }
  const f = path.join(REPO, u === '/' ? 'index.html' : u);
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
(async () => {
  const port = srv.address().port, br = await chromium.launch();
  for (const W of [390, 1280]) {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.route('**/board.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.route('**/news.json*', r => r.fulfill({ status: 404, body: '' }));
    await pg.goto('http://localhost:' + port + '/index.html');
    ok(await pg.textContent('#verTag') === 'v4.41.0', W + ': version 4.14.0');
    ok(/Open the dashboard/.test(await pg.textContent('#hmSt')), W + ': Trade screen offers My stats before any review');
    await pg.evaluate(([T, now]) => localStorage.setItem('tt_tr', JSON.stringify({ days: 30, last: { at: now * 1000, days: 30, T, risk: 2, bal: 500, cur: 'EUR' } })), [T, now]);
    await pg.reload();
    const box = (await pg.textContent('#hmSt')).replace(/\s+/g, ' ');
    ok(/[+−]€\d/.test(box) && /44 trades/.test(box) && /Change one thing/.test(box), W + ': Trade screen box shows result, count and the one thing (' + box.slice(0, 120) + ')');
    const S = await pg.evaluate(([T, now]) => { const s = TT.st.calc(T, 0, now * 1000); return { n: s.A.n, net: s.A.net, mk: s.mk.map(g => [g.k, g.a.n, g.a.net]), hb: s.hb.map(g => [g.k, g.a.n]), rev: s.rev.n, flip: s.flip, wkd: s.wkd.n, fb: s.fb.map(f => f.s + ':' + f.t), q: s.fb.find(f => /Costly time/.test(f.t)) }; }, [T, now]);
    ok(S.n === 44 && Math.abs(S.net - (15 * 10 - 5 * 5 - 10 * 6 - 10 * 4 - 4 * 8)) < 1e-6, W + ': totals add up (' + S.n + ', ' + S.net + ')');
    ok(S.mk[0][0] === 'Gold' && S.mk[S.mk.length - 1][0] === 'EURUSD', W + ': markets sorted best to worst ' + JSON.stringify(S.mk));
    ok(S.hb.some(h => h[0] === '09\u201312' && h[1] === 24) && S.hb.some(h => /15\u201316/.test(h[0]) && h[1] === 20), W + ': hour blocks on Dutch time ' + JSON.stringify(S.hb));
    ok(S.rev === 10 && S.flip === 10, W + ': ten flips straight after a loss found (' + S.rev + ', ' + S.flip + ')');
    ok(S.wkd > 4 && S.fb.some(f => /^am:Weekend /.test(f)) && S.fb.includes('dn:Trade EURUSD like this') && !S.fb.some(f => /Leak|alone|off:/.test(f)) && S.fb.some(f => /^up:Your edge: Gold/.test(f)), W + ': feedback names edge, leak and weekend ' + JSON.stringify(S.fb));
    ok(S.q && /No new trades 15:00\u201316:00/.test(S.q.go), W + ': costly hour says which hours: ' + (S.q && S.q.go));
    ok(!S.fb.some(f => /smaller|lower risk|less risk|reduce/i.test(f + '')), W + ': no advice to lower risk or size');
    const wk = await pg.evaluate(() => ['2026-11-30', '2026-12-28', '2027-01-04', '2026-01-01', '2020-12-31'].map(TT.st.week).join(','));
    ok(wk === '49,53,1,1,53', W + ': ISO week numbers (' + wk + ')');
    const Z = await pg.evaluate(([T]) => TT.st.streaks(T.map(x => ({ ...x }))).map(z => z.R.short + ':' + z.cur + '/' + z.best + '/' + z.ok + '/' + z.last.length), [T]);
    ok(Z.length === 1 && Z.includes('Skip 15–16h:2/3/12/20') && !Z.some(z => /lock|BTC/.test(z)), W + ': streaks only for rules the lab proved (BTC has too few trades; the +1R lock is only a variant of the better 2R target) ' + JSON.stringify(Z));
    const lab = await pg.evaluate(([T]) => TT.st.lab(T.map(x => ({ ...x }))).map(r => r.id + ':' + r.s), [T]);
    ok(!lab.some(l => /BTC/.test(l)) && lab.includes('quick:mu') && lab.includes('hour:15-16:up') && !lab.some(l => /^(mk|wkd)(:|$)/.test(l)) && lab.includes('tp:2:up') && lab.includes('lock:alt') && lab.filter(l => /:up$/.test(l) && /^(tp|lock|be|sw|half|trail|ch|b2|l2|c22|tstop)/.test(l)).length === 1, W + ': rule lab verdicts (one active exit plan, the rest variants) ' + JSON.stringify(lab));
    { const B = await pg.evaluate(([T]) => { const C = T.map(x => ({ ...x })); for (let i = 0; i < 3; i++) { const t = C[C.length - 1].t0 + 7200 * (i + 1); C.push({ ...C[C.length - 1], id: 'b' + i, t0: t, t1: t + 600 }); }
        const L = TT.st.lab(C); return { ids: L.filter(r => /BTCUSD/.test(r.id)).map(r => r.id + ':' + r.s), fb: TT.st.calc(C, 0).fb.map(f => f.t + ' | ' + f.go) }; }, [T]);
      ok(['flip:BTCUSD', 'wait:BTCUSD', 'chase:BTCUSD', 'qhold:BTCUSD', 'wb:BTCUSD:0.25', 'wb:BTCUSD:0.5'].every(k => B.ids.some(i => i.startsWith(k + ':'))) && !B.ids.some(i => /^mk:/.test(i)), W + ': 5+ BTC trades get BTC rules for how to trade it, no "No BTC" rule ' + JSON.stringify(B.ids));
      ok(!B.fb.some(f => /Leave|alone|Weekends off/.test(f)), W + ': no "don\'t trade" feedback ' + JSON.stringify(B.fb)); }
    const Zh = await pg.evaluate(([T]) => TT.st.streaks(T.map(x => ({ ...x, rp: x.rp ? { ...x.rp, lk: x.rp.lkOn ? x.rp.taken - 0.5 : x.rp.taken } : x.rp }))).map(z => z.R.short), [T]);
    ok(Zh.length === 1 && !Zh.includes('+1R lock'), W + ': a lock rule that hurts in the replay is not one of the rules ' + JSON.stringify(Zh));
    const sl = await pg.evaluate(([T]) => { const M = TT.st.slots(T.map(x => ({ ...x }))); return [M.Gold['09\u201312'].n, M.EURUSD['15\u201316 US open'].net]; }, [T]);
    ok(sl[0] === 20 && sl[1] === -100, W + ': best-slot map cells ' + JSON.stringify(sl));
    const fo = await pg.evaluate(([T, now]) => { localStorage.removeItem('tt_st'); const C = T.map(x => ({ ...x })); const G = TT.st.focus(C, now * 1000); const f = G.F[G.wk]; const sc = TT.st.score(C, G.wk, f.spec); return { wk: G.wk, spec: f.spec, n: sc.n, again: JSON.stringify(TT.st.focus(C.slice(0, 5), now * 1000).F[G.wk].spec) === JSON.stringify(f.spec) }; }, [T, now]);
    ok(fo.wk === '2026-12-28' && fo.spec && fo.spec.k && fo.again, W + ': weekly focus picked once for the week and kept (' + JSON.stringify(fo) + ')');
    { const tg = await pg.evaluate((T) => { const M = TT.st.tgt(T.map(x => ({ ...x }))); return Object.keys(M).map(m => [m, M[m].n, M[m].src]); }, T);
      ok(tg.length >= 3 && tg.every(q => ['market', 'own', 'all'].includes(q[2])) && tg.filter(q => q[1] < 15).every(q => q[2] === 'all'), W + ': every market gets one target verdict, under 15 trades it uses the overall plan (' + JSON.stringify(tg) + ')'); }
    { const cr = await pg.evaluate((T) => { const C = T.map(x => ({ ...x })), t0 = T[T.length - 1].t1 + 3600, bars = []; for (let i = 0; i < 400; i++) { const t = t0 - 300 * 300 + i * 300, c = 1 + Math.sin(i / 9) * 0.01; bars.push({ t, o: c, h: c + 0.002, l: c - 0.002, c }); }
        const o = TT.st.openOne({ id: 'z1', mk: 'XAUUSD', sym: 1, d: 1, e: 1, sl: 0.99, slNow: 0.99, tp: null, t0 }, bars); const R = TT.st.openRules(o, C), o2 = TT.st.openOne({ id: 'z2', mk: 'XAUUSD', sym: 1, d: 1, e: 1, sl: 0.99, slNow: 0.99, tp: 1.02, t0 }, bars);
        return { cr: R.map(c => c.s + ':' + c.t + ' / ' + c.d).join(' | '), s: R.map(c => c.s), kept: TT.st.openRules(o2, C).filter(c => c.tg).map(c => c.s + ':' + c.t).join('|'), html: TT.st.openHtml(C) }; }, T);
      ok(/am:Set your TP at 1\.02 \(\+2R\) \/ You have no TP\. Why: /.test(cr.cr) && /Gold trades/.test(cr.cr), W + ': no TP on gold: one action with the exact price first, the evidence after it (' + cr.cr.slice(0, 300) + ')');
      ok(cr.s.every(s => ['up', 'am', 'mu'].includes(s)), W + ': card colours are only kept / do this / nothing to do (' + cr.s.join(',') + ')');
      ok(cr.kept === 'up:Kept: nothing to do', W + ': TP already at +2R says kept, nothing to do (' + cr.kept + ')');
      ok(!/Move your stop|Set a stop/.test(cr.cr) || /Nothing to do yet/.test(cr.cr), W + ': rules not due yet say "Nothing to do yet" first'); }
    { const fl = await pg.evaluate((T) => { const C = T.map(x => ({ ...x })); TT.st.streaks(C); const sc = TT.st.score(C, '2026-11-30', { k: 'flip' }); return { n: sc.n, L: sc.L.length, bad: sc.L.filter(q => !q.v).map(q => q.x._prev && q.x._prev.mk) }; }, T);
      ok(fl.n > 0 && fl.L === fl.n && fl.bad.length > 0 && fl.bad.every(m => m === 'EURUSD'), W + ': focus score lists each trade of the week, broken flips with the losing trade before (' + JSON.stringify(fl) + ')'); }
    await pg.click('nav [data-view="mystats"]');
    ok(await pg.isVisible('#view-mystats') && /Dashboard/.test(await pg.textContent('#myStatsBody')), W + ': Stats tab in the top bar opens the stats page');
    await pg.waitForSelector('#stCoach h4', { timeout: 5000 }).catch(() => {});
    const txt = (await pg.textContent('#myStatsBody')).replace(/\s+/g, ' ');
    ok(await pg.$('#stOut .strules') === null && await pg.$('#stOut .sttotrade [data-totrade="hmRules"]') !== null, W + ': Dashboard links to the rules on the Trade tab instead of copying them');
    await pg.click('nav [data-view="home"]');
    { const rb = (await pg.textContent('#hmRules .strules')).replace(/\s+/g, ' '); const n = await pg.evaluate(([T]) => TT.st.lab(T.map(x => ({ ...x }))).filter(r => r.on && !(r.sp.k === 'tp' || /^sw/.test(r.sp.k))).length, [T]);
      ok(/Rules to follow now/.test(rb) && (await pg.$$eval('#hmRules .strules ol li', e => e.length)) === n && n > 0, W + ': Trade tab: "Rules to follow now" lists exactly the active rules (' + n + '): ' + rb.slice(0, 160)); }
    { const jb = await pg.$$eval('.hmjump button', b => b.map(x => x.textContent.trim())); const vis = await pg.isVisible('.hmjump');
      ok(jb.join(',') === 'Open trades,Board,Order,Rules' && vis === (W < 900), W + ': jump bar (phone/iPad only): ' + jb.join(',')); }
    await pg.click('nav [data-view="mystats"]');
    ok(/Claude's notes/.test(txt) && /Test headline from Claude/.test(txt) && /Focus now: Gold in the morning/.test(txt), W + ': Claude\'s notes loaded from coach.json');
    ok(/trades closed since these notes/.test(txt), W + ': says how many trades are newer than the notes');
    ok(await pg.$$eval('#stOut .sttile', e => e.length) === 6 && await pg.$('#stOut svg.stcurve') && await pg.$$eval('#stOut .stday', e => e.length) > 5 && await pg.$$eval('#stOut .sttri', e => e.length) === 4 && await pg.$$eval('#stOut .stpkr', e => e.length) === 15, W + ': tiles, money line and day bars drawn');
    const cv = await pg.evaluate(() => { const c = document.getElementById('stCurve'); return { y: [...c.querySelectorAll('.stcy:not(.r) span')].map(s => s.textContent), b: c.querySelectorAll('.stcy.r span').length, x: [...c.querySelectorAll('.stcx2 span')].map(s => s.textContent), mk: [...c.querySelectorAll('.stml')].map(s => s.textContent) }; });
    const c2 = { tag: await pg.$$eval('#stCurve .sttag', e => e.map(x => x.textContent)) };
    ok(cv.y.length >= 3 && cv.y.some(t => /^\+€\d/.test(t)) && cv.x.length >= 3 && cv.x.every(t => /^\d+ [A-Z][a-z]{2}$/.test(t)) && cv.mk.some(t => /^Best \+€/.test(t)) && c2.tag.length === 2 && /^[+−]€/.test(c2.tag[0]) && /^€\d/.test(c2.tag[1]), W + ': money line has a € scale, dates, Best, and Now as tags on both axes ' + JSON.stringify([cv, c2]));
    await pg.$eval('#stCurve', e => e.scrollIntoView({ block: 'center' }));
    const bb = await pg.$eval('#stCurve .stcp', e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
    await pg.mouse.move(bb[0] + bb[2] * 0.5, bb[1] + bb[3] / 2);
    const tip = (await pg.textContent('#stCurve .sttip')).replace(/\s+/g, ' ');
    ok(await pg.isVisible('#stCurve .sttip') && /trade \d+ of \d+/.test(tip) && /(Buy|Sell) \S/.test(tip) && /Result so far [+−]€/.test(tip) && /\d+:\d\d/.test(tip), W + ': hovering the line shows that trade: time, market, side, result (' + tip + ')');
    await pg.mouse.move(5, 5); ok(!(await pg.isVisible('#stCurve .sttip')), W + ': the box goes away when the mouse leaves');
    ok(/Per market/.test(txt) && /Time of day/.test(txt) && /Day of the week/.test(txt) && /Holding time/.test(txt) && /Week 49 \u00b7 30 Nov/.test(txt) && /This week's focus/i.test(txt) && /Rule streaks/.test(txt) && /Lock \+1R at \+1\.5R/.test(txt) && /Break-even at \+1R/.test(txt) && /Best-slot map/.test(txt) && /Rule lab/.test(txt) && /Week on week/.test(txt) && /Peak kept, per trade/.test(txt), W + ': one-thing banner and breakdown tables');
    const labF = await pg.evaluate(() => { const d = document.querySelector('details.labrest'); if (!d) return null; const h4 = [...document.querySelectorAll('h4.bxh')].find(h => /Rule lab/.test(h.textContent));
      let top = null; for (let e = h4 && h4.nextElementSibling; e && e !== d; e = e.nextElementSibling) { const t = e.matches('table') ? e : e.querySelector && e.querySelector('table'); if (t) { top = t; break; } }
      const st = t => t ? [...t.querySelectorAll('.labst')].map(x => x.textContent) : [];
      return { open: d.open, sum: d.querySelector('summary').textContent, top: st(top), rest: st(d) }; });
    ok(labF && !labF.open && /^Show the other \d+ rules?/.test(labF.sum) && labF.rest.length > 0 && labF.rest.every(s => !/Active|Variant/.test(s)) && labF.top.every(s => /Active|Variant/.test(s)), W + ': rule lab shows only Active/Variant rules, the rest folded ' + JSON.stringify(labF && { sum: labF.sum, top: labF.top, rest: labF.rest.length }));
    const why = await pg.$$eval('.labwhy', e => e.map(x => x.textContent));
    ok(why.some(t => /^Helped in both halves/.test(t)) && why.some(t => /^Also helped .* You can only use one way to exit/.test(t)) && why.some(t => /^Only \d+ trades? so far, 15 needed/.test(t)) && (!labF.rest.includes('Not steady') || why.some(t => /^Helped overall .*not a rule yet/.test(t))) && why.some(t => /cost you|almost no difference/.test(t)), W + ': each rule says why it has its status ' + JSON.stringify(why.filter(t => /not a rule yet|cost you/.test(t)).slice(0, 2)));
    await pg.click('details.labrest summary'); await pg.waitForTimeout(100);
    ok(await pg.evaluate(() => document.querySelector('details.labrest').open && window.ttLabRest === true), W + ': tapping opens the other rules and remembers it');
    await pg.click('details.labrest summary'); await pg.waitForTimeout(100);
    const sw = await pg.$eval('#myStatsBody', e => e.scrollWidth <= e.clientWidth + 1); ok(sw, W + ': no sideways scroll on the page');
    /* period buttons above the breakdown tables: All by default, Last month, Custom with dates */
    ok(await pg.$eval('#stTabs [data-tp="all"]', b => b.classList.contains('on')) && /All your trades: 44 trades/.test(await pg.textContent('#stTpSum')), W + ': table period starts on All (44 trades)');
    const R = await pg.evaluate(([T, now]) => { const st = TT.st, n = now * 1000; return { d7: st.tpRange('7', n), lm: st.tpRange('lmonth', Date.UTC(2027, 0, 1, 12)), jan: st.tpRange('lmonth', Date.UTC(2027, 1, 3, 12)), c: st.tpFilter(T, 'custom', n, '2026-12-01', '2026-12-05').length, sw: st.tpFilter(T, 'custom', n, '2026-12-05', '2026-12-01').length, all: st.tpFilter(T, 'all', n).length }; }, [T, now]);
    ok(R.d7[0] === '2026-12-22' && R.d7[1] === '2026-12-28' && R.lm[0] === '2026-12-01' && R.lm[1] === '2026-12-31' && R.jan[0] === '2027-01-01' && R.c === 12 && R.sw === 12 && R.all === 44, W + ': period ranges and custom filter (' + JSON.stringify(R) + ')');
    await pg.click('#stTabs [data-tp="custom"]');
    await pg.fill('#stTpFrom', '2026-12-01'); await pg.dispatchEvent('#stTpFrom', 'change');
    await pg.fill('#stTpTo', '2026-12-05'); await pg.dispatchEvent('#stTpTo', 'change');
    const ct = (await pg.textContent('#stTabs')).replace(/\s+/g, ' ');
    ok(/1 Dec 2026 to 5 Dec 2026: 12 trades/.test(ct) && /Per market/.test(ct) && /BTC/.test(ct) && !/Week 50/.test(ct), W + ': custom period redraws only the tables (' + ct.slice(0, 160) + ')');
    await pg.click('#stTabs [data-tp="all"]');
    await pg.click('[data-sd="7"]');
    const t7 = (await pg.textContent('#stOut')).replace(/\s+/g, ' ');
    ok(/No trades closed in this period|TRADES/i.test(t7) && await pg.evaluate(() => JSON.parse(localStorage.tt_st).days === 7), W + ': period chip switches and is saved');
    await pg.click('nav [data-view="home"]'); await pg.click('[data-a="st"]');
    ok(await pg.isVisible('#view-mystats'), W + ': the Trade screen box goes to the Stats tab');
    ok(await pg.$eval('#stRev', b => b.disabled) && await pg.$('#stCt'), W + ': not connected: review button off and a connect link shown');
    ok(errs.length === 0, W + ': no page errors ' + errs.join(' | '));
    await pg.close();
  }
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
