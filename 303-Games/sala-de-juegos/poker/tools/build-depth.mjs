/* Genera poker/depth.json: tablas preflop de TORNEO por profundidad, para stacks de 16 a 59 bb
   (por debajo se usan push/fold y resubida; por encima, las de cash a 100 bb).

   Dos bandas:  T20 = 16-25 bb (referencia 20 bb) · T40 = 26-59 bb (referencia 40 bb).
   Ante de mesa, chip EV (sin ICM). Apertura 2,2 bb; la SB sube a 3 bb (T20) o 3,5 bb (T40).

   Referencias publicadas usadas para calibrar (8-max, chip EV; su LJ = nuestro UTG):
   - Apertura (GTO Ranges+, vía thinkgto.com): 20 bb UTG 22,4 · HJ 26 · CO 31,9 · BTN 41,6 %;
     40 bb UTG 23,6 · HJ 28,5 · CO 36,9 · BTN 52 %.
   - SB primera en hablar (gtopreflop.com): 20 bb limp 58 · raise 16,9 · all-in 11,9 %; 40 bb limp 59,2 · raise 25,5 %.
   - 40 bb, BB contra apertura del BTN (poker.academy): all-in 4,6 · 3-bet 13,3 · call 61,4 %.
     BTN contra CO: 3-bet 9,8 · call 15,1 %.
   - Con 40 bb o menos el 4-bet es siempre all-in (gtopreflop.com).

   Lo que no tiene referencia publicada se DERIVA (aproximado):
   - La FORMA de cada rango: las manos se ordenan por lo jugables que son (cuántas posiciones las abren
     en las tablas de cash y su equity), o por su equity contra el rango del que abre.
   - Contra apertura en T40: el resto de spots se escalan desde cash con los mismos factores que salen
     de las referencias (BB: call ×1,94, all-in = 34 % del 3-bet; en posición: 3-bet ×0,94, call ×1,72).
   - Contra apertura en T20: el all-in es la tabla de resubida (reshove.json, equilibrio calculado); en la
     BB, que también paga mucho, solo el 55 % más fuerte de esa tabla va all-in y el resto paga. El call se
     deriva (BB ×1,6, en posición ×1, SB ×0,6) y solo AA/KK hacen a veces un 3-bet pequeño.
   - Contra 3-bet: el 4-bet pasa a all-in; parte del call de las manos fuertes (equity ≥ 50 % en T40,
     ≥ 45 % en T20 contra el rango de 3-bet) también va all-in.

   Uso: node tools/build-depth.mjs [muestras, por defecto 4000] */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HANDS, EQ, COMPAT, buildEquity } from './equity-matrix.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = Number(process.argv[2]) || 4000;
const read = (f) => JSON.parse(fs.readFileSync(path.join(HERE, '..', f), 'utf8'));
const { charts: CASH } = read('ranges.json');
const RESHOVE = read('reshove.json');
const POS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const NAMES = HANDS.map((h) => h.name);
const IDX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const combos = (h) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12);
const round = (v) => Math.round(v * 20) / 20;
const pctOf = (w) => Object.entries(w).reduce((t, [h, v]) => t + combos(h) * v, 0) / 13.26;

buildEquity(SAMPLES);

function eqVs(hand, weights) {
  const a = IDX[hand];
  let num = 0, den = 0;
  for (const [h, w] of Object.entries(weights)) {
    if (!w) continue;
    const b = IDX[h], c = w * COMPAT[a][b];
    num += c * EQ[a][b]; den += c;
  }
  return den ? num / den : 0;
}
const ALL = Object.fromEntries(NAMES.map((n) => [n, 1]));
const EQ_RANDOM = Object.fromEntries(NAMES.map((n) => [n, eqVs(n, ALL)]));
const weightsOf = (chart, act) => Object.fromEntries(Object.entries(chart).map(([h, e]) => [h, e[act] || 0]).filter(([, v]) => v > 0));

// Lo jugable que es una mano: cuántas posiciones la abren en cash (0-5) + su equity contra una mano al azar
const PLAYABLE = Object.fromEntries(NAMES.map((n) => [n, ['UTG', 'HJ', 'CO', 'BTN', 'SB'].reduce((t, p) => t + ((CASH['RFI_' + p][n] || {}).raise || 0), 0) + EQ_RANDOM[n]]));
const byPlayable = [...NAMES].sort((a, b) => PLAYABLE[b] - PLAYABLE[a]);

