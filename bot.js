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
  // Es solo para ver la ruta en las repeticiones: dibujamos como mucho 30 casillas.
  function pathTiles(from, to, canWalk = mouseCanWalk) {
    const out = [];
    let i = from;
    for (let guard = 0; guard < 30 && i !== to; guard++) {
      const d = stepToward(i, to, canWalk);
      if (d === null) break;
      i = idx(xOf(i) + DX[d], yOf(i) + DY[d]);
      out.push([xOf(i), yOf(i), 0.6]);
    }
    return out;
  }

  // Todas las casillas donde puede pararse el gato (piso y mesas).
  const catTiles = [];
  for (let i = 0; i < N; i++) if (catCanWalk(i)) catTiles.push(i);

  return {
    W, H, N, idx, xOf, yOf, isTable, catCanWalk, mouseCanWalk, catTiles,
    holeAt, holeTiles, entranceTiles, neighbors, bfs, distancesFrom, dist, stepToward, nearest, pathTiles,
  };
}

// ------------------------------------------------------------------ ratón
// Fase 3: el ratón le tiene miedo al gato.
//   1. Recuerda dónde vio al gato por última vez; si no lo ve pero oye la campana,
//      estima dónde está.
//   2. Con eso calcula, para cada casilla, a cuántos pasos podría estar el gato.
//   3. Solo va por quesos a los que llega antes que el gato, y los lleva al agujero
//      más seguro.
//   4. En cada paso compara todas las opciones y evita las casillas cerca del gato.
//   5. Si el gato espera en la puerta de su agujero, se va por el túnel a otro.

