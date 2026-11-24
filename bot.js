// Midnight Kitchen: bot de joserodrim2.
//
// Un solo archivo, JavaScript puro, sin imports. createBot(setup) se llama una vez
// por pierna con el rol ('cat' o 'mouse') y devuelve act(obs), que se llama en cada
// turno y devuelve la acción. Lo que se guarda dentro de createBot sobrevive entre
// turnos de la misma pierna.
//
// Partes del archivo:
//   1. types   tipos en JSDoc (vienen del starter, para el autocompletado del editor)
//   2. grilla  herramientas compartidas: casillas, vecinos, distancias (BFS), caminos
//   3. ratón   createMouse
//   4. gato    createCat
//   5. bot     createBot, que elige el rol

// ------------------------------------------------------------------ types
// JSDoc, so your editor can autocomplete. The Rules page has the same shapes
// written out in full, which is easier to read. Each type is defined before
// anything uses it, so you can read this from top to bottom.

/** x is the column, y is the row. (0, 0) is the top-left corner. N is y - 1, S is y + 1, E is x + 1, W is x - 1. */
/** @typedef {'N' | 'S' | 'E' | 'W'} Dir */
/** @typedef {[x: number, y: number]} Tile */

// ---- setup: what createBot receives

/**
 * A mouse hole. Its position in map.holes is the hole number used by `tunnel` and `inHole`.
 * @typedef {Object} Hole
 * @property {number} x
 * @property {number} y
 * @property {{ x: number, y: number }} entrance   the one floor tile next to the hole, the only way in or out
 */

/**
 * @typedef {Object} GameMap
 * @property {number} width
 * @property {number} height
 * @property {string[]} rows    '#' wall, '.' floor, 'T' table, 'H' mouse hole. The tile at (x, y) is rows[y][x].
 * @property {Hole[]} holes
 */

/**
 * The only numbers your bot is told.
 * @typedef {Object} PublicRules
 * @property {number} maxTurns         turns in a game
 * @property {number} catchPoints      points for a catch
 * @property {number} cheesePoints     points for a delivery
 * @property {number} hidingTaxEvery   turns in holes or tunnels per point for the cat
 * @property {number} botTimeMs        per act call
 * @property {number} gameTimeMs       all act calls of one game together
 * @property {number} initTimeMs       for createBot
 * @property {number} debugMaxChars
 * @property {number} debugMaxTiles
 */

/**
 * @typedef {Object} Setup
 * @property {'cat' | 'mouse'} role
 * @property {GameMap} map
 * @property {PublicRules} rules
 */

// ---- events: what happened on the previous turn

/**
 * Every event has a `type`. Both bots get the same events.
 * @typedef {{ type: 'caught', x: number, y: number, respawnHole: number }
 *         | { type: 'pickup', x: number, y: number }
 *         | { type: 'dropped', x: number, y: number }
 *         | { type: 'delivered', hole: number }
 *         | { type: 'cheeseSpawned' }
 *         | { type: 'hidingTax' }} GameEvent
 */

// ---- cat observation: what act receives when you are the cat

/** @typedef {[x: number, y: number, strength: number]} ScentTile   strength 0..1, 1 = the mouse was just here */

/**
 * @typedef {Object} CatObservation
 * @property {number} turn                  1 on the first turn, maxTurns on the last
 * @property {number} maxTurns
 * @property {'cat'} role
 * @property {{ cat: number, mouse: number }} score
 * @property {{ x: number, y: number, facing: Dir, stamina: number }} you   you start facing N with full stamina
 * @property {{ x: number, y: number, carrying: boolean } | null} mouse      null unless you can see it
 * @property {Tile[]} visible               every tile you can see this turn
 * @property {ScentTile[]} scent            nearby tiles that smell of mouse
 * @property {Tile[]} cheese                every cheese on the floor, seen or not
 * @property {GameEvent[]} events
 */