// Toma manos en orden hasta sumar `target` % de todas las manos (la última, a medias si hace falta)
function takeTop(order, target, skip = {}) {
  const out = {};
  let acc = 0;
  for (const h of order) {
    const room = 1 - (skip[h] || 0);
    if (room <= 0) continue;
    const need = (target - acc) * 13.26 / combos(h);
    if (need <= 0) break;
    const w = Math.min(room, need);
    out[h] = w; acc += (w * combos(h)) / 13.26;
  }
  return out;
}
// Añade a `base` manos en orden hasta que el total llegue a `target` (sin pasar de 1 - ocupado)
function fillTo(base, order, target, used = {}) {
  const out = { ...base };
  let acc = pctOf(out);
  for (const h of order) {
    if (acc >= target) break;
    const room = 1 - (used[h] || 0) - (out[h] || 0);
    if (room <= 0.001) continue;
    const add = Math.min(room, (target - acc) * 13.26 / combos(h));
    out[h] = (out[h] || 0) + add; acc += (add * combos(h)) / 13.26;
  }
  return out;
}
// Une varias acciones en una tabla, redondeando y quitando lo que queda por debajo del 10 %
function chartOf(acts) {
  const out = {};
  for (const h of NAMES) {
    const e = {};
    let total = 0;
    for (const [a, w] of Object.entries(acts)) {
      const v = round(Math.max(0, Math.min(1 - total, w[h] || 0)));
      if (v >= 0.1) { e[a] = v; total += v; }
    }
    if (Object.keys(e).length) out[h] = e;
  }
  return out;
}

const charts = {};
const RFI_TARGET = { T20: { UTG: 22.4, HJ: 26, CO: 31.9, BTN: 41.6 }, T40: { UTG: 23.6, HJ: 28.5, CO: 36.9, BTN: 52 } };
const SB_TARGET = { T20: { limp: 58, raise: 16.9, allin: 11.9 }, T40: { limp: 59.2, raise: 25.5, allin: 0 } };

