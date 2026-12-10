/*
 * weather-model.js
 * Author: Tianshun Wu — DCART 484 Accessible Weather Station, Fall 2026
 *
 * A dependency-free JavaScript port of the station's offline temperature
 * forecast (model v3, ridge regression trained on Environment Canada data).
 * It reads the same binary weights file the Raspberry Pi uses and reproduces
 * the Python reference implementation (weather_model_v3/forecast.py).
 *
 * Also contains the original hand-written formula estimator, so the two can
 * be compared on identical inputs.
 */

const HEADER = 'C484v3\0\0';
const LAGS = [0, 1, 3, 6, 12, 24, 48, 72];
const TAU = Math.PI * 2;

/** Download, decompress (native gzip) and validate the model weights. */
export async function loadModel(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Model download failed (${response.status})`);
  let buffer = await response.arrayBuffer();
  const head = new Uint8Array(buffer, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {           // still gzip: decompress natively
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(stream).arrayBuffer();
  }                                                      // else the server already decoded it
  const view = new DataView(buffer);
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 8));
  if (magic !== HEADER) throw new Error('Invalid model header');
  const features = view.getUint32(8, true), legacy = view.getUint32(12, true);
  if (features !== 124 || legacy !== 51) throw new Error('Incompatible feature dimensions');
  const sizes = [features, features, 27 * features, 27, legacy, legacy, 288 * legacy, 288];
  let offset = 16;
  const parts = sizes.map(size => {
    const values = new Float32Array(size);
    for (let i = 0; i < size; i++, offset += 4) values[i] = view.getFloat32(offset, true);
    return values;
  });
  if (offset !== buffer.byteLength) throw new Error('Unexpected model length');
  const [mean, scale, weights, bias, oldMean, oldScale, oldWeights, oldBias] = parts;
  return { short: { mean, scale, weights, bias }, long: { mean: oldMean, scale: oldScale, weights: oldWeights, bias: oldBias } };
}

/** Standardise x, then apply one ridge layer: y = W·z + b. */
function linear(x, { mean, scale, weights, bias }) {
  const n = mean.length, z = new Float64Array(n), out = new Float64Array(bias.length);
  for (let i = 0; i < n; i++) z[i] = (x[i] - mean[i]) / scale[i];
  for (let r = 0; r < bias.length; r++) {
    let sum = 0;
    for (let i = 0, row = r * n; i < n; i++) sum += weights[row + i] * z[i];
    out[r] = bias[r] + sum;
  }
  return out;
}

/** The 51 base predictors: 8 lagged readings, 7 changes, 6 clock/season terms. */
export function basePredictors(series, index, date) {
  const samples = LAGS.map(lag => {
    const i = index - lag;
    const row = [series.t[i], series.h[i], series.p[i]];
    if (row.some(v => v == null || !Number.isFinite(v))) throw new Error(`Missing reading at lag ${lag} h`);
    return row;
  });
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const annual = TAU * ((date - yearStart) / 1000) / (86400 * 365.2425);  // same order as the Python code
  const clock = TAU * date.getUTCHours() / 24;
  const phase = [Math.sin(clock), Math.cos(clock), Math.sin(annual), Math.cos(annual), Math.sin(2 * annual), Math.cos(2 * annual)];
  const trend = samples.slice(1).map(past => samples[0].map((v, k) => v - past[k]));
  return [...samples.flat(), ...trend.flat(), ...phase];
}

/** 73 physically motivated interaction terms built from the base vector. */
export function expand(base) {
  const [t, rh, p] = base;
  const [sh, ch, sy, cy] = base.slice(45, 49);
  const clock = Math.atan2(sh, ch), annual = Math.atan2(sy, cy);
  const anomaly = (t - (7 - 14 * cy - 4 * sy)) / 10, humidity = (rh - 70) / 25, pressure = p - 100.5;
  const [dt3, dh3, dp3] = base.slice(27, 30), [dt12, dh12, dp12] = base.slice(33, 36), [dt24, dh24, dp24] = base.slice(36, 39);
  const extra = [Math.sin(2 * clock), Math.cos(2 * clock), Math.sin(3 * annual), Math.cos(3 * annual)];
  for (const f of [1, anomaly, humidity, pressure, dt3 / 5, dp3, dt12 / 8, dh12 / 30, dp12, dt24 / 8, dp24])
    extra.push(f * sh, f * ch, f * sy, f * cy);
  for (const a of [sh, ch]) extra.push(a * sy, a * cy, a * Math.sin(2 * clock), a * Math.cos(2 * clock));
  for (const v of [anomaly, humidity, pressure, dp3, dp12, dp24, dt24 / 8]) extra.push(Math.abs(v));
  extra.push(anomaly * pressure, anomaly * dp12, anomaly * humidity, dp12 * humidity, pressure * humidity,
             pressure * dp12, dt12 * dp12, dt24 * dp24, dh24 * dp24, dh3 * dp3);
  return [...base, ...extra];
}

/**
 * AI forecast: hourly temperatures for the next `hours` hours (max 96).
 * Hours 1–12 come from the short-range model, faded into the long-range
 * model by hour 24 so there is no jump at the handover.
 */
export function aiForecast(model, series, index, date, hours = 72) {
  const base = basePredictors(series, index, date);
  const shortRange = linear(expand(base), model.short);
  const offsets = linear(base, model.long);
  const temps = [];
  for (let h = 0; h < hours; h++) {
    let value = offsets[3 * h] + base[0];
    if (h < 24) value += Math.min(1, (23 - h) / 12) * (shortRange[h] - value);
    temps.push(value);
  }
  return temps;
}

/** The first, hand-written estimator: damped 3-hour trend + 14-day daily cycle. */
export function formulaForecast(series, index, date, hours = 72) {
  const recent = [0, 1, 2, 3].map(i => series.t[index - 3 + i]);
  const mx = recent.reduce((a, b) => a + b) / 4;
  let slope = recent.reduce((s, v, i) => s + (i - 1.5) * (v - mx), 0) / 5;
  slope = Math.max(-2, Math.min(2, slope));
  const bins = Array.from({ length: 24 }, () => []);
  const dayStart = index - date.getUTCHours();
  for (let d = 1; d <= 14; d++) {
    const s = dayStart - 24 * d;
    const day = series.t.slice(s, s + 24);
    if (day.length < 24 || day.some(v => v == null)) continue;
    const m = day.reduce((a, b) => a + b) / 24;
    day.forEach((v, h) => bins[h].push(v - m));
  }
  const cycle = bins.map(b => b.reduce((a, c) => a + c, 0) / Math.max(1, b.length));
  const hour0 = date.getUTCHours();
  const level = series.t[index] - cycle[hour0];
  return Array.from({ length: hours }, (_, k) => {
    const h = k + 1;
    return level + cycle[(hour0 + h) % 24] + slope * 3 * (1 - Math.exp(-h / 3)) * Math.exp(-h / 24);
  });
}
