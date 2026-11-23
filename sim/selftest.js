// Pruebas del simulador: situaciones armadas a mano donde sabemos exactamente qué
// tiene que pasar según RULES.md. Si alguna falla, el simulador tiene un bug.
//
//   node sim/selftest.js

const { runLeg, RULES } = require('./engine');

// Bot "con guion": hace exactamente la lista de acciones que le damos, una por turno.
function scripted(name, plan) {
  return {
    name,
    file: `${name}.js`,
    code: `function createBot(setup) {
      const plan = ${JSON.stringify(plan)};
      return function act(obs) { return plan[obs.turn - 1] || 'STAY'; };
    }`,
  };
}

function makeMap(rows) {
  const holes = [];
  rows.forEach((row, y) =>
    [...row].forEach((t, x) => {
      if (t !== 'H') return;
      const entrance = [[0, -1], [0, 1], [1, 0], [-1, 0]]
        .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
        .find((p) => rows[p.y] && rows[p.y][p.x] === '.');
      holes.push({ x, y, entrance });
    }),
  );
  return { theme: 'test', width: rows[0].length, height: rows.length, rows, holes };
}

// Números fijos y sin azar (heavyChance 0, campana sin ruido) para que todo sea predecible.
const PARAMS = {
  catVision: 5, mouseVision: 4, tableSpot: 1, smellRadius: 2, scentLife: 10,
  bellRange: 8, bellLoudFactor: 1.5, bellNoise: 0, staminaMax: 20, sprintCost: 5,
  staminaRegen: 1, heavyChance: 0, tunnelSpeed: 3, cheeseCount: 0, cheeseRespawn: 5,
};

//   #########
//   #.......#     hole 0 en (3,2), entrada (3,1)
//   ###H##H##     hole 1 en (6,2), entrada (6,1)
const MAP = makeMap(['#########', '#.......#', '###H##H##']);

function play({ catPlan, mousePlan, start, turns = 12, params = {} }) {
  return runLeg({
    map: MAP,
    params: { ...PARAMS, ...params },
    rules: { ...RULES, maxTurns: turns },
    catBot: scripted('cat', catPlan),
    mouseBot: scripted('mouse', mousePlan),
    seed: 1,
    record: true,
    start,
  });
}

const eventsAt = (leg, turn) => leg.frames[turn - 1].events.map((e) => e.type);

const tests = {
  'cruce: gato y ratón intercambian casillas => captura'() {
    // T1: ratón sale a (3,1), gato va a (4,1). T2: se cruzan.
    const leg = play({ catPlan: ['W', 'W'], mousePlan: ['N', 'E'], start: { cat: [5, 1], mouseHole: 0, cheese: [] } });
    return eventsAt(leg, 2).includes('caught');
  },
  'sprint que pasa por encima del ratón => captura'() {
    // T1: ratón sale a (3,1), gato a (2,1). T2: gato esprinta (3,1)->(4,1), el ratón se queda.
    const leg = play({
      catPlan: ['E', { move: 'E', sprint: true }],
      mousePlan: ['N', 'STAY'],
      start: { cat: [1, 1], mouseHole: 0, cheese: [] },
    });
    return eventsAt(leg, 2).includes('caught') && leg.frames[1].cat.x === 4;
  },
  'sprint sin stamina suficiente => solo avanza 1'() {
    const leg = play({
      catPlan: [{ move: 'E', sprint: true }],
      mousePlan: [],
      start: { cat: [1, 1], mouseHole: 1, cheese: [] },
      params: { staminaMax: 3, sprintCost: 5 },
    });
    return leg.frames[0].cat.x === 2;
  },
  'recoger y entregar queso => ratón +3'() {
    // Sale a (3,1), va a (4,1) y toma el queso, vuelve y entra al agujero.
    const leg = play({ catPlan: [], mousePlan: ['N', 'E', 'W', 'S'], start: { cat: [7, 1], mouseHole: 0, cheese: [[4, 1]] } });
    return eventsAt(leg, 2).includes('pickup') && eventsAt(leg, 4).includes('delivered') && leg.score.mouse === 3;
  },
  'soltar queso: no se recoge hasta salir y volver a la casilla'() {
    const leg = play({
      catPlan: [],
      mousePlan: ['N', 'E', { move: 'STAY', drop: true }, 'STAY', 'E', 'W'],
      start: { cat: [7, 1], mouseHole: 0, cheese: [[4, 1]] },
    });
    return (
      eventsAt(leg, 3).includes('dropped') &&
      !leg.frames[3].mouse.carrying && // T4 se queda encima: no lo recoge
      eventsAt(leg, 6).includes('pickup') // T6 vuelve a la casilla: sí lo recoge
    );
  },
  'túnel: tarda ceil(distancia / velocidad) turnos y llega al otro agujero'() {
    // Distancia entre agujeros = 3, velocidad 3 => 1 turno de viaje.
    const leg = play({ catPlan: [], mousePlan: [{ move: 'STAY', tunnel: 1 }], start: { cat: [1, 1], mouseHole: 0, cheese: [] } });
    return leg.frames[0].mouse.tunneling !== null && leg.frames[1].mouse.inHole === 1;
  },
  'túnel con move distinto de STAY => se ignora (la regla pide move STAY)'() {
    const leg = play({ catPlan: [], mousePlan: [{ move: 'N', tunnel: 1 }], start: { cat: [1, 1], mouseHole: 0, cheese: [] } });
    return leg.frames[0].mouse.tunneling === null && leg.frames[0].mouse.y === 1;
  },
  'el gato no puede entrar a un agujero'() {
    const leg = play({ catPlan: ['S'], mousePlan: [], start: { cat: [3, 1], mouseHole: 1, cheese: [] } });
    return leg.frames[0].cat.y === 1;
  },
  'impuesto: ratón escondido 400 turnos => gato +26'() {
    const leg = play({ catPlan: [], mousePlan: [], start: { cat: [1, 1], mouseHole: 0, cheese: [] }, turns: 400 });
    return leg.score.cat === Math.floor(400 / RULES.hidingTaxEvery);
  },
};

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  let ok = false;
  try {
    ok = test();
  } catch (err) {
    console.log(`  ERROR en la prueba: ${err.message}`);
  }
  if (!ok) failed++;
  console.log(`${ok ? '✔' : '✘'} ${name}`);
}
console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
process.exit(failed ? 1 : 0);