for (const band of ['T20', 'T40']) {
  /* ---------- Apertura ---------- */
  for (const pos of ['UTG', 'HJ', 'CO', 'BTN']) charts[`${band}_RFI_${pos}`] = chartOf({ raise: takeTop(byPlayable, RFI_TARGET[band][pos]) });
  // SB: subida polarizada (las mejores por valor y las peores jugables como farol), all-in con las
  // medianas que no quieren recibir un 3-bet (solo T20) y limp con el resto
  {
    const t = SB_TARGET[band];
    const playing = takeTop(byPlayable, t.limp + t.raise + t.allin);
    const order = byPlayable.filter((h) => playing[h]);
    const value = takeTop(order, t.raise * 0.6);
    const jam = takeTop(order, t.allin, value);
    const used = Object.fromEntries(order.map((h) => [h, (value[h] || 0) + (jam[h] || 0)]));
    const bluff = takeTop([...order].reverse(), t.raise * 0.4, used);
    const raise = Object.fromEntries(order.map((h) => [h, (value[h] || 0) + (bluff[h] || 0)]));
    const limp = Object.fromEntries(order.map((h) => [h, Math.max(0, playing[h] - raise[h] - (jam[h] || 0))]));
    charts[`${band}_RFI_SB`] = chartOf({ raise, allin: jam, limp });
  }

  /* ---------- Contra apertura ---------- */
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 6; b++) {
    const opener = POS[a], hero = POS[b];
    const cash = CASH[`VS_OPEN_${hero}_vs_${opener}`];
    const openW = weightsOf(CASH['RFI_' + opener], 'raise');
    const byEq = [...NAMES].sort((x, y) => eqVs(y, openW) - eqVs(x, openW));
    const c3 = weightsOf(cash, '3bet'), cc = { ...weightsOf(cash, 'call') };
    let three = {}, jam = {}, call;
    if (band === 'T40') {
      const isBB = hero === 'BB', isSB = hero === 'SB';
      const f3 = isBB ? 0.99 : 0.94;
      for (const [h, v] of Object.entries(c3)) three[h] = v >= 1 ? 1 : v * f3; // el núcleo de valor no se toca
      const jamShare = isBB ? 0.343 : isSB ? 0.2 : 0;
      const callTarget = Math.min(pctOf(cc) * (isBB ? 1.94 : 1.72), 85 - pctOf(three) * (1 + jamShare));
      // All-in: las mejores manos del rango de call (parejas medias, Ax offsuit fuertes…)
      if (jamShare) jam = takeTop(byEq.filter((h) => cc[h]), pctOf(c3) * jamShare, three);
      const used = Object.fromEntries(NAMES.map((h) => [h, (three[h] || 0) + (jam[h] || 0)]));
      const baseCall = Object.fromEntries(Object.entries(cc).map(([h, v]) => [h, Math.max(0, Math.min(v, 1 - used[h]))]));
      call = fillTo(baseCall, byEq, callTarget, used);
    } else {
      const list = RESHOVE.reshove[`${hero}_vs_${opener}_20`] || [];
      // La tabla de resubida supone que nadie paga sin subir. La BB, que cierra la acción y paga barato,
      // sí paga mucho: se queda el 55 % más fuerte (por equity) para el all-in y el resto pasa a call.
      const jamList = hero === 'BB' ? Object.keys(takeTop(byEq.filter((h) => list.includes(h)), list.reduce((t, h) => t + combos(h), 0) / 13.26 * 0.55)) : list;
      for (const h of jamList) jam[h] = 1;
      if (hero === 'BB') for (const h of list) if (!jam[h]) cc[h] = 1;
      for (const h of ['AA', 'KK']) if (jam[h]) { three[h] = 0.3; jam[h] = 0.7; }
      const f = hero === 'BB' ? 1.6 : hero === 'SB' ? 0.6 : 1;
      const used = Object.fromEntries(NAMES.map((h) => [h, (three[h] || 0) + (jam[h] || 0)]));
      const baseCall = Object.fromEntries(Object.entries(cc).map(([h, v]) => [h, Math.max(0, Math.min(v * Math.min(f, 1), 1 - used[h]))]));
      call = f > 1 ? fillTo(baseCall, byEq, Math.min(pctOf(cc) * f, 80 - pctOf(jam) - pctOf(three)), used) : baseCall;
    }
    charts[`${band}_VS_OPEN_${hero}_vs_${opener}`] = chartOf({ '3bet': three, allin: jam, call });
  }

  /* ---------- Contra 3-bet (el 4-bet es all-in) ---------- */
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 6; b++) {
    const opener = POS[a], three = POS[b];
    const cash = CASH[`VS_3BET_${opener}_vs_${three}`];
    const threeW = weightsOf(CASH[`VS_OPEN_${three}_vs_${opener}`], '3bet');
    const strong = band === 'T40' ? 0.5 : 0.45, share = band === 'T40' ? 0.5 : 1, keep = band === 'T40' ? 0.85 : 0.3;
    const jam = {}, call = {};
    for (const h of NAMES) {
      const e = cash[h] || {};
      const c = e.call || 0;
      const moved = eqVs(h, threeW) >= strong ? c * share : 0;
      jam[h] = (e['4bet'] || 0) + moved;
      call[h] = (c - moved) * keep;
    }
    charts[`${band}_VS_3BET_${opener}_vs_${three}`] = chartOf({ allin: jam, call });
  }
}

const out = {
  version: 1,
  edition: 1,
  name: 'Tablas de torneo por profundidad (aproximadas)',
  bands: { T20: [16, 25], T40: [26, 59] },
  openTo: { T20: 2.2, T40: 2.2, SB: { T20: 3, T40: 3.5 } },
  notes: 'Torneo, chip EV sin ICM, con ante. Totales calibrados con referencias publicadas (aperturas de GTO Ranges+, SB y 4-bet de gtopreflop.com, BB y BTN a 40 bb de poker.academy); el reparto mano a mano y los spots sin referencia se derivan con las reglas de tools/build-depth.mjs.',
  charts,
};
fs.writeFileSync(path.join(HERE, '..', 'depth.json'), JSON.stringify(out, null, 1) + '\n');
console.log('Escrito depth.json con', Object.keys(charts).length, 'tablas');
