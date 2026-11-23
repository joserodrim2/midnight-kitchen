// Pruebas de las herramientas de bot.js (makeGrid). Cargamos bot.js en una caja de
// arena, como el servidor, y probamos sus funciones en mapas armados a mano y en las
// casas reales de logs/ (si existen).
//
//   node sim/bottest.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'bot.js'), 'utf8'), context);
const { makeGrid, createBot } = context;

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
  return { width: rows[0].length, height: rows.length, rows, holes };
}

//   #######
//   #..#..#      Para ir de (1,1) a (5,1) hay que rodear la pared del medio:
//   #..#..#      bajar hasta la fila 3, cruzar y volver a subir.
//   #.....#
//   ###H###      agujero en (3,4), entrada (3,3)
const SMALL = makeMap(['#######', '#..#..#', '#..#..#', '#.....#', '###H###']);

const tests = {
  'idx, xOf e yOf son inversos'() {
    const g = makeGrid(SMALL);
    const i = g.idx(5, 2);
    return i === 2 * 7 + 5 && g.xOf(i) === 5 && g.yOf(i) === 2;
  },
  'la distancia rodea las paredes'() {
    const g = makeGrid(SMALL);
    // (1,1) -> (1,3) -> (5,3) -> (5,1) = 2 + 4 + 2 = 8 pasos
    return g.dist(g.idx(1, 1), g.idx(5, 1)) === 8;
  },
  'a una pared no se puede llegar (-1)'() {
    const g = makeGrid(SMALL);
    return g.dist(g.idx(1, 1), g.idx(3, 1)) === -1;
  },
  'stepToward elige el camino corto (S, no E contra la pared)'() {
    const g = makeGrid(SMALL);
    return g.stepToward(g.idx(2, 1), g.idx(5, 1)) === 'S';
  },
  'stepToward devuelve null si ya llegamos'() {
    const g = makeGrid(SMALL);
    return g.stepToward(g.idx(2, 2), g.idx(2, 2)) === null;
  },
  'el ratón puede entrar al agujero; el gato no'() {
    const g = makeGrid(SMALL);
    const entrance = g.idx(3, 3);
    const hole = g.idx(3, 4);
    return g.stepToward(entrance, hole) === 'S' && g.stepToward(entrance, hole, g.catCanWalk) === null;
  },
  'nearest ignora destinos inalcanzables'() {
    const g = makeGrid(SMALL);
    const wall = g.idx(3, 1);
    const far = g.idx(5, 1);
    return g.nearest(g.idx(1, 1), [wall, far]) === far;
  },
  'pathTiles devuelve el camino completo'() {
    const g = makeGrid(SMALL);
    const path = g.pathTiles(g.idx(1, 1), g.idx(5, 1));
    const last = path[path.length - 1];
    return path.length === 8 && last[0] === 5 && last[1] === 1;
  },
  'createBot es rápido en una casa enorme (45x27)'() {
    const rows = [];
    for (let y = 0; y < 27; y++) rows.push(y === 0 || y === 26 ? '#'.repeat(45) : `#${'.'.repeat(43)}#`);
    rows[0] = `#H${'#'.repeat(43)}`;
    const t0 = Date.now();
    createBot({ role: 'mouse', map: makeMap(rows), rules: {} });
    const ms = Date.now() - t0;
    console.log(`    (createBot tardó ${ms} ms; el límite es 500)`);
    return ms < 150;
  },
};

// Casas reales: tomamos el mapa del encabezado de cada log y verificamos que createBot
// funcione rápido y que todas las entradas de agujeros estén conectadas entre sí.
const logsDir = path.join(root, 'logs');
if (fs.existsSync(logsDir)) {
  const houses = new Map();
  for (const f of fs.readdirSync(logsDir).filter((f) => f.endsWith('.jsonl'))) {
    const header = JSON.parse(fs.readFileSync(path.join(logsDir, f), 'utf8').split('\n')[0]);
    houses.set(header.house, header);
  }
  tests[`casas reales de logs/ (${houses.size}): createBot rápido y agujeros conectados`] = () => {
    let slowest = 0;
    for (const h of houses.values()) {
      const t0 = Date.now();
      createBot({ role: 'cat', map: h.map, rules: h.rules });
      slowest = Math.max(slowest, Date.now() - t0);
      const g = makeGrid(h.map);
      const e = g.entranceTiles;
      if (e.some((a) => e.some((b) => g.dist(a, b) === -1))) return false;
    }
    console.log(`    (la casa más lenta tardó ${slowest} ms)`);
    return slowest < 150;
  };
}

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
console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodas las pruebas del bot pasaron');
process.exit(failed ? 1 : 0);