// ---- mouse observation: what act receives when you are the mouse

/**
 * @typedef {Object} MouseSelf
 * @property {number} x
 * @property {number} y
 * @property {boolean} carrying
 * @property {number | null} inHole                          hole number, or null when you are not in a hole
 * @property {{ to: number, turnsLeft: number } | null} tunneling
 * @property {boolean} heavy                                 true = a move this turn does nothing (only when carrying)
 */

/**
 * @typedef {Object} MouseObservation
 * @property {number} turn
 * @property {number} maxTurns
 * @property {'mouse'} role
 * @property {{ cat: number, mouse: number }} score
 * @property {MouseSelf} you
 * @property {{ x: number, y: number, facing: Dir, stamina: number } | null} cat   null unless you can see it
 * @property {number | null} bell           rough straight-line distance to the cat in tiles, one decimal; null when it is too far to hear or you are in a tunnel
 * @property {boolean} bellLoud             true when the cat sprinted last turn and you heard it
 * @property {Tile[]} visible               empty while you are in a tunnel
 * @property {Tile[]} cheese                every cheese on the floor, seen or not
 * @property {GameEvent[]} events
 */

// ---- action: what act returns

/**
 * The object form of an action. Every field except `move` is optional.
 * @typedef {Object} ActionObject
 * @property {Dir | 'STAY'} move
 * @property {boolean} [sprint]      cat: move 2 tiles; without enough stamina you move 1
 * @property {Dir} [look]            cat: face this way (works with any move)
 * @property {number} [tunnel]       mouse, inside a hole: travel to this hole number
 * @property {boolean} [drop]        mouse, carrying, not in a hole: put the cheese down (uses your turn)
 * @property {string} [debug]        shown in your replay next to this turn (up to debugMaxChars)
 * @property {Array<[x: number, y: number, weight: number]>} [debugTiles]   drawn on the board (up to debugMaxTiles)
 */

/**
 * A plain string ('N', 'S', 'E', 'W' or 'STAY') or an ActionObject. Anything else counts as STAY.
 * @typedef {Dir | 'STAY' | ActionObject} Action
 */

// ----------------------------------------------------------------- grilla
// Cada casilla tiene un número único: i = y * W + x. Es más simple y rápido trabajar
// con un solo número que con pares [x, y]: sirve directo como posición en un array.
// Para volver: x = i % W, y = Math.floor(i / W).

const DIRS = ['N', 'S', 'E', 'W'];
const DX = { N: 0, S: 0, E: 1, W: -1 };
const DY = { N: -1, S: 1, E: 0, W: 0 };

