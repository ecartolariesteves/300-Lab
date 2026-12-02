/* Genera poker/derived.json: tablas DERIVADAS (aproximadas) para los spots preflop que no tienen
   referencia publicada fiable. Todas se construyen a partir de ranges.json con reglas explícitas:

   1. Multibote (MW_<tú>_vs_<abre>_<1c|2c>): alguien abre y 1 o 2+ jugadores pagan antes que tú.
      Acciones: 3bet (squeeze), call (overcall), fold. Punto de partida: VS_OPEN_<tú>_vs_<abre>.
      - Manos de valor (equity ≥ 56 % contra el rango de apertura): parte de su call pasa a squeeze
        (los que pagaron tienen rangos limitados y el squeeze cobra de varios). 1 call: 50 %; 2+: 70 %.
      - Resto del 3-bet: con más jugadores el farol funciona menos. Se conserva el 60 % (1 call) o el
        40 % (2+); lo que se quita pasa a call si la mano tiene ≥ 50 % de equity contra la apertura,
        a medias si es pareja o suited, y a fold si es offsuit débil.
      - Overcall: en multibote se realiza peor la equity y queda gente detrás. Se conserva:
        BB (cierra la acción y paga barato): parejas 100 %, suited 90/85 %, offsuit 60/45 %.
        SB (sin posición contra todos): parejas 70/60 %, suited 55/45 %, offsuit 25/15 %.
        Resto (en posición): parejas 90/85 %, suited 75/65 %, offsuit 35/20 %.
   2. Cold 4-bet (COLD4_<tight|wide>): alguien abre, otro hace 3-bet y tú aún no has hablado.
      Rangos escritos a mano: valor + pocos faroles con As suited; cold call muy poco frecuente.
      tight: el que abrió es UTG/HJ · wide: CO/BTN/SB.
   3. Contra 4-bet (VS_4BET_<tight|wide>_<ip|oop>): hiciste 3-bet y te hacen 4-bet. A 100 bb el
      5-bet es all-in. Escritos a mano; sin posición se paga menos (lo que no se paga, va all-in o fold).
   4. Contra 5-bet (VS_5BET_<tight|wide>): hiciste 4-bet y el rival va all-in. Se paga si la equity
      contra su rango de all-in supera el precio (≈ 39 %: pagas 78 bb para un bote de ≈ 201 bb).
      Calculado con la matriz de equity.

   Uso: node tools/build-derived.mjs [muestras por enfrentamiento, por defecto 4000] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HANDS, N, EQ, COMPAT, buildEquity } from './equity-matrix.mjs';
import { parse } from './notation.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = Number(process.argv[2]) || 4000;
const ranges = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'ranges.json'), 'utf8'));
const POS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const round = (v) => Math.round(v * 20) / 20;
const kind = (h) => (h.length === 2 ? 'pair' : h[2] === 's' ? 'suited' : 'offsuit');
const IDX = Object.fromEntries(HANDS.map((h, i) => [h.name, i]));

buildEquity(SAMPLES);

// Equity de una mano contra un rango { mano: peso }, ponderando por combinaciones compatibles
function eqVs(hand, weights) {
  const a = IDX[hand];
  let num = 0, den = 0;
  for (const [h, w] of Object.entries(weights)) {
    const b = IDX[h], c = w * COMPAT[a][b];
    num += c * EQ[a][b]; den += c;
  }
  return den ? num / den : 0;
}
const openWeights = (pos) => Object.fromEntries(Object.entries(ranges.charts['RFI_' + pos]).map(([h, e]) => [h, e.raise]));

// Limpia una entrada: quita acciones < 10 % y redondea a 0,05
function entry(acts) {
  const e = {};
  for (const [k, v] of Object.entries(acts)) { const r = round(v); if (r >= 0.1) e[k] = r; }
  const sum = Object.values(e).reduce((s, v) => s + v, 0);
  if (sum > 1) { const k = Object.keys(e).reduce((a, b) => (e[a] <= e[b] ? a : b)); e[k] = round(e[k] - (sum - 1)); }
  // Una mano que continuaba siempre sigue continuando siempre (el redondeo no puede crear un fold)
  const before = Object.values(acts).reduce((s, v) => s + v, 0);
  if (before >= 0.999 && sum < 1 && Object.keys(e).length) { const k = Object.keys(e).reduce((a, b) => (e[a] >= e[b] ? a : b)); e[k] = round(e[k] + 1 - sum); }
  return Object.keys(e).length ? e : null;
}

const charts = {};

/* ---------- 1. Multibote ---------- */
const KEEP = {
  BB: { pair: [1, 1], suited: [0.9, 0.85], offsuit: [0.6, 0.45] },
  SB: { pair: [0.7, 0.6], suited: [0.55, 0.45], offsuit: [0.25, 0.15] },
  IP: { pair: [0.9, 0.85], suited: [0.75, 0.65], offsuit: [0.35, 0.2] },
};
const VALUE_EQ = 0.56;
for (let a = 0; a < 6; a++) for (let b = a + 2; b < 6; b++) {
  const opener = POS[a], hero = POS[b];
  const base = ranges.charts[`VS_OPEN_${hero}_vs_${opener}`];
  const open = openWeights(opener);
  const keep = KEEP[hero] || KEEP.IP;
  for (const n of [1, 2]) {
    if (n === 2 && b - a < 3) continue;                       // hace falta sitio para dos calls
    const i = n - 1, shift = [0.5, 0.7][i], bluffKeep = [0.6, 0.4][i];
    const chart = {};
    for (const [hand, e] of Object.entries(base)) {
      const t3 = e['3bet'] || 0, tc = e.call || 0;
      let s, c;
      const eq = eqVs(hand, open);
      if (eq >= VALUE_EQ) {
        s = Math.min(1, t3 + tc * shift);
        c = Math.max(0, Math.min(1 - s, tc - (s - t3)));
      } else {
        s = t3 * bluffKeep;
        c = tc * keep[kind(hand)][i];
        // Lo que deja de ser farol: pasa a call si la mano juega bien (equity ≥ 50 % o pareja/suited a medias)
        c += t3 * (1 - bluffKeep) * (eq >= 0.5 ? 1 : kind(hand) !== 'offsuit' ? 0.5 : 0);
      }
      const out = entry({ '3bet': s, call: c });
      if (out) chart[hand] = out;
    }
    charts[`MW_${hero}_vs_${opener}_${n}c`] = chart;
  }
}

