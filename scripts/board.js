#!/usr/bin/env node
/* The market board: for every market and timeframe, is the chart in a trend,
   in a range, or unclear? Run by .github/workflows/board.yml every 15 minutes;
   the app reads the result (board.json on the board-data branch).

   The prices come from Yahoo Finance's public chart feed, not from the broker,
   so they can differ a little from cTrader. The board says where to look; the
   order's prices are always read off the broker's own chart.

   The rules are the same checks the app's guide asks by hand:
     trend  = the 20-bar EMA has moved at least 0.6 of an average bar (ATR) over
              the last 10 bars and at least 16 of the last 20 closes are on its
              side (or a full ATR and 15 closes)
     range  = a flat EMA, and in the last 40 bars both the top and the bottom
              have turned price at least twice
     unclear = neither                                                      */
"use strict";
const MARKETS = [["XAUUSD", "GC=F"], ["NQ", "NQ=F"], ["ES", "ES=F"], ["GER40", "^GDAXI"],
  ["EURUSD", "EURUSD=X"], ["USDJPY", "JPY=X"], ["CL", "BZ=F"], ["BTCUSD", "BTC-USD"]];
const FEEDS = [["15m", "5d", 900], ["60m", "3mo", 3600], ["1d", "2y", 86400]];
const KEEP = 60;

function ema(c, n) { const k = 2 / (n + 1), o = []; let e = c[0]; for (let i = 0; i < c.length; i++) { e = i ? c[i] * k + e * (1 - k) : c[0]; o.push(e); } return o; }
function atr(b, n) {
  let s = 0, m = 0;
  for (let i = Math.max(1, b.length - n); i < b.length; i++) { s += Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)); m++; }
  return m ? s / m : 0;
}
/** swing highs (dir 1) or lows (dir -1): a bar beyond the two bars on each side of it */
function pivots(b, from, dir) {
  const o = [];
  for (let i = Math.max(2, from); i < b.length - 2; i++) {
    const v = dir > 0 ? b[i].h : b[i].l; let ok = true;
    for (let j = i - 2; j <= i + 2 && ok; j++) if (j !== i && (dir > 0 ? b[j].h > v : b[j].l < v)) ok = false;
    if (ok && (!o.length || i - o[o.length - 1].i >= 3)) o.push({ i, v });
  }
  return o;
}
function sig(x) { return +(+x).toPrecision(7); }
/** one chart's verdict. b = closed bars, oldest first, each {t,o,h,l,c} */
function classify(b, e0) {
  const n = b.length; if (n < 45) return null;
  const c = b.map(x => x.c), e = e0 || ema(c, 20), A = atr(b, 14); if (!(A > 0)) return null;
  const slope = (e[n - 1] - e[n - 11]) / A;
  let above = 0; for (let i = n - 20; i < n; i++) if (c[i] > e[i]) above++;
  const last = b[n - 1], w0 = n - 40, W = b.slice(w0);
  const top = Math.max(...W.map(x => x.h)), bot = Math.min(...W.map(x => x.l)), H = top - bot;
  const out = { s: "x", now: "", sl: +slope.toFixed(2), ab: above, px: sig(last.c), t: last.t, atr: sig(A) };
  if ((slope >= 0.6 && above >= 16) || (slope >= 1 && above >= 15)) out.s = "tu";
  else if ((slope <= -0.6 && above <= 4) || (slope <= -1 && above <= 5)) out.s = "td";
  else {
    const th = pivots(b, w0, 1).filter(p => p.v >= top - 0.2 * H).length, tl = pivots(b, w0, -1).filter(p => p.v <= bot + 0.2 * H).length;
    out.th = th; out.tl = tl;
    if (Math.abs(slope) < 0.6 && th >= 2 && tl >= 2 && H >= 3 * A) out.s = "r";
  }
  if (out.s === "tu" || out.s === "td") {
    const d = out.s === "tu" ? 1 : -1, r3 = b.slice(n - 3);
    const touched = d > 0 ? Math.min(...r3.map(x => x.l)) <= e[n - 1] + 0.3 * A : Math.max(...r3.map(x => x.h)) >= e[n - 1] - 0.3 * A;
    const held = d > 0 ? last.c >= e[n - 1] - 0.5 * A : last.c <= e[n - 1] + 0.5 * A;
    if (touched && held) out.now = "pb";
    const r8 = b.slice(n - 8), sw = d > 0 ? Math.min(...r8.map(x => x.l)) : Math.max(...r8.map(x => x.h));
    out.sd = sig(Math.max(Math.abs(last.c - sw) + 0.1 * A, A));
  } else if (out.s === "r") {
    const pos = (last.c - bot) / H; out.top = sig(top); out.bot = sig(bot);
    out.now = pos <= 1 / 3 ? "lo" : pos >= 2 / 3 ? "hi" : "";
    out.sd = sig((pos <= 0.5 ? last.c - bot : top - last.c) + 0.3 * A);
  }
  const k = Math.max(0, n - KEEP);
  out.b = b.slice(k).map(x => [sig(x.o), sig(x.h), sig(x.l), sig(x.c)]); out.e = e.slice(k).map(sig);
  return out;
}
/** 4-hour bars from 1-hour bars, on the 4-hour grid of the clock */
function fourHour(b) {
  const o = []; let cur = null;
  b.forEach(x => { const k = Math.floor(x.t / 14400); if (!cur || cur.k !== k) { cur = { k, t: k * 14400, o: x.o, h: x.h, l: x.l, c: x.c }; o.push(cur); } else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; } });
  return o;
}
async function bars(sym, interval, range, secs, now) {
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + "?interval=" + interval + "&range=" + range + "&includePrePost=false";
  let err;
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (market board)", "Accept": "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json(), R = j.chart && j.chart.result && j.chart.result[0]; if (!R || !R.timestamp) throw new Error("no data");
      const q = R.indicators.quote[0], o = [];
      R.timestamp.forEach((t, i) => { if (q.open[i] != null && q.high[i] != null && q.low[i] != null && q.close[i] != null && t + secs <= now) o.push({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] }); });
      return o;
    } catch (e) { err = e; await new Promise(z => setTimeout(z, 1500 * (a + 1))); }
  }
  throw err;
}
async function main() {
  const now = Math.floor(Date.now() / 1000), out = { at: now, src: "Yahoo Finance", m: {} }; let good = 0, bad = 0;
  for (const [key, sym] of MARKETS) {
    const M = out.m[key] = {};
    for (const [interval, range, secs] of FEEDS) {
      try {
        const b = await bars(sym, interval, range, secs, now);
        if (interval === "15m") M["15"] = classify(b);
        else if (interval === "1d") M["1440"] = classify(b);
        else { M["60"] = classify(b); const h4 = fourHour(b); if (h4.length && h4[h4.length - 1].t + 14400 > now) h4.pop(); M["240"] = classify(h4); }
      } catch (e) { console.error(key + " " + interval + ": " + e.message); bad++; }
      await new Promise(z => setTimeout(z, 250));
    }
    ["15", "60", "240", "1440"].forEach(tf => { if (M[tf]) good++; else M[tf] = null; });
    console.error(key + ": " + ["15", "60", "240", "1440"].map(tf => tf + "=" + (M[tf] ? M[tf].s + (M[tf].now ? "/" + M[tf].now : "") : "none")).join(" "));
  }
  if (good < 16) { console.error("only " + good + " of 32 charts could be read: keeping the old board"); process.exit(1); }
  process.stdout.write(JSON.stringify(out));
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { classify, fourHour, ema, atr, pivots };
