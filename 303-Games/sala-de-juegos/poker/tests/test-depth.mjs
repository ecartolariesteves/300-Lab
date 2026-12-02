// Comprueba las tablas de torneo por profundidad (depth.json) y su evaluación.
// Uso: node tests/test-depth.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../evaluation.js');
const S = require('../sizing.js');
const { charts: D, bands } = JSON.parse(fs.readFileSync(new URL('../depth.json', import.meta.url), 'utf8'));
const combos = (h) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12);
const share = (chart, act) => Object.entries(chart).reduce((t, [h, e]) => t + combos(h) * (e[act] || 0), 0) / 13.26;
const near = (v, ref, tol, msg) => assert.ok(Math.abs(v - ref) <= tol, `${msg}: ${v.toFixed(1)} (referencia ${ref})`);
const POS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

assert.deepEqual(bands, { T20: [16, 25], T40: [26, 59] });
assert.equal(Object.keys(D).length, 70);

// Aperturas calibradas con GTO Ranges+ (8-max, chip EV; su LJ = nuestro UTG)
const RFI = { T20: { UTG: 22.4, HJ: 26, CO: 31.9, BTN: 41.6 }, T40: { UTG: 23.6, HJ: 28.5, CO: 36.9, BTN: 52 } };
for (const [band, t] of Object.entries(RFI)) for (const [pos, ref] of Object.entries(t)) near(share(D[`${band}_RFI_${pos}`], 'raise'), ref, 0.3, `${band} RFI ${pos}`);
// Las aperturas se ensanchan con la posición
for (const band of ['T20', 'T40']) for (let i = 0; i < 3; i++) assert.ok(share(D[`${band}_RFI_${POS[i + 1]}`], 'raise') > share(D[`${band}_RFI_${POS[i]}`], 'raise'));
// SB primera en hablar (gtopreflop.com): 20 bb limp 58 · raise 16,9 · all-in 11,9; 40 bb limp 59,2 · raise 25,5
near(share(D.T20_RFI_SB, 'raise'), 16.9, 0.5, 'T20 SB raise'); near(share(D.T20_RFI_SB, 'allin'), 11.9, 0.5, 'T20 SB all-in'); near(share(D.T20_RFI_SB, 'limp'), 58, 1.5, 'T20 SB limp');
near(share(D.T40_RFI_SB, 'raise'), 25.5, 0.5, 'T40 SB raise'); near(share(D.T40_RFI_SB, 'limp'), 59.2, 1.5, 'T40 SB limp');
assert.equal(share(D.T40_RFI_SB, 'allin'), 0, 'con 40 bb la SB no abre all-in');
assert.equal(D.T20_RFI_SB.AA.raise, 1, 'AA sube por valor');

// 40 bb: BB contra BTN (poker.academy: all-in 4,6 · 3-bet 13,3 · call 61,4) y BTN contra CO (3-bet 9,8 · call 15,1)
const bb = D.T40_VS_OPEN_BB_vs_BTN, btn = D.T40_VS_OPEN_BTN_vs_CO;
near(share(bb, 'allin'), 4.6, 0.6, 'BB vs BTN all-in'); near(share(bb, '3bet'), 13.3, 0.6, 'BB vs BTN 3-bet'); near(share(bb, 'call'), 61.4, 1.5, 'BB vs BTN call');
near(share(btn, '3bet'), 9.8, 0.6, 'BTN vs CO 3-bet'); near(share(btn, 'call'), 15.1, 1, 'BTN vs CO call');
// Con 20 bb casi no hay 3-bet pequeño: solo AA y KK a veces
for (const [k, c] of Object.entries(D)) if (k.startsWith('T20_VS_OPEN')) assert.ok(share(c, '3bet') < 0.5, k + ': 3-bet pequeño');
// Contra un 3-bet el 4-bet es all-in (no existe la acción 4bet)
for (const [k, c] of Object.entries(D)) if (k.includes('VS_3BET')) for (const e of Object.values(c)) assert.ok(!('4bet' in e), k);

// Coherencia: cada entrada suma ≤ 1; AA y KK nunca foldean contra una apertura o un 3-bet
for (const [k, c] of Object.entries(D)) {
  for (const [h, e] of Object.entries(c)) assert.ok(Object.values(e).reduce((a, b) => a + b, 0) <= 1 + 1e-9, `${k} ${h}`);
  if (!k.includes('RFI')) for (const h of ['AA', 'KK']) assert.ok(Object.values(c[h] || {}).reduce((a, b) => a + b, 0) >= 0.99, `${k}: ${h} foldea`);
}
// Con 20 bb se resube all-in más que con 40 bb
assert.ok(share(D.T20_VS_OPEN_BB_vs_BTN, 'allin') > share(D.T40_VS_OPEN_BB_vs_BTN, 'allin'));

// Evaluación: la SB puede limpear en el torneo; contra un 3-bet cualquier subida es all-in
let r = E.evaluatePreflop({ chart: D.T20_RFI_SB, hand: 'K5s', spot: 'Apertura (torneo)', action: 'limp', heroPos: 'SB', raiseTo: 1, band: 'T20' });
assert.equal(r.action, 'limp'); assert.ok(r.score > 0, 'el limp de la SB en el torneo no es un error automático');
r = E.evaluatePreflop({ chart: D.T40_RFI_UTG, hand: 'AA', spot: 'Apertura (torneo)', action: 'raise', heroPos: 'UTG', raiseTo: 1, sizeTo: 2.2, band: 'T40' });
assert.equal(r.score, 100); assert.equal(r.sizing.ref, 2.2);
r = E.evaluatePreflop({ chart: D.T40_RFI_UTG, hand: 'AA', spot: 'Apertura (torneo)', action: 'limp', heroPos: 'UTG', raiseTo: 1 });
assert.equal(r.score, 0, 'limpear desde UTG sigue siendo un error');
r = E.evaluatePreflop({ chart: D.T40_VS_3BET_CO_vs_BB, hand: 'AA', spot: 'Contra 3-bet (torneo)', action: 'raise', heroPos: 'CO', villainPos: 'BB', raiseTo: 9 });
assert.equal(r.action, 'allin'); assert.equal(r.score, 100);
r = E.evaluatePreflop({ chart: D.T20_VS_OPEN_BB_vs_BTN, hand: '72o', spot: 'Contra apertura (torneo)', action: 'allin', heroPos: 'BB', villainPos: 'BTN', raiseTo: 2.2 });
assert.equal(r.action, 'allin'); assert.equal(r.score, 0);
assert.equal(S.reference('open-t', 'SB', null, 1, 'T20').ref, 3);
assert.equal(S.reference('open-t', 'SB', null, 1, 'T40').ref, 3.5);
assert.equal(E.TOURNAMENT_SPOTS.length, 3);

console.log('✔ Tablas de torneo por profundidad: aperturas calibradas, SB con limp, BB y BTN a 40 bb, 4-bet = all-in y evaluación');
