/*
 * weather-model-v4.js
 * Author: Tianshun Wu — DCART 484 Accessible Weather Station, Fall 2026
 *
 * Dependency-free JavaScript port of the station's version-4 forecast
 * (weather_model_v4/forecast.py on the Raspberry Pi): ridge regressions plus
 * gradient-boosted decision trees, trained on 74 years of hourly Montréal
 * airport data (Environment and Climate Change Canada, 1953–2026).
 *
 * It reads the same typed-block weights format as the Pi and reproduces the
 * Python runtime's arithmetic step by step (float32 inputs, float32
 * standardisation, double-precision sums in the same order), so the browser
 * and the Pi give the same numbers.
 */
import { basePredictors, expand } from './weather-model.js';

const MAGIC = 'C484v4\0\0';
const TYPES = { f: [Float32Array, 4], d: [Float64Array, 8], i: [Int32Array, 4], h: [Int16Array, 2] };
const f32 = Math.fround;

/** Download (or take) the weights, gunzip natively, and split them into named typed arrays. */
export async function loadModelV4(source) {
  let buffer = source instanceof ArrayBuffer ? source : await fetch(source).then(r => {
    if (!r.ok) throw new Error(`Model download failed (${r.status})`);
    return r.arrayBuffer();
  });
  const head = new Uint8Array(buffer, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(stream).arrayBuffer();
  }
  const view = new DataView(buffer), text = new TextDecoder();
  if (text.decode(new Uint8Array(buffer, 0, 8)) !== MAGIC) throw new Error('Invalid v4 model header');
  if (view.getUint32(8, true) !== 125) throw new Error('Incompatible feature dimensions');
  const count = view.getUint32(12, true), model = {};
  let offset = 16;
  for (let b = 0; b < count; b++) {
    const nameLength = view.getUint16(offset, true); offset += 2;
    const name = text.decode(new Uint8Array(buffer, offset, nameLength)); offset += nameLength;
    const [Type, size] = TYPES[String.fromCharCode(view.getUint8(offset))]; offset += 1;
    const n = view.getUint32(offset, true); offset += 4;
    model[name] = new Type(buffer.slice(offset, offset + n * size)); offset += n * size;
  }
  if (offset !== buffer.byteLength) throw new Error('Unexpected model length');
  return model;
}

/** Climate-trend input: decades since 2000. */
function trend(date) {
  const year = date.getUTCFullYear(), start = Date.UTC(year, 0, 1);
  return (year + (date - start) / 1000 / (86400 * 365.2425) - 2000) / 10;
}

/** Standardise in float32 (as training did), then a double-precision dot product. */
function ridge(x, m, name) {
  const mean = m[name + '.mean'], scale = m[name + '.scale'], W = m[name + '.W'], b = m[name + '.b'];
  if (!mean) throw new Error(`This model file has no block ${name}`);
  const n = mean.length, z = new Float64Array(n), out = new Float64Array(b.length);
  for (let i = 0; i < n; i++) z[i] = f32(f32(x[i] - mean[i]) / scale[i]);
  for (let r = 0; r < b.length; r++) {
    let sum = 0;
    for (let i = 0, row = r * n; i < n; i++) sum += W[row + i] * z[i];
    out[r] = b[r] + sum;
  }
  return out;
}

/** Walk every tree of one flattened LightGBM model and add up the leaves. */
function boost(x, m, name, nClass = 1) {
  const feat = m[name + '.feat'], thr = m[name + '.thr'], left = m[name + '.left'],
        right = m[name + '.right'], leaf = m[name + '.leaf'], roots = m[name + '.roots'];
  const out = new Float64Array(nClass);
  for (let t = 0; t < roots.length; t++) {
    let node = roots[t];
    while (node >= 0) node = x[feat[node]] <= thr[node] ? left[node] : right[node];
    out[t % nClass] += leaf[~node];
  }
  return out;
}

const sigmoid = t => t >= 0 ? 1 / (1 + Math.exp(-t)) : Math.exp(t) / (1 + Math.exp(t));

/**
 * Version-4 forecast from the station's history.
 * Returns hourly temperatures (next `hours`, max 96), tomorrow's low/high and,
 * when the file includes it, the chance of precipitation in the next 12 hours.
 */
export function forecastV4(m, series, index, date, hours = 72) {
  const features = expand(basePredictors(series, index, date));
  // snap round-off around zero (e.g. cos(3π/2) = -1.8e-16), then float32 like training
  const x = [...features.map(v => (Math.abs(v) < 1e-9 ? 0 : v)), trend(date)].map(f32);
  const hour = String(date.getUTCHours()).padStart(2, '0');
  const w = m['cfg.w_temp'];
  const pooled = ridge(x, m, 'T_L'), byHour = ridge(x, m, 'T_S' + hour);
  const temps = Array.from(w, (a, i) => a * byHour[i] + (1 - a) * pooled[i]);
  const targets = m['cfg.gbm_targets'], cmat = m['cfg.corr_matrix'];
  const corr = Array.from(targets, (target, k) =>
    boost([...x, f32(temps[target])], m, 'TG' + String(k).padStart(2, '0'))[0]);
  const anchors = targets.length - 2, final = temps.slice();
  for (let h = 0; h < 96; h++) {
    let sum = 0;
    for (let k = 0; k < anchors; k++) sum += corr[k] * cmat[h * anchors + k];
    final[h] += sum;
  }
  final[96] += corr[anchors];
  final[99] += corr[anchors + 1];
  const out = { hourly: final.slice(0, hours), low: Math.min(final[96], final[99]), high: final[99] };
  if (m['PG12.roots']) out.rainNext12h = sigmoid(boost(x, m, 'PG12')[0]);
  return out;
}