/* ---------- 2. Cold 4-bet ---------- */
const two = (aggrName, aggr, passName, pass) => {
  const A = parse(aggr), P = parse(pass), out = {};
  for (const h of new Set([...Object.keys(A), ...Object.keys(P)])) {
    const e = entry({ [aggrName]: A[h] || 0, [passName]: Math.min(P[h] || 0, 1 - (A[h] || 0)) });
    if (e) out[h] = e;
  }
  return out;
};
charts.COLD4_tight = two('4bet', 'AA, KK, QQ:0.4, AKs:0.7, AKo:0.3, A5s:0.15', 'call', 'QQ:0.4, JJ:0.3, AKs:0.3, AKo:0.2');
charts.COLD4_wide = two('4bet', 'AA, KK, QQ:0.7, JJ:0.3, AKs, AKo:0.6, AQs:0.3, A5s:0.3, A4s:0.25, KQs:0.1', 'call', 'QQ:0.3, JJ:0.4, TT:0.3, AKo:0.3, AQs:0.4, KQs:0.2');

/* ---------- 3. Contra 4-bet (el 5-bet a 100 bb es all-in) ---------- */
const V4B = {
  tight: ['AA, KK, QQ:0.2, AKs:0.5, A5s:0.1', 'QQ:0.8, JJ:0.35, AKs:0.5, AKo:0.6, AQs:0.2'],
  wide: ['AA, KK, QQ:0.6, AKs, AKo:0.6, A5s:0.3, A4s:0.2', 'QQ:0.4, JJ:0.6, TT:0.3, AKo:0.4, AQs:0.6, KQs:0.3, AJs:0.2'],
};
for (const [tier, [jam, call]] of Object.entries(V4B)) {
  charts[`VS_4BET_${tier}_ip`] = two('5bet', jam, 'call', call);
  // Sin posición: parte del call de las manos fuertes pasa a all-in y el resto del call se reduce
  const J = parse(jam), C = parse(call), oop = {};
  for (const h of new Set([...Object.keys(J), ...Object.keys(C)])) {
    const strong = ['QQ', 'AKs', 'AKo'].includes(h);
    const j = Math.min(1, (J[h] || 0) + (strong ? (C[h] || 0) * 0.4 : 0));
    const e = entry({ '5bet': j, call: Math.min(1 - j, (C[h] || 0) * (strong ? 0.6 : 0.6)) });
    if (e) oop[h] = e;
  }
  charts[`VS_4BET_${tier}_oop`] = oop;
}

/* ---------- 4. Contra 5-bet all-in ---------- */
const JAM = { tight: parse('AA, KK, QQ:0.5, AKs, AKo:0.5, A5s:0.1'), wide: parse('AA, KK, QQ, JJ:0.5, AKs, AKo, AQs:0.3, A5s:0.25, A4s:0.2') };
const PRICE = 78 / 201.5;
for (const [tier, jam] of Object.entries(JAM)) {
  const chart = {};
  for (const h of HANDS) {
    const eq = eqVs(h.name, jam);
    const v = eq >= PRICE + 0.01 ? 1 : eq >= PRICE - 0.01 ? 0.5 : 0;
    if (v) chart[h.name] = { call: v };
  }
  charts[`VS_5BET_${tier}`] = chart;
}

const out = {
  version: 1,
  edition: 1,
  name: 'Tablas derivadas (aproximadas)',
  notes: 'Multibote, cold 4-bet, contra 4-bet y contra 5-bet. No hay referencia publicada fiable para estos spots: se derivan de ranges.json con las reglas descritas en tools/build-derived.mjs. Úsalas como orientación; la nota se marca como aproximada.',
  valueEquity: VALUE_EQ,
  price5bet: Math.round(PRICE * 1000) / 1000,
  charts,
};
fs.writeFileSync(path.join(HERE, '..', 'derived.json'), JSON.stringify(out, null, 1) + '\n');
console.log('Escrito derived.json con', Object.keys(charts).length, 'tablas');