/** @param {GameMap} map */
function makeGrid(map) {
  const W = map.width;
  const H = map.height;
  const N = W * H; // cantidad total de casillas
  const tiles = map.rows.join(''); // tiles[i] es el carácter de la casilla i

  const idx = (x, y) => y * W + x;
  const xOf = (i) => i % W;
  const yOf = (i) => Math.floor(i / W);
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

  const isTable = (i) => tiles[i] === 'T';
  const catCanWalk = (i) => tiles[i] === '.' || tiles[i] === 'T'; // el gato no entra a agujeros
  const mouseCanWalk = (i) => tiles[i] !== '#';

  // Número de agujero de cada casilla (-1 si no es agujero), y las listas de casillas
  // de agujeros y de entradas, en el mismo orden que map.holes.
  const holeAt = new Int16Array(N).fill(-1);
  map.holes.forEach((h, n) => (holeAt[idx(h.x, h.y)] = n));
  const holeTiles = map.holes.map((h) => idx(h.x, h.y));
  const entranceTiles = map.holes.map((h) => idx(h.entrance.x, h.entrance.y));

  // Vecinos de cada casilla: lista de [dirección, casilla]. Se calcula una sola vez.
  // Usamos las reglas del ratón (incluye agujeros); el gato filtra con catCanWalk.
  const neighbors = [];
  for (let i = 0; i < N; i++) {
    const list = [];
    if (mouseCanWalk(i)) {
      for (const d of DIRS) {
        const nx = xOf(i) + DX[d];
        const ny = yOf(i) + DY[d];
        if (inside(nx, ny) && mouseCanWalk(idx(nx, ny))) list.push([d, idx(nx, ny)]);
      }
    }
    neighbors.push(list);
  }

  // Los mismos vecinos en un formato más rápido: un array plano de números, 4 lugares
  // por casilla (N, S, E, W), con -1 donde no hay paso. El servidor ejecuta los bots
  // unas 200 veces más lento que una compu normal, así que el BFS tiene que ser liviano.
  const flatNeighbors = new Int32Array(N * 4).fill(-1);
  neighbors.forEach((list, i) => list.forEach(([, j], k) => (flatNeighbors[i * 4 + k] = j)));
  const queue = new Int32Array(N);

  // BFS: distancia en pasos desde una o varias casillas de inicio a todas las demás.
  // -1 = no se puede llegar. Funciona como agua que se expande de a una casilla.
  // Sirve para el gato y para el ratón: un agujero tiene una sola entrada, así que
  // nunca es un atajo, y el camino más corto entre dos casillas de piso es el mismo
  // para los dos animales.
  function bfs(starts) {
    const dist = new Int16Array(N).fill(-1);
    let tail = 0;
    for (const s of starts) {
      dist[s] = 0;
      queue[tail++] = s;
    }
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const j = flatNeighbors[k];
        if (j !== -1 && dist[j] === -1) {
          dist[j] = dist[i] + 1;
          queue[tail++] = j;
        }
      }
    }
    return dist;
  }

  // Distancias "a pedido": la primera vez que necesitamos las distancias desde una
  // casilla hacemos un BFS y lo guardamos (cache) para las veces siguientes.
  // (La v1 calculaba la tabla completa en createBot y en las casas grandes el servidor
  // cortaba por pasarse de 500 ms. Ver README.)
  const cache = new Map();
  function distancesFrom(a) {
    let d = cache.get(a);
    if (!d) {
      d = bfs([a]);
      cache.set(a, d);
    }
    return d;
  }
  // La distancia de a hasta b es la misma que de b hasta a: usamos la que ya esté guardada.
  const dist = (a, b) => (cache.has(b) ? cache.get(b)[a] : distancesFrom(a)[b]);

  // Primera dirección del camino más corto de `from` a `to`: el vecino que queda
  // más cerca del destino. null si ya llegamos o si no hay camino.
  function stepToward(from, to, canWalk = mouseCanWalk) {
    const toTarget = distancesFrom(to); // un solo BFS, desde el destino
    let best = null;
    let bestDist = toTarget[from];
    for (const [d, j] of neighbors[from]) {
      if (!canWalk(j)) continue;
      if (toTarget[j] !== -1 && toTarget[j] < bestDist) {
        best = d;
        bestDist = toTarget[j];
      }
    }
    return best;
  }

  // De una lista de casillas, la más cercana a `from` (o null si ninguna es alcanzable).
  function nearest(from, targets) {
    const fromHere = distancesFrom(from); // un solo BFS, desde donde estamos
    let best = null;
    for (const t of targets) {
      if (fromHere[t] !== -1 && (best === null || fromHere[t] < fromHere[best])) best = t;
    }
    return best;
  }

  // Las casillas del camino de `from` a `to`, en formato debugTiles: [x, y, peso].
  function pathTiles(from, to, canWalk = mouseCanWalk) {
    const out = [];
    let i = from;
    for (let guard = 0; guard < N && i !== to; guard++) {
      const d = stepToward(i, to, canWalk);
      if (d === null) break;
      i = idx(xOf(i) + DX[d], yOf(i) + DY[d]);
      out.push([xOf(i), yOf(i), 0.6]);
    }
    return out;
  }

  return {
    W, H, N, idx, xOf, yOf, isTable, catCanWalk, mouseCanWalk,
    holeAt, holeTiles, entranceTiles, neighbors, bfs, dist, stepToward, nearest, pathTiles,
  };
}

