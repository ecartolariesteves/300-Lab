// Comprueba las tablas derivadas (derived.json): multibote, cold 4-bet, contra 4-bet y contra 5-bet.
// Uso: node tests/test-derived.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../evaluation.js');
const S = require('../sizing.js');
const read = (f) => JSON.parse(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const { charts: D } = read('derived.json');
const { charts: R } = read('ranges.json');

const RANKS = 'AKQJT98765432';
const combos = (h) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12);
const share = (chart, act) => Object.entries(chart).reduce((t, [h, e]) => t + combos(h) * (e[act] || 0), 0) / 13.26;
const cont = (chart, h) => Object.values(chart[h] || {}).reduce((a, b) => a + b, 0);
const POS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

// Todas las entradas suman ≤ 1 y no tienen acciones raras
for (const [name, chart] of Object.entries(D))
  for (const [h, e] of Object.entries(chart)) {
    assert.ok(cont(chart, h) <= 1 + 1e-9, `${name} ${h} suma más de 1`);
    for (const k of Object.keys(e)) assert.ok(['3bet', '4bet', '5bet', 'call'].includes(k), `${name} ${h}: acción ${k}`);
  }

// Multibote: existe una tabla por cada combinación posible y es coherente con la de contra apertura
let mw = 0;
for (let a = 0; a < 6; a++) for (let b = a + 2; b < 6; b++) for (const n of [1, 2]) {
  if (n === 2 && b - a < 3) continue;
  const name = `MW_${POS[b]}_vs_${POS[a]}_${n}c`, c = D[name], base = R[`VS_OPEN_${POS[b]}_vs_${POS[a]}`];
  assert.ok(c, 'Falta ' + name);
  mw++;
  for (const h of ['AA', 'KK', 'QQ', 'AKs']) assert.equal(cont(c, h), 1, `${name}: ${h} siempre continúa`);
  // Con más jugadores se continúa con menos manos: squeeze ≤ 3-bet y overcall < call
  assert.ok(share(c, '3bet') <= share(base, '3bet') + 0.3, `${name}: squeeze ${share(c, '3bet').toFixed(1)} > 3-bet ${share(base, '3bet').toFixed(1)}`);
  assert.ok(share(c, 'call') < share(base, 'call'), `${name}: el overcall no baja`);
  // Parejas: una más alta nunca continúa menos que una más baja; suited ≥ offsuit
  for (let i = 0; i < 12; i++) assert.ok(cont(c, RANKS[i] + RANKS[i]) + 1e-9 >= cont(c, RANKS[i + 1] + RANKS[i + 1]), `${name}: parejas ${RANKS[i]}${RANKS[i]}`);
  for (let i = 0; i < 13; i++) for (let j = i + 1; j < 13; j++) {
    const hs = RANKS[i] + RANKS[j] + 's', ho = RANKS[i] + RANKS[j] + 'o';
    assert.ok(cont(c, hs) + 1e-9 >= cont(c, ho), `${name}: ${ho} continúa más que ${hs}`);
  }
}
assert.equal(mw, 16);
// Con dos calls se continúa menos que con uno
for (const k of Object.keys(D).filter((k) => k.endsWith('_2c'))) {
  const one = D[k.replace('_2c', '_1c')], two = D[k];
  assert.ok(share(two, 'call') <= share(one, 'call') && share(two, '3bet') <= share(one, '3bet') + 0.05, k + ': 2 calls continúa más que 1');
}

// Cold 4-bet: muy estrecho, siempre con AA y KK
for (const t of ['tight', 'wide']) {
  const c = D['COLD4_' + t];
  assert.equal(c.AA['4bet'], 1); assert.equal(c.KK['4bet'], 1);
  assert.ok(share(c, '4bet') + share(c, 'call') < 4, 'COLD4_' + t + ' demasiado amplio');
}
assert.ok(share(D.COLD4_wide, '4bet') > share(D.COLD4_tight, '4bet'));

// Contra 4-bet: AA y KK van all-in; sin posición se paga menos que en posición
for (const t of ['tight', 'wide']) {
  for (const p of ['ip', 'oop']) { assert.equal(D[`VS_4BET_${t}_${p}`].AA['5bet'], 1); assert.equal(D[`VS_4BET_${t}_${p}`].KK['5bet'], 1); }
  assert.ok(share(D[`VS_4BET_${t}_oop`], 'call') < share(D[`VS_4BET_${t}_ip`], 'call'));
}

// Contra 5-bet all-in: se paga por precio (≈ 39 %). AA y KK siempre; AKs está justo en el límite contra
// el rango estrecho (mezcla) y paga siempre contra el amplio; 72o nunca; JJ no contra el rango estrecho
for (const t of ['tight', 'wide']) for (const h of ['AA', 'KK']) assert.equal(D['VS_5BET_' + t][h].call, 1, t + ' ' + h);
assert.ok(D.VS_5BET_tight.AKs.call >= 0.5); assert.equal(D.VS_5BET_wide.AKs.call, 1);
assert.ok(!D.VS_5BET_tight['72o'] && !D.VS_5BET_tight.JJ);
assert.ok(share(D.VS_5BET_wide, 'call') > share(D.VS_5BET_tight, 'call'));

// Tamaño del squeeze: 3-bet normal + una apertura por cada call
assert.equal(S.reference('squeeze', 'BTN', 'HJ', 2.5, 1).ref, 10);  // en posición: (3 + 1) × 2,5
assert.equal(S.reference('squeeze', 'BB', 'UTG', 2.5, 2).ref, 15);  // sin posición: (4 + 2) × 2,5
assert.ok(S.presets('squeeze', 'BB', 'UTG', 2.5, 100, 2).includes(15), 'el botón de referencia debe estar');

// Evaluación en los nuevos spots
const mwChart = D.MW_BB_vs_UTG_1c;
let r = E.evaluatePreflop({ chart: mwChart, hand: 'AA', spot: 'Multibote', action: 'raise', heroPos: 'BB', villainPos: 'UTG', raiseTo: 2.5, sizeTo: 12.5, callers: 1 });
assert.equal(r.action, '3bet'); assert.equal(r.score, 100); assert.equal(r.derived, true);
r = E.evaluatePreflop({ chart: mwChart, hand: '53o', spot: 'Multibote', action: 'fold', heroPos: 'BB', villainPos: 'UTG', raiseTo: 2.5 });
assert.equal(r.score, 100, '53o en la BB contra apertura y call: fold');
r = E.evaluatePreflop({ chart: D.VS_4BET_tight_ip, hand: 'KK', spot: 'Contra 4-bet', action: 'allin', heroPos: 'BTN', villainPos: 'CO', raiseTo: 22 });
assert.equal(r.action, '5bet'); assert.equal(r.score, 100); assert.equal(r.sizing, null);
r = E.evaluatePreflop({ chart: D.VS_5BET_tight, hand: 'AKs', spot: 'Contra 5-bet', action: 'allin', heroPos: 'UTG', villainPos: 'BTN', raiseTo: 100 });
assert.equal(r.action, 'call'); assert.equal(r.score, 100);
r = E.evaluatePreflop({ chart: D.COLD4_tight, hand: '72o', spot: 'Cold 4-bet', action: 'call', heroPos: 'BTN', villainPos: 'CO', raiseTo: 7.5 });
assert.equal(r.score, 0);

console.log('✔ Tablas derivadas: 16 de multibote, cold 4-bet, contra 4-bet y contra 5-bet, tamaños del squeeze y evaluación');
