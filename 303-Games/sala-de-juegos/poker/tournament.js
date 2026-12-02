/* Torneos: niveles, posiciones, fichas, eliminaciones, premios e ICM. Sin DOM.
   Las manos se juegan en bb (ciega grande = 1). Este módulo convierte entre fichas y bb.
   Formatos:
   - 'sng6': Sit & Go de 6 en una mesa. Cobran 2 (65/35 %).
   - 'mtt12': 12 jugadores en 2 mesas de 6 y mesa final de 6. Cobran 3 (50/30/20 %).
     Tú juegas en una mesa (state.players, 6 asientos); la otra (state.field) se simula con un modelo
     rápido de fichas, una mano por cada mano tuya. Las mesas se equilibran y, con 6 vivos, se forma
     la mesa final. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PokerTournament = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const START_CHIPS = 1500;
  const SEATS = 6;
  // [ciega pequeña, ciega grande, ante por jugador]. Desde el nivel 4, ante = 1/8 de la ciega grande.
  const LEVELS = [
    [10, 20, 0], [15, 30, 0], [25, 50, 0], [50, 100, 12], [75, 150, 19], [100, 200, 25],
    [150, 300, 38], [200, 400, 50], [300, 600, 75], [400, 800, 100], [600, 1200, 150], [800, 1600, 200],
  ];
  const FORMATS = {
    sng6: { entrants: 6, prizes: [65, 35], name: 'Sit & Go de 6' },
    mtt12: { entrants: 12, prizes: [50, 30, 20], name: '12 jugadores · 2 mesas + mesa final' }
  };
  const formatOf = (state) => FORMATS[(state && state.format) || 'sng6'];

  // Nivel de una mano (la mano 1 es la primera). A partir del 12, cada nivel multiplica por 1,5.
  function levelAt(hand, perLevel = 10) {
    const index = Math.floor(Math.max(0, hand - 1) / perLevel);
    if (index < LEVELS.length) {
      const [sb, bb, ante] = LEVELS[index];
      return { level: index + 1, sb, bb, ante };
    }
    let bb = LEVELS[LEVELS.length - 1][1];
    for (let i = LEVELS.length; i <= index; i++) bb = Math.round((bb * 1.5) / 100) * 100;
    return { level: index + 1, sb: bb / 2, bb, ante: Math.round(bb / 8) };
  }

  // Posiciones según los jugadores que quedan: se quitan primero UTG, luego HJ y luego CO
  function positions(count) {
    const table = {
      6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
      5: ['HJ', 'CO', 'BTN', 'SB', 'BB'],
      4: ['CO', 'BTN', 'SB', 'BB'],
      3: ['BTN', 'SB', 'BB'],
      2: ['SB', 'BB'],
    };
    if (!table[count]) throw new Error('Número de jugadores no válido: ' + count);
    return table[count];
  }

  /* profiles: perfiles de los rivales (5 en 'sng6', 11 en 'mtt12'). */
  function create(profiles, perLevel = 10, random = Math.random, format = 'sng6') {
    const seat = (id) => ({ id, uid: id, name: id === 0 ? 'Tú' : 'Rival ' + id, chips: START_CHIPS, alive: true, place: null, profile: id === 0 ? null : profiles[id - 1] });
    const state = {
      format,
      hand: 1,
      perLevel,
      button: Math.floor(random() * SEATS),
      players: Array.from({ length: SEATS }, (_, id) => seat(id)),
      field: [],
      fieldButton: 0,
      finished: false,
      decisions: [],
    };
    if (format === 'mtt12') {
      for (let uid = SEATS; uid < 12; uid++) state.field.push({ uid, name: 'Rival ' + uid, chips: START_CHIPS, alive: true, place: null, profile: profiles[uid - 1] });
    }
    return state;
  }

  const alive = (state) => state.players.filter((p) => p.alive);
  const fieldAlive = (state) => (state.field || []).filter((p) => p.alive);
  // Jugadores vivos en todo el torneo (tu mesa + la otra)
  const totalAlive = (state) => alive(state).length + fieldAlive(state).length;
  // Mesa final: todos los vivos están en tu mesa (en el Sit & Go, siempre)
  const isFinalTable = (state) => fieldAlive(state).length === 0;
  const paid = (state) => formatOf(state).prizes.length;

  // Siguiente asiento vivo en el sentido de las agujas del reloj
  function nextAlive(state, from) {
    for (let k = 1; k <= SEATS; k++) {
      const id = (from + k) % SEATS;
      if (state.players[id].alive) return id;
    }
    return from;
  }

  /* Posición de cada asiento vivo para la mano actual: { asiento: 'BTN' }.
     Con 3 o más: BTN, SB y BB detrás del botón, y el resto en orden desde UTG.
     En heads-up el botón es la SB y el otro jugador la BB. */
  function seating(state) {
    const count = alive(state).length;
    const order = []; // asientos vivos empezando por el de después del botón
    let id = state.button;
    for (let k = 0; k < count; k++) { id = nextAlive(state, id); order.push(id); }
    const map = {};
    if (count === 2) {
      map[state.button] = 'SB';
      map[order[0] === state.button ? order[1] : order[0]] = 'BB';
      return map;
    }
    // order termina en el botón: [SB, BB, ...resto, BTN]
    map[order[0]] = 'SB';
    map[order[1]] = 'BB';
    map[state.button] = 'BTN';
    const early = positions(count).filter((p) => !['BTN', 'SB', 'BB'].includes(p));
    order.slice(2, count - 1).forEach((seat, i) => { map[seat] = early[i]; });
    return map;
  }

  // El botón pasa al siguiente asiento vivo
  function moveButton(state) {
    state.button = nextAlive(state, state.button);
  }

  /* Stack efectivo: el menor entre tu stack y el mayor de los que quedan por hablar.
     Si nadie queda por hablar, tu propio stack. */
  function effectiveStack(hero, behind) {
    if (!behind.length) return hero;
    return Math.min(hero, Math.max(...behind));
  }

  /* Convierte los stacks finales de la mano (en bb) a fichas, conservando el total exacto:
     el redondeo sobrante se ajusta en el stack más grande. */
  function settleChips(state, finalStacksBb, bb) {
    const before = state.players.reduce((s, p) => s + p.chips, 0);
    state.players.forEach((p) => {
      if (p.alive) p.chips = Math.max(0, Math.round(finalStacksBb[p.id] * bb));
    });
    const after = state.players.reduce((s, p) => s + p.chips, 0);
    if (after !== before) {
      const biggest = state.players.filter((p) => p.alive).sort((a, b) => b.chips - a.chips)[0];
      biggest.chips += before - after;
    }
  }

  /* Elimina a quien se ha quedado sin fichas y le asigna su puesto.
     Si caen dos en la misma mano, queda mejor quien empezó la mano con más fichas. */
  function eliminate(state, startChips) {
    const out = state.players.filter((p) => p.alive && p.chips <= 0);
    out.sort((a, b) => (startChips[a.id] || 0) - (startChips[b.id] || 0));
    assignPlaces(state, out);
    return out;
  }
  // Puestos en todo el torneo: el que cae ocupa el puesto igual a los vivos que quedaban
  function assignPlaces(state, out) {
    let remaining = totalAlive(state);
    for (const p of out) {
      p.alive = false;
      p.place = remaining;
      remaining--;
    }
    if (totalAlive(state) === 1) {
      const winner = alive(state)[0] || fieldAlive(state)[0];
      winner.place = 1;
      state.finished = true;
    }
  }

  // Premio de un puesto en % del bote de premios
  const prize = (place, format = 'sng6') => FORMATS[format].prizes[place - 1] || 0;

  /* ---------- La otra mesa (solo 'mtt12') ----------
     Una mano simulada por cada mano tuya: antes y ciegas rotan; uno abre o empuja (empuja más
     cuanto menos bb tiene) y a veces alguien entra; los all-in se resuelven 50/50. No es póker
     jugado: sirve para que la otra mesa pierda jugadores a un ritmo creíble y cambien los stacks. */
  function simulateFieldHand(state, level, random = Math.random) {
    const F = fieldAlive(state);
    if (F.length < 2) return [];
    const n = F.length, bb = level.bb;
    const btn = state.fieldButton % n, sbI = n === 2 ? btn : (btn + 1) % n, bbI = n === 2 ? (btn + 1) % n : (btn + 2) % n;
    const start = Object.fromEntries(F.map((p) => [p.uid, p.chips]));
    const put = F.map(() => 0);
    const pay = (i, amount) => { const a = Math.min(amount, F[i].chips); F[i].chips -= a; put[i] += a; return a; };
    F.forEach((_, i) => pay(i, level.ante));
    pay(sbI, level.sb); pay(bbI, bb);
    const potNow = () => put.reduce((a, b) => a + b, 0);
    const give = (i, amount) => { F[i].chips += amount; };
    // Todo-in entre dos: cada uno pone hasta el menor stack total; el ganador se lleva el bote
    const allIn = (a, b) => {
      const total = (i) => F[i].chips + put[i];
      const cap = Math.min(total(a), total(b));
      pay(a, cap - put[a]); pay(b, cap - put[b]);
      give(random() < 0.5 ? a : b, potNow());
    };
    const others = (i) => F.map((_, k) => k).filter((k) => k !== i && F[k].chips > 0);
    const raiser = Math.floor(random() * n);
    const rBb = (F[raiser].chips + put[raiser]) / bb;
    const r = random();
    if (F[raiser].chips <= 0) give(bbI, potNow());
    else if (rBb <= 12 && r < 0.6) {
      // Empuja: alguien paga el 30 % de las veces
      const callers = others(raiser);
      if (callers.length && random() < 0.3) allIn(raiser, callers[Math.floor(random() * callers.length)]);
      else give(raiser, potNow());
    } else if (r < 0.7) {
      pay(raiser, Math.max(0, 2.2 * bb - put[raiser]));
      const callers = others(raiser);
      const caller = callers.length && random() < 0.45 ? callers[Math.floor(random() * callers.length)] : null;
      if (caller == null) give(raiser, potNow());
      else if (random() < 0.2) allIn(raiser, caller);
      else {
        pay(caller, Math.max(0, put[raiser] - put[caller]));
        // Postflop: uno apuesta ~60 % del bote y el otro paga o foldea
        const bettor = random() < 0.5 ? raiser : caller, other = bettor === raiser ? caller : raiser;
        const bet = Math.round(potNow() * 0.6);
        pay(bettor, bet);
        if (random() < 0.5) { pay(other, bet); give(random() < 0.5 ? bettor : other, potNow()); }
        else give(bettor, potNow());
      }
    } else give(bbI, potNow());
    state.fieldButton = (btn + 1) % n;
    const out = F.filter((p) => p.chips <= 0).sort((a, b) => start[a.uid] - start[b.uid]);
    assignPlaces(state, out);
    return out.map((p) => ({ type: 'out', name: p.name, place: p.place }));
  }

  /* Equilibra las mesas y forma la mesa final (solo 'mtt12'). Devuelve los movimientos. */
  function balance(state, random = Math.random) {
    // Ya en la mesa final (la otra mesa está vacía) no hay nada que equilibrar
    if (state.format !== 'mtt12' || state.finished || !fieldAlive(state).length) return [];
    const events = [];
    const emptySeats = () => state.players.filter((p) => !p.alive).map((p) => p.id);
    const sitDown = (fp) => {
      const free = emptySeats();
      const id = free[Math.floor(random() * free.length)];
      // El eliminado que ocupaba el asiento pasa a la lista de eliminados (para la clasificación)
      const old = state.players[id];
      if (old && !old.empty && old.place) (state.busted = state.busted || []).push(old);
      state.players[id] = { id, uid: fp.uid, name: fp.name, chips: fp.chips, alive: true, place: null, profile: fp.profile };
      state.field = state.field.filter((x) => x !== fp);
      events.push({ type: 'arrive', name: fp.name });
    };
    if (fieldAlive(state).length && totalAlive(state) <= SEATS) {
      for (const fp of fieldAlive(state)) sitDown(fp);
      events.push({ type: 'final' });
      return events;
    }
    while (fieldAlive(state).length - alive(state).length >= 2) {
      const F = fieldAlive(state);
      sitDown(F[Math.floor(random() * F.length)]);
    }
    while (alive(state).length - fieldAlive(state).length >= 2) {
      const movable = alive(state).filter((p) => p.id !== 0);
      const p = movable[Math.floor(random() * movable.length)];
      state.field.push({ uid: p.uid, name: p.name, chips: p.chips, alive: true, place: null, profile: p.profile });
      state.players[p.id] = { id: p.id, uid: null, name: '', chips: 0, alive: false, place: null, profile: null, empty: true };
      events.push({ type: 'leave', name: p.name });
    }
    return events;
  }

  /* ---------- ICM (Malmuth-Harville) ----------
     Valor de cada stack en % del bote de premios: la probabilidad de acabar 1.º es proporcional a
     las fichas; la de acabar 2.º, la de que otro gane y tú seas el mayor del resto, etc. */
  function icm(stacks, prizes) {
    const n = stacks.length, out = new Array(n).fill(0);
    const places = Math.min(prizes.length, n);
    function walk(left, prob, place) {
      if (place >= places || prob === 0) return;
      const total = left.reduce((t, i) => t + stacks[i], 0);
      if (total <= 0) return;
      for (const i of left) {
        if (stacks[i] <= 0) continue;
        const p = prob * stacks[i] / total;
        out[i] += p * prizes[place];
        walk(left.filter((k) => k !== i), p, place + 1);
      }
    }
    walk(stacks.map((_, i) => i), 1, 0);
    return out;
  }

  return { START_CHIPS, LEVELS, FORMATS, formatOf, levelAt, positions, create, alive, fieldAlive, totalAlive, isFinalTable, paid,
    seating, moveButton, effectiveStack, settleChips, eliminate, prize, simulateFieldHand, balance, icm };
});