// ------------------------------------------------------------------ ratón
// Versión básica (Fase 2): va al queso más cercano y lo lleva al agujero más cercano.
// Todavía no le tiene miedo al gato. Eso llega en la Fase 3.

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createMouse(setup, g) {
  /** @param {MouseObservation} obs @returns {Action} */
  return function act(obs) {
    const me = obs.you;
    if (me.tunneling) return { move: 'STAY', debug: 'en el túnel' };

    const here = g.idx(me.x, me.y);
    let target;
    let why;
    if (me.carrying) {
      target = g.nearest(here, g.holeTiles);
      why = 'llevo el queso al agujero';
    } else {
      target = g.nearest(here, obs.cheese.map(([x, y]) => g.idx(x, y)));
      why = 'voy al queso';
    }
    if (target === null) return { move: 'STAY', debug: 'no hay objetivo' };

    return {
      move: g.stepToward(here, target) || 'STAY',
      debug: `${why} en ${g.xOf(target)},${g.yOf(target)} (${g.dist(here, target)} pasos)`,
      debugTiles: g.pathTiles(here, target),
    };
  };
}

// ------------------------------------------------------------------- gato
// Versión básica (Fase 2): si ve al ratón, va hacia él; si no, espera junto al queso
// más cercano y gira para mirar alrededor. La versión de verdad llega en la Fase 4.

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createCat(setup, g) {
  const turnRight = { N: 'E', E: 'S', S: 'W', W: 'N' };

  /** @param {CatObservation} obs @returns {Action} */
  return function act(obs) {
    const here = g.idx(obs.you.x, obs.you.y);

    if (obs.mouse) {
      const target = g.idx(obs.mouse.x, obs.mouse.y);
      return {
        move: g.stepToward(here, target, g.catCanWalk) || 'STAY',
        debug: `veo al ratón en ${obs.mouse.x},${obs.mouse.y}: voy`,
        debugTiles: g.pathTiles(here, target, g.catCanWalk),
      };
    }

    const cheese = g.nearest(here, obs.cheese.map(([x, y]) => g.idx(x, y)));
    if (cheese !== null && cheese !== here) {
      return {
        move: g.stepToward(here, cheese, g.catCanWalk) || 'STAY',
        debug: `voy a vigilar el queso en ${g.xOf(cheese)},${g.yOf(cheese)}`,
        debugTiles: g.pathTiles(here, cheese, g.catCanWalk),
      };
    }
    return { move: 'STAY', look: turnRight[obs.you.facing], debug: 'vigilo: giro para mirar' };
  };
}

// -------------------------------------------------------------------- bot

/**
 * @param {Setup} setup
 * @returns {(obs: CatObservation | MouseObservation) => Action}
 */
function createBot(setup) {
  const t0 = Date.now();
  const grid = makeGrid(setup.map);
  const act = setup.role === 'cat' ? createCat(setup, grid) : createMouse(setup, grid);
  const initMs = Date.now() - t0;
  let totalMs = 0;

  // Envolvemos act para medir cuánto tarda cada turno EN EL SERVIDOR y anotarlo en el
  // debug. Así las repeticiones de meow.tel nos dicen si nos acercamos a los límites
  // (50 ms por turno, 5000 ms por partida, 500 ms para createBot).
  return function timedAct(obs) {
    const start = Date.now();
    const action = act(obs);
    const ms = Date.now() - start;
    totalMs += ms;
    if (action && typeof action === 'object') {
      const timing = ` [${ms}ms, total ${totalMs}ms, init ${initMs}ms]`;
      action.debug = ((action.debug || '') + timing).slice(-setup.rules.debugMaxChars);
    }
    return action;
  };
}
