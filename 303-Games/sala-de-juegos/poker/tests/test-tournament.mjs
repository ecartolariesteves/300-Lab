// Pruebas del Sit & Go (tournament.js)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const T = createRequire(import.meta.url)('../tournament.js');

// 1. Niveles
assert.deepEqual(T.levelAt(1, 10), { level: 1, sb: 10, bb: 20, ante: 0 });
assert.deepEqual(T.levelAt(10, 10), { level: 1, sb: 10, bb: 20, ante: 0 });
assert.deepEqual(T.levelAt(11, 10), { level: 2, sb: 15, bb: 30, ante: 0 });
assert.deepEqual(T.levelAt(31, 10), { level: 4, sb: 50, bb: 100, ante: 12 });
assert.deepEqual(T.levelAt(111, 10), { level: 12, sb: 800, bb: 1600, ante: 200 });
assert.deepEqual(T.levelAt(121, 10), { level: 13, sb: 1200, bb: 2400, ante: 300 }, 'después del 12, ×1,5');
assert.equal(T.levelAt(7, 6).level, 2, 'con 6 manos por nivel, la 7 ya es nivel 2');
assert.equal(T.levelAt(16, 15).level, 2);

// 2. Posiciones con 6, 5, 4, 3 y 2 jugadores
function stateWith(aliveIds, button) {
  const s = T.create(['gto', 'gto', 'roca', 'station', 'maniaco'], 10, () => 0);
  s.players.forEach((p) => { p.alive = aliveIds.includes(p.id); });
  s.button = button;
  return s;
}
assert.deepEqual(T.seating(stateWith([0, 1, 2, 3, 4, 5], 0)), { 0: 'BTN', 1: 'SB', 2: 'BB', 3: 'UTG', 4: 'HJ', 5: 'CO' });
assert.deepEqual(T.seating(stateWith([0, 1, 2, 3, 4, 5], 4)), { 4: 'BTN', 5: 'SB', 0: 'BB', 1: 'UTG', 2: 'HJ', 3: 'CO' });
assert.deepEqual(T.seating(stateWith([0, 1, 3, 4, 5], 0)), { 0: 'BTN', 1: 'SB', 3: 'BB', 4: 'HJ', 5: 'CO' }, '5 jugadores: sin UTG');
assert.deepEqual(T.seating(stateWith([0, 2, 4, 5], 2)), { 2: 'BTN', 4: 'SB', 5: 'BB', 0: 'CO' }, '4 jugadores');
assert.deepEqual(T.seating(stateWith([1, 3, 5], 5)), { 5: 'BTN', 1: 'SB', 3: 'BB' }, '3 jugadores');
assert.deepEqual(T.seating(stateWith([0, 3], 3)), { 3: 'SB', 0: 'BB' }, 'heads-up: el botón es la SB');
assert.deepEqual(T.seating(stateWith([0, 3], 0)), { 0: 'SB', 3: 'BB' });
const moving = stateWith([0, 2, 5], 2);
T.moveButton(moving);
assert.equal(moving.button, 5, 'el botón salta a los asientos vacíos');
T.moveButton(moving);
assert.equal(moving.button, 0);

// 3. Stack efectivo
assert.equal(T.effectiveStack(12, [30, 8]), 12, 'el menor entre el tuyo y el mayor de detrás');
assert.equal(T.effectiveStack(12, [5, 8]), 8);
assert.equal(T.effectiveStack(12, []), 12);

// 4. Las fichas se conservan: 200 manos simuladas con resultados aleatorios en bb
let seed = 3;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const s = T.create(['gto', 'gto', 'roca', 'station', 'maniaco'], 10, rnd);
assert.equal(s.players.reduce((a, p) => a + p.chips, 0), 9000);
for (let hand = 1; hand <= 200 && !s.finished; hand++) {
  const { bb } = T.levelAt(hand, s.perLevel);
  const live = T.alive(s);
  const start = Object.fromEntries(s.players.map((p) => [p.id, p.chips]));
  const stacks = Object.fromEntries(s.players.map((p) => [p.id, p.chips / bb]));
  // Un bote: dos jugadores al azar se juegan hasta el menor de sus stacks
  const a = live[Math.floor(rnd() * live.length)], b = live.filter((p) => p !== a)[Math.floor(rnd() * (live.length - 1))];
  const risk = Math.min(stacks[a.id], stacks[b.id]) * (rnd() < 0.3 ? 1 : rnd());
  const [win, lose] = rnd() < 0.5 ? [a, b] : [b, a];
  stacks[win.id] += risk;
  stacks[lose.id] -= risk;
  T.settleChips(s, stacks, bb);
  assert.equal(s.players.reduce((x, p) => x + p.chips, 0), 9000, 'fichas totales en la mano ' + hand);
  T.eliminate(s, start);
  T.moveButton(s);
}
// Puestos: cada eliminado tiene un puesto distinto
const places = s.players.filter((p) => p.place).map((p) => p.place);
assert.equal(new Set(places).size, places.length, 'puestos sin repetir');