const CAT_MEMORY = 25; // turnos que confiamos en una posición vieja del gato
// Los dos valores siguientes salen de probar varias combinaciones en las 128 casas reales
// contra bots/greedy.js (ver README).
const AGE_PENALTY_MAX = 2; // como mucho, suponemos que el gato se acercó esto desde que lo vimos
const BELL_DOUBT = 0; // pasos que restamos si la posición del gato es una estimación por la campana
const CHEESE_DANGER = 4; // un queso con el gato a esta distancia o menos no es seguro
const FLEE_DISTANCE = 3; // si el gato puede estar a esta distancia o menos, huimos
const CAMP_TURNS = 3; // turnos con el gato en la puerta antes de irnos por el túnel

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createMouse(setup, g) {
  // Lo último que sabemos del gato: casilla, turno, y si lo vimos (exact) o lo
  // estimamos por la campana.
  let cat = null;
  let campedTurns = 0;

  // ¿A cuántos pasos puede estar el gato de la casilla t? Si la información tiene
  // `age` turnos, el gato pudo acercarse, así que restamos algo (hasta AGE_PENALTY_MAX:
  // el gato no sabe dónde estamos y casi nunca viene derecho; restar `age` entero nos
  // dejaba escondidos un tercio de la partida). Si solo lo estimamos por la campana,
  // restamos BELL_DOUBT por la duda. Infinity = no sabemos nada.
  function catDistance(t, turn) {
    if (!cat) return Infinity;
    const age = turn - cat.turn;
    if (age > CAT_MEMORY) return Infinity;
    const d = g.distancesFrom(cat.tile)[t];
    if (d === -1) return Infinity;
    return Math.max(0, d - Math.min(age, AGE_PENALTY_MAX) - (cat.exact ? 0 : BELL_DOUBT));
  }

  // La campana dice "el gato está a unas X casillas en línea recta", sin dirección.
  // Candidatas: casillas del gato a esa distancia (±1.5) que NO estamos viendo (si la
  // viéramos, veríamos al gato). De ellas elegimos la más cercana a donde lo vimos
  // por última vez; si nunca lo vimos, la más cercana a nosotros (la más peligrosa).
  //
  // Es la función que más se ejecuta, así que está optimizada (el perfilador mostró que
  // se llevaba el 35% del tiempo):
  //   - solo recorre el cuadrado alrededor nuestro que puede contener el anillo;
  //   - compara distancias al cuadrado (sin raíz cuadrada);
  //   - marca las casillas visibles en un array que se reutiliza, con un número de
  //     "sello" distinto cada turno, en vez de crear un Set nuevo.
  const seen = new Int32Array(g.N);
  let stamp = 0;
  function guessFromBell(here, bell, visible) {
    stamp++;
    for (const [x, y] of visible) seen[g.idx(x, y)] = stamp;
    const mx = g.xOf(here);
    const my = g.yOf(here);
    const minSq = Math.max(0, bell - 1.5) ** 2;
    const maxSq = (bell + 1.5) ** 2;
    const r = Math.ceil(bell + 1.5);
    const from = cat ? g.distancesFrom(cat.tile) : g.distancesFrom(here);
    let best = null;
    for (let y = Math.max(0, my - r); y <= Math.min(g.H - 1, my + r); y++) {
      for (let x = Math.max(0, mx - r); x <= Math.min(g.W - 1, mx + r); x++) {
        const sq = (x - mx) ** 2 + (y - my) ** 2;
        if (sq < minSq || sq > maxSq) continue;
        const t = g.idx(x, y);
        if (!g.catCanWalk(t) || seen[t] === stamp || from[t] === -1) continue;
        if (best === null || from[t] < from[best]) best = t;
      }
    }
    return best;
  }

  // El agujero más seguro: el que nos da más ventaja sobre el gato en su entrada
  // (el gato no entra al agujero, pero puede atraparnos en la puerta).
  function safestHole(here, turn, except = -1) {
    const fromHere = g.distancesFrom(here);
    let best = -1;
    let bestScore = -Infinity;
    g.holeTiles.forEach((hole, n) => {
      if (n === except || fromHere[hole] === -1) return;
      const advantage = Math.min(catDistance(g.entranceTiles[n], turn), 50) - fromHere[hole];
      const score = advantage - fromHere[hole] * 0.01; // a igual ventaja, el más cercano
      if (score > bestScore) {
        best = n;
        bestScore = score;
      }
    });
    return best;
  }

  // El mejor queso: el que suma menos pasos (ir al queso + llevarlo al agujero más
  // cercano), entre los que no tienen al gato cerca.
  // (Antes pedíamos llegar al queso antes que el gato. Era demasiado estricto: el gato
  // no sabe dónde estamos y no corre al mismo queso; casi siempre había algún queso
  // "más cerca del gato" y el ratón se quedaba escondido.)
  function bestCheese(here, cheeseTiles, turn) {
    const fromHere = g.distancesFrom(here);
    let best = null;
    let bestCost = Infinity;
    for (const c of cheeseTiles) {
      const toCheese = fromHere[c];
      if (toCheese === -1) continue;
      if (catDistance(c, turn) <= CHEESE_DANGER) continue; // el gato está al lado del queso
      const fromCheese = g.distancesFrom(c);
      const toHome = Math.min(...g.holeTiles.map((h) => (fromCheese[h] === -1 ? Infinity : fromCheese[h])));
      if (toCheese + toHome < bestCost) {
        best = c;
        bestCost = toCheese + toHome;
      }
    }
    return best;
  }

  // Elige el movimiento: compara quedarse y los 4 vecinos. Cada opción tiene un costo:
  // pasos que le faltan para llegar al objetivo + castigo si queda cerca del gato.
  function chooseMove(here, target, turn) {
    const toTarget = g.distancesFrom(target);
    let bestMove = 'STAY';
    let bestCost = Infinity;
    for (const [move, t] of [['STAY', here], ...g.neighbors[here]]) {
      let cost = toTarget[t] === -1 ? 999 : toTarget[t];
      const inHole = g.holeAt[t] !== -1; // dentro de un agujero el gato no nos toca
      const danger = inHole ? Infinity : catDistance(t, turn);
      if (danger <= 1) cost += 100; // el gato llega en 1 paso: casi seguro nos atrapa
      else if (danger === 2) cost += 8; // con un sprint podría llegar
      else if (danger === 3) cost += 2;
      if (move === 'STAY' && t !== target) cost += 0.5; // a igual costo, mejor avanzar
      if (cost < bestCost) {
        bestMove = move;
        bestCost = cost;
      }
    }
    return bestMove;
  }

  // Tiles de debug: el camino elegido y, en rojo intenso (peso 1), dónde creemos que está el gato.
  function debugTiles(here, target) {
    const tiles = g.pathTiles(here, target);
    if (cat) tiles.push([g.xOf(cat.tile), g.yOf(cat.tile), 1]);
    return tiles;
  }

  /** @param {MouseObservation} obs @returns {Action} */
  return function act(obs) {
    const me = obs.you;
    const turn = obs.turn;
    if (me.tunneling) return { move: 'STAY', debug: `túnel al agujero ${me.tunneling.to}` };

    const here = g.idx(me.x, me.y);

    // 1. Actualizar lo que sabemos del gato.
    if (obs.cat) {
      cat = { tile: g.idx(obs.cat.x, obs.cat.y), turn, exact: true };
    } else if (obs.bell !== null) {
      const guess = guessFromBell(here, obs.bell, obs.visible);
      if (guess !== null) cat = { tile: guess, turn, exact: false };
    }
    for (const e of obs.events) {
      // Si nos atraparon, el gato estaba donde nos atrapó.
      if (e.type === 'caught') cat = { tile: g.idx(e.x, e.y), turn: turn - 1, exact: true };
    }
    const catNote = cat ? `gato ${cat.exact ? 'visto' : 'estimado'} en ${g.xOf(cat.tile)},${g.yOf(cat.tile)} hace ${turn - cat.turn}t` : 'gato: ni idea';

    // 2. Dentro de un agujero: ¿salimos, esperamos o nos vamos por el túnel?
    if (me.inHole !== null) {
      const doorDanger = catDistance(g.entranceTiles[me.inHole], turn);
      if (doorDanger <= FLEE_DISTANCE) {
        campedTurns++;
        const other = safestHole(here, turn, me.inHole);
        if (campedTurns >= CAMP_TURNS && other !== -1 && catDistance(g.entranceTiles[other], turn) > doorDanger + 3) {
          campedTurns = 0;
          return { move: 'STAY', tunnel: other, debug: `gato en la puerta: túnel al agujero ${other}. ${catNote}` };
        }
        return { move: 'STAY', debug: `gato en la puerta (${doorDanger} pasos), espero. ${catNote}` };
      }
      campedTurns = 0;
    }

    // 3. Elegir el objetivo.
    let target;
    let why;
    if (me.carrying || catDistance(here, turn) <= FLEE_DISTANCE) {
      const hole = safestHole(here, turn);
      target = g.holeTiles[hole];
      why = me.carrying ? `llevo el queso al agujero ${hole}` : `¡huyo al agujero ${hole}!`;
    } else {
      target = bestCheese(here, obs.cheese.map(([x, y]) => g.idx(x, y)), turn);
      why = 'voy al queso';
      if (target === null) {
        // Ningún queso es seguro: esperamos en el agujero más seguro.
        target = g.holeTiles[safestHole(here, turn)];
        why = 'ningún queso es seguro: me escondo';
      }
    }

    // Ya estamos escondidos y el objetivo es escondernos: esperar.
    if (target === here) return { move: 'STAY', debug: `${why}. ${catNote}` };

    // 4. Movernos con cuidado.
    return {
      move: chooseMove(here, target, turn),
      debug: `${why} en ${g.xOf(target)},${g.yOf(target)}. ${catNote}`,
      debugTiles: debugTiles(here, target),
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
