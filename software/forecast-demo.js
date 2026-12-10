/*
 * <forecast-demo> — Author: Tianshun Wu, DCART 484 Accessible Weather Station
 *
 * Runs the station's AI forecast (version 4) in the browser and compares it
 * with the original formula, the previous version and what actually happened,
 * on real hourly data from Montréal's airport (autumn 2026). Self-contained
 * Web Component: its styles live in a Shadow DOM, so the page's own CSS
 * cannot change it.
 */
import { loadModel, aiForecast, formulaForecast } from './weather-model.js';
import { loadModelV4, forecastV4 } from './weather-model-v4.js';

const BASE = new URL('.', import.meta.url);
const HOUR = 3600000, HOURS = 72, ORIGINS = 152;
const FIRST = Date.UTC(2026, 9, 1);           // first forecast: 1 Oct 2026, 00:00
// Default view: a typical forecast (8 Oct, 00:00), where version 4's 12-hour
// error (1.36 °C) is close to its average over all forecasts (1.35 °C).
const TYPICAL = 28;
const SERIES = [
  { key: 'actual', name: 'What happened', cls: 'actual' },
  { key: 'ai', name: 'AI model', cls: 'ai' },
  { key: 'formula', name: 'Formula', cls: 'formula' },
];
const fmtDate = d => d.toLocaleString('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const mae = (pred, truth, a, b) => mean(truth.slice(a, b).map((t, i) => Math.abs(pred[a + i] - t)));
const pct = p => Math.round(100 * p) + '%';

const CSS = `
:host{display:block;max-width:640px;margin:20px auto 40px;font:inherit;color:#000;text-align:left}
*{box-sizing:border-box}
.panel{border:1px solid #000;padding:18px 18px 14px;background:#fff}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
label{font-weight:600}
.presets{margin-top:8px}.presets button{font-size:14px}
.presets button[aria-pressed="true"]{background:#000;color:#fff}
input[type=range]{flex:1 1 220px;accent-color:#000;min-height:44px}
button{font:inherit;min-width:44px;min-height:44px;border:1px solid #000;background:#fff;cursor:pointer;padding:0 12px}
button:hover{background:#000;color:#fff}
:focus-visible{outline:3px solid #0057b8;outline-offset:2px}
.when{font-size:18px;font-weight:600;margin:6px 0 2px}
.fig{position:relative;height:300px;margin:8px 0}
svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.grid line{stroke:#ddd}.axis text{font-size:12px;fill:#444}
.actual{stroke:#000;stroke-width:2.5;fill:none}
.ai{stroke:#0057b8;stroke-width:2.5;fill:none}
.formula{stroke:#777;stroke-width:2;fill:none;stroke-dasharray:6 4}
.end{font-size:12px;font-weight:600}.end.actual,.end.ai,.end.formula{stroke:none;stroke-dasharray:none}
.end.actual{fill:#000}.end.ai{fill:#0057b8}.end.formula{fill:#555}
.cross{stroke:#000;stroke-width:1;opacity:.35}
.tip{position:absolute;pointer-events:none;background:#fff;border:1px solid #000;padding:6px 8px;font-size:13px;line-height:1.35;white-space:nowrap;display:none}
.legend{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:14px;margin:4px 0}
.legend i{display:inline-block;width:22px;height:0;border-top:3px solid;vertical-align:middle;margin-right:6px}
.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:10px}
.stats div{border-top:2px solid #000;padding-top:6px;font-size:14px}
.stats b{display:block;font-size:24px;line-height:1.2}
.rain{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;align-items:center;margin-top:12px;border-top:2px solid #000;padding-top:8px;font-size:14px}
.rain b{font-size:24px;line-height:1.2}
.meter{grid-column:1/-1;height:10px;border:1px solid #000;background:#fff}
.meter i{display:block;height:100%;background:#0057b8}
.note{font-size:13px;color:#444;margin:10px 0 0}
.wins{font-size:14px;margin:10px 0 0}
.new{font-size:12px;color:#555;margin:6px 0 0}
details{margin-top:10px;font-size:14px}summary{cursor:pointer;min-height:32px}
table{border-collapse:collapse;width:100%;margin-top:6px}th,td{padding:4px 6px;border-bottom:1px solid #ccc;text-align:right}th:first-child,td:first-child{text-align:left}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (max-width:520px){.stats{grid-template-columns:1fr}.fig{height:240px}}
@media (prefers-reduced-motion:no-preference){path{transition:d .35s ease}.meter i{transition:width .35s ease}}
`;

class ForecastDemo extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${CSS}</style>
      <div class="panel" role="group" aria-labelledby="t">
        <div id="t" class="sr">Interactive forecast comparison</div>
        <div class="row">
          <label for="pick">Forecast issued</label>
          <button type="button" id="prev" aria-label="Six hours earlier">−6 h</button>
          <input id="pick" type="range" min="0" max="${ORIGINS - 1}" value="${TYPICAL}" disabled>
          <button type="button" id="next" aria-label="Six hours later">+6 h</button>
        </div>
        <div class="row presets" role="group" aria-label="Jump to an example">
          <button type="button" data-preset="typical" aria-pressed="true">A typical forecast</button>
          <button type="button" data-preset="best" aria-pressed="false">AI’s best</button>
          <button type="button" data-preset="worst" aria-pressed="false">AI’s worst</button>
        </div>
        <p class="when" id="when">Loading the model (about 2 MB)…</p>
        <div class="legend" aria-hidden="true">${SERIES.map(s => `<span><i class="${s.cls}" style="border-color:${s.cls === 'actual' ? '#000' : s.cls === 'ai' ? '#0057b8' : '#777'};${s.cls === 'formula' ? 'border-top-style:dashed' : ''}"></i>${s.name}</span>`).join('')}</div>
        <div class="fig"><svg id="svg" role="img" aria-labelledby="summary"></svg><div class="tip" id="tip"></div></div>
        <p id="summary" aria-live="polite"></p>
        <div class="stats" id="stats"></div>
        <div class="rain" id="rain"></div>
        <p class="wins" id="wins"></p>
        <details><summary>Show this forecast as a table</summary><table id="tbl"></table></details>
        <details><summary>Average over all ${ORIGINS} forecasts (1 Oct – 7 Nov 2026)</summary><table id="avg"></table><p id="rainsum"></p></details>
        <p class="note">Hourly data: Environment and Climate Change Canada, Montréal airport. The AI model is version 4 of the station’s forecast and runs in your browser from the same kind of weights file as the Raspberry Pi. For this page it was retrained only on data before 1 October 2026, so none of these forecasts were seen during training.</p>
        <p class="new">Updated 10 December 2026: version 4 learns from 74 years of hourly Montréal weather (1953–2026) and adds a trained chance of rain or snow.</p>
      </div>`;
    this.$ = id => this.root.getElementById(id);
  }

  async connectedCallback() {
    try {
      const [model, previous, data] = await Promise.all([
        loadModelV4(new URL('model/weights-v4-web.bin.gz', BASE)),
        loadModel(new URL('model/weights.bin.gz', BASE)),
        fetch(new URL('data/montreal-autumn-2026.json', BASE)).then(r => r.json()),
      ]);
      this.model = model; this.previous = previous; this.data = data;
      this.start = Date.parse(data.start + 'Z');
      this.cache = new Map();
      const pick = this.$('pick');
      pick.disabled = false;
      pick.addEventListener('input', () => this.render(+pick.value));
      this.$('prev').onclick = () => { pick.value = Math.max(0, +pick.value - 1); this.render(+pick.value); };
      this.$('next').onclick = () => { pick.value = Math.min(ORIGINS - 1, +pick.value + 1); this.render(+pick.value); };
      this.root.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
        pick.value = this.presets[b.dataset.preset]; this.render(+pick.value);
      });
      new ResizeObserver(() => this.current != null && this.draw()).observe(this.$('svg'));
      this.averages();
      this.render(+pick.value);
    } catch (err) {
      this.$('when').textContent = 'The forecast demo could not load: ' + err.message;
    }
  }

  /** Forecasts for origin n (memoised): what happened, version 4, version 3, formula. */
  run(n) {
    if (this.cache.has(n)) return this.cache.get(n);
    const date = new Date(FIRST + n * 6 * HOUR);
    const index = (date - this.start) / HOUR;
    const actual = this.data.t.slice(index + 1, index + 1 + HOURS);
    const v4 = forecastV4(this.model, this.data, index, date, HOURS);
    const wet = this.data.r.slice(index + 1, index + 13).filter(v => v === 1).length;
    const result = { date, now: this.data.t[index], actual, ai: v4.hourly, rain: v4.rainNext12h, wet,
      v3: aiForecast(this.previous, this.data, index, date, HOURS),
      formula: formulaForecast(this.data, index, date, HOURS) };
    this.cache.set(n, result);
    return result;
  }

  render(n) {
    this.current = n;
    const r = this.run(n);
    this.root.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(this.presets?.[b.dataset.preset] === n)));
    const e = k => ({ h12: mae(r[k], r.actual, 0, 12), h72: mae(r[k], r.actual, 0, HOURS) });
    const ai = e('ai'), fo = e('formula');
    this.$('when').textContent = `${fmtDate(r.date)} · ${r.now.toFixed(1)} °C at issue time`;
    this.$('stats').innerHTML = `
      <div><b>${ai.h12.toFixed(2)} °C</b>AI error, next 12 h</div>
      <div><b>${fo.h12.toFixed(2)} °C</b>Formula error, next 12 h</div>
      <div><b>${ai.h72.toFixed(2)} / ${fo.h72.toFixed(2)}</b>AI / formula error, 72 h</div>`;
    const happened = r.wet ? `rain or snow was reported in ${r.wet} of the next 12 hours` : 'no rain or snow was reported in the next 12 hours';
    this.$('rain').innerHTML = `<b>${pct(r.rain)}</b><span>AI chance of rain or snow in the next 12 hours. At the airport, ${happened}.</span>
      <div class="meter" aria-hidden="true"><i style="width:${(100 * r.rain).toFixed(1)}%"></i></div>`;
    const better = ai.h12 < fo.h12 ? 'the AI model was closer' : 'the formula was closer this time';
    this.$('summary').textContent = `Forecast from ${fmtDate(r.date)}: over the next 12 hours ${better} (average error ${ai.h12.toFixed(1)} °C for AI, ${fo.h12.toFixed(1)} °C for the formula). Chance of rain or snow: ${pct(r.rain)}; ${happened}.`;
    this.$('tbl').innerHTML = `<tr><th scope="col">Hours ahead</th><th scope="col">Happened</th><th scope="col">AI</th><th scope="col">Formula</th></tr>` +
      Array.from({ length: 12 }, (_, i) => (i + 1) * 6).map(h =>
        `<tr><td>${h}</td><td>${r.actual[h - 1].toFixed(1)}</td><td>${r.ai[h - 1].toFixed(1)}</td><td>${r.formula[h - 1].toFixed(1)}</td></tr>`).join('');
    this.draw();
  }

  draw() {
    const svg = this.$('svg'), W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const r = this.run(this.current);
    const all = SERIES.flatMap(s => r[s.key]);
    const lo = Math.floor(Math.min(...all) - 1), hi = Math.ceil(Math.max(...all) + 1);
    const m = { l: 34, r: W < 520 ? 12 : 104, t: 8, b: 24 };
    const x = h => m.l + (h - 1) / (HOURS - 1) * (W - m.l - m.r);
    const y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    const step = hi - lo > 12 ? 4 : 2, ticks = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
    const path = a => 'M' + a.map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('L');
    const ends = SERIES.map(s => ({ ...s, v: r[s.key][HOURS - 1] })).sort((a, b) => b.v - a.v);
    let last = -Infinity;
    ends.forEach(e => { e.y = Math.max(y(e.v), last + 15); last = e.y; });
    svg.innerHTML = `
      <g class="grid">${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
      <g class="axis">${ticks.map(v => `<text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`).join('')}
        ${[1, 24, 48, 72].map(h => `<text x="${x(h)}" y="${H - 6}" text-anchor="middle">${h === 1 ? '+1 h' : '+' + h + ' h'}</text>`).join('')}</g>
      ${SERIES.slice().reverse().map(s => `<path class="${s.cls}" d="${path(r[s.key])}"/>`).join('')}
      ${W >= 520 ? ends.map(e => `<text class="end ${e.cls}" x="${W - m.r + 6}" y="${e.y + 4}">${e.name}</text>`).join('') : ''}
      <line class="cross" id="cross" y1="${m.t}" y2="${H - m.b}" x1="-10" x2="-10"/>
      <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>`;
    const tip = this.$('tip'), cross = svg.querySelector('#cross');
    const move = ev => {
      const box = svg.getBoundingClientRect();
      const h = Math.min(HOURS, Math.max(1, Math.round(1 + (ev.clientX - box.left - m.l) / (W - m.l - m.r) * (HOURS - 1))));
      cross.setAttribute('x1', x(h)); cross.setAttribute('x2', x(h));
      const t = new Date(r.date.getTime() + h * HOUR);
      tip.textContent = '';
      tip.append(`+${h} h · ${fmtDate(t)}`);
      SERIES.forEach(s => { tip.append(document.createElement('br'), `${s.name}: ${r[s.key][h - 1].toFixed(1)} °C`); });
      tip.style.display = 'block';
      tip.style.left = Math.min(x(h) + 12, W - tip.offsetWidth) + 'px';
      tip.style.top = '8px';
    };
    const hit = svg.querySelector('#hit');
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerleave', () => { tip.style.display = 'none'; cross.setAttribute('x1', -10); cross.setAttribute('x2', -10); });
  }

  /** Average error over every forecast in the window, computed live. */
  averages() {
    const ranges = [[0, 12, '1–12 h'], [0, 24, '1–24 h'], [24, 48, '25–48 h'], [48, 72, '49–72 h']];
    const rows = ranges.map(([a, b, label]) => {
      const f = [], v3 = [], ai = [];
      for (let n = 0; n < ORIGINS; n++) {
        const r = this.run(n);
        f.push(mae(r.formula, r.actual, a, b)); v3.push(mae(r.v3, r.actual, a, b)); ai.push(mae(r.ai, r.actual, a, b));
      }
      const mf = mean(f), m3 = mean(v3), ma = mean(ai);
      return `<tr><td>${label}</td><td>${mf.toFixed(2)} °C</td><td>${m3.toFixed(2)} °C</td><td>${ma.toFixed(2)} °C</td><td>${Math.round((1 - ma / mf) * 100)}%</td></tr>`;
    });
    let w12 = 0, w72 = 0, best = 0, worst = 0, hiGain = -Infinity, loGain = Infinity;
    const likely = [0, 0], unlikely = [0, 0];
    for (let n = 0; n < ORIGINS; n++) {
      const r = this.run(n);
      const gain = mae(r.formula, r.actual, 0, 12) - mae(r.ai, r.actual, 0, 12);
      if (gain > 0) w12++;
      if (gain > hiGain) { hiGain = gain; best = n; }
      if (gain < loGain) { loGain = gain; worst = n; }
      if (mae(r.ai, r.actual, 0, HOURS) < mae(r.formula, r.actual, 0, HOURS)) w72++;
      if (r.rain >= 0.5) { likely[0]++; if (r.wet) likely[1]++; }
      if (r.rain < 0.2) { unlikely[0]++; if (r.wet) unlikely[1]++; }
    }
    this.presets = { typical: TYPICAL, best, worst };
    this.$('wins').textContent = `The AI is not right every time. Over all ${ORIGINS} forecasts it was closer than the formula in ${w12} for the next 12 hours, and in ${w72} over the full 72 hours. Two or three days ahead, cold fronts and clear nights are hard to see from three local sensors.`;
    this.$('avg').innerHTML = `<tr><th scope="col">Hours ahead</th><th scope="col">Formula</th><th scope="col">AI v3</th><th scope="col">AI v4</th><th scope="col">v4: less error than formula</th></tr>` + rows.join('');
    this.$('rainsum').textContent = `Rain or snow: when version 4 gave a chance of 50% or more (${likely[0]} forecasts), precipitation followed within 12 hours in ${likely[1]}. When it gave less than 20% (${unlikely[0]} forecasts), it followed in ${unlikely[1]}. The previous versions had no trained rain chance.`;
  }
}

customElements.define('forecast-demo', ForecastDemo);