// 5. Dos eliminados en la misma mano: queda mejor quien empezó con más fichas
const e = T.create(['gto', 'gto', 'roca', 'station', 'maniaco'], 10, () => 0);
e.players[4].alive = false; e.players[4].place = 6;
e.players[1].chips = 0; e.players[2].chips = 0;
T.eliminate(e, { 1: 300, 2: 900 });
assert.equal(e.players[1].place, 5);
assert.equal(e.players[2].place, 4);
assert.equal(T.prize(1), 65);
assert.equal(T.prize(3), 0);
// 8. ICM (Malmuth-Harville)
{
  const close = (a, b, t = 1e-6) => Math.abs(a - b) < t;
  const [a, b] = T.icm([3, 1], [65, 35]);
  assert.ok(close(a, 57.5) && close(b, 42.5), 'heads-up 3:1 → 57,5 / 42,5');
  const eq = T.icm([1, 1, 1, 1], [50, 30, 20]);
  assert.ok(eq.every((x) => close(x, 25)), 'stacks iguales → mismo valor');
  const v = T.icm([5000, 3000, 2000], [50, 30, 20]);
  assert.ok(close(v.reduce((x, y) => x + y, 0), 100), 'se reparte todo el bote');
  assert.ok(v[0] < 50 && v[2] > 20, 'el líder vale menos que sus fichas y el corto más (ICM)');
  assert.equal(T.icm([2, 0, 1], [65, 35])[1], 0, 'un stack a 0 no cobra');
}

// 9. Torneo de 12: 2 mesas, otra mesa simulada, equilibrio, mesa final y puestos
{
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const profiles = Array(11).fill('gto');
  const s = T.create(profiles, 10, rnd, 'mtt12');
  assert.equal(s.players.length, 6); assert.equal(s.field.length, 6); assert.equal(T.totalAlive(s), 12);
  assert.equal(T.isFinalTable(s), false); assert.equal(T.paid(s), 3);
  assert.deepEqual(T.FORMATS.mtt12.prizes, [50, 30, 20]);
  const chips = () => T.alive(s).reduce((t, p) => t + p.chips, 0) + T.fieldAlive(s).reduce((t, p) => t + p.chips, 0);
  const total = chips();
  let final = false, hand = 1;
  const places = [];
  while (!s.finished && hand < 2000) {
    const level = T.levelAt(hand, 10);
    // Tu mesa: se simula también con el mismo modelo, moviendo fichas entre dos asientos vivos
    const A = T.alive(s);
    if (A.length >= 2) {
      const [x, y] = [A[Math.floor(rnd() * A.length)], A[Math.floor(rnd() * A.length)]];
      if (x !== y) { const amt = Math.min(x.chips, y.chips, Math.round(level.bb * (rnd() < 0.1 ? 1000 : 3))); x.chips -= amt; y.chips += amt; }
      const start = Object.fromEntries(s.players.map((p) => [p.id, p.chips + 1]));
      places.push(...T.eliminate(s, start).map((p) => p.place));
    }
    places.push(...T.simulateFieldHand(s, level, rnd).map((e) => e.place));
    const ev = T.balance(s, rnd);
    if (ev.some((e) => e.type === 'final')) { final = true; assert.equal(T.fieldAlive(s).length, 0); assert.ok(T.alive(s).length <= 6); }
    if (final) assert.deepEqual(T.balance(s, rnd), [], 'en la mesa final ya no se cambia a nadie de mesa');
    assert.ok(T.alive(s).length <= 6, 'nunca más de 6 en tu mesa');
    if (!final && T.fieldAlive(s).length) assert.ok(Math.abs(T.alive(s).length - T.fieldAlive(s).length) <= 1, 'mesas equilibradas');
    assert.equal(chips(), total, 'las fichas se conservan');
    hand++;
  }
  assert.ok(s.finished && final, 'se llega a la mesa final y se termina');
  const everyone = [...s.players.filter((p) => !p.empty), ...s.field, ...(s.busted || [])];
  assert.equal(new Set(everyone.map((p) => p.uid)).size, 12, 'nadie desaparece de la clasificación');
  assert.deepEqual([...places].sort((a, b) => a - b), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'puestos del 12.º al 2.º sin repetir');
  assert.equal(T.prize(1, 'mtt12'), 50); assert.equal(T.prize(4, 'mtt12'), 0); assert.equal(T.prize(2), 35);
}

console.log('✔ Torneo: niveles, posiciones de 6 a 2 jugadores, botón, stack efectivo, fichas conservadas y puestos; ICM; torneo de 12 con dos mesas, equilibrio y mesa final');
