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
    W, H, N, idx, xOf, yOf, isTable, catCanWalk, mouseCanWalk, catTiles, flatNeighbors,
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
// v4: el queso pesa. En las capturas reales, el 77% fue llevando queso y viendo al gato
// venir: con queso no podemos movernos el 22–36% de los turnos. Ahora el ratón:
//   6. mide qué tan seguido está "pesado" y calcula sus tiempos con esa velocidad;
//   7. suelta el queso si está pesado y el gato cerca (ese turno no podía moverse igual);
//   8. prefiere quesos cerca de un agujero (cargar es lo peligroso);
//   9. si el gato puede esprintar (vemos su stamina), el peligro empieza 1 casilla antes.

const CAT_MEMORY = 25; // turnos que confiamos en una posición vieja del gato
// Los dos valores siguientes salen de probar varias combinaciones en las 128 casas reales
// contra bots/greedy.js (ver README).
const AGE_PENALTY_MAX = 2; // como mucho, suponemos que el gato se acercó esto desde que lo vimos
const BELL_DOUBT = 0; // pasos que restamos si la posición del gato es una estimación por la campana
const CHEESE_DANGER = 4; // un queso con el gato a esta distancia o menos no es seguro
const FLEE_DISTANCE = 3; // si el gato puede estar a esta distancia o menos, huimos
const CAMP_TURNS = 3; // turnos con el gato en la puerta antes de irnos por el túnel
const CARRY_WEIGHT = 1.5; // al elegir queso, cada paso cargándolo cuenta como 1.5 pasos
const DROP_DISTANCE = 3; // estando pesados, soltamos el queso si el gato está a esta distancia o menos
const CAT_SPRINT_STAMINA = 4; // con al menos esta stamina suponemos que el gato puede esprintar
const RISK_LIMIT = 25; // si el camino más seguro cuesta esto más que el corto, no hay camino seguro

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createMouse(setup, g) {
  // Lo último que sabemos del gato: casilla, turno, si lo vimos (exact) o lo estimamos
  // por la campana, y si puede esprintar.
  let cat = null;
  let campedTurns = 0;

  // Qué tan seguido el queso no nos deja movernos. Empezamos suponiendo 25% (como si
  // ya hubiéramos visto 1 turno pesado de 4) y lo ajustamos con lo que pasa.
  let carryTurns = 4;
  let heavyTurns = 1;
  // Velocidad con queso: casillas por turno (1 = normal).
  const carrySpeed = () => 1 - heavyTurns / carryTurns;
  // Turnos que tardamos en recorrer `steps` casillas.
  const travelTime = (steps, carrying) => (carrying ? steps / carrySpeed() : steps);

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
  // (el gato no entra al agujero, pero puede atraparnos en la puerta). Con queso
  // tardamos más (travelTime). Devuelve el número de agujero y la ventaja en turnos.
  function safestHole(here, turn, carrying, except = -1) {
    const fromHere = g.distancesFrom(here);
    let best = -1;
    let bestAdvantage = -Infinity;
    let bestScore = -Infinity;
    g.holeTiles.forEach((hole, n) => {
      if (n === except || fromHere[hole] === -1) return;
      const advantage = Math.min(catDistance(g.entranceTiles[n], turn), 50) - travelTime(fromHere[hole], carrying);
      const score = advantage - fromHere[hole] * 0.01; // a igual ventaja, el más cercano
      if (score > bestScore) {
        best = n;
        bestAdvantage = advantage;
        bestScore = score;
      }
    });
    return { hole: best, advantage: bestAdvantage };
  }

  // El mejor queso: el que suma menos pasos (ir al queso + llevarlo al agujero más
  // cercano), entre los que no tienen al gato cerca.
  // (Antes pedíamos llegar al queso antes que el gato. Era demasiado estricto: el gato
  // no sabe dónde estamos y no corre al mismo queso; casi siempre había algún queso
  // "más cerca del gato" y el ratón se quedaba escondido.)
  function bestCheese(here, cheeseTiles, turn) {
    const fromHere = g.distancesFrom(here);
    const safe = safeCosts(here, false); // costo de llegar a cada casilla rodeando al gato
    let best = null;
    let bestCost = Infinity;
    for (const c of cheeseTiles) {
      const toCheese = fromHere[c];
      if (toCheese === -1) continue;
      if (catDistance(c, turn) <= CHEESE_DANGER) continue; // el gato está al lado del queso
      if (safe[c] - toCheese > RISK_LIMIT) continue; // no hay camino que no pase junto al gato
      const fromCheese = g.distancesFrom(c);
      const toHome = Math.min(...g.holeTiles.map((h) => (fromCheese[h] === -1 ? Infinity : fromCheese[h])));
      // La vuelta con queso es lenta y es cuando nos atrapan: pesa más.
      const cost = safe[c] + CARRY_WEIGHT * travelTime(toHome, true);
      if (cost < bestCost) {
        best = c;
        bestCost = cost;
      }
    }
    return best;
  }

  // ---------------------------------------------------- caminos seguros (Dijkstra)
  // v4.1: antes chooseMove miraba un solo paso adelante, con castigo si quedaba cerca
  // del gato. Con un gato quieto en el camino, TODOS los pasos útiles tenían castigo y
  // quedarse quieto ganaba: en partidas reales el ratón se congeló cientos de turnos.
  // Ahora planeamos el camino completo con Dijkstra: como BFS, pero cada casilla tiene
  // un costo (1 + extra si está cerca del gato), así el camino RODEA al gato.

  // Costo de pisar cada casilla este turno. `reach` = casillas que el gato avanza en un
  // turno (2 si puede esprintar).
  const tileCost = new Float64Array(g.N);
  function updateTileCosts(turn) {
    const reach = cat && cat.canSprint ? 2 : 1;
    for (let t = 0; t < g.N; t++) {
      const danger = g.holeAt[t] !== -1 ? Infinity : catDistance(t, turn); // en un agujero no nos toca
      tileCost[t] = 1 + (danger <= reach ? 50 : danger === reach + 1 ? 6 : danger === reach + 2 ? 1.5 : 0);
    }
  }

  // Cola de prioridad (montículo binario): guarda casillas con un costo y siempre saca la
  // más barata. Es lo que hace a Dijkstra eficiente.
  const heapTile = new Int32Array(g.N * 5);
  const heapCost = new Float64Array(g.N * 5);
  let heapSize = 0;
  function heapPush(t, c) {
    let i = heapSize++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapCost[parent] <= c) break;
      heapTile[i] = heapTile[parent];
      heapCost[i] = heapCost[parent];
      i = parent;
    }
    heapTile[i] = t;
    heapCost[i] = c;
  }
  function heapPop() {
    const top = heapTile[0];
    const t = heapTile[--heapSize];
    const c = heapCost[heapSize];
    let i = 0;
    while (true) {
      let child = 2 * i + 1;
      if (child >= heapSize) break;
      if (child + 1 < heapSize && heapCost[child + 1] < heapCost[child]) child++;
      if (heapCost[child] >= c) break;
      heapTile[i] = heapTile[child];
      heapCost[i] = heapCost[child];
      i = child;
    }
    heapTile[i] = t;
    heapCost[i] = c;
    return top;
  }

  // Dijkstra desde `source`.
  //   toGo = false: costo de ir DESDE source a cada casilla.
  //   toGo = true:  costo de ir desde cada casilla HASTA source (para elegir el paso).
  // En los dos casos se paga el costo de cada casilla que se pisa (no la de partida).
  function safeCosts(source, toGo) {
    const cost = new Float64Array(g.N).fill(Infinity);
    cost[source] = 0;
    heapSize = 0;
    heapPush(source, 0);
    while (heapSize > 0) {
      const c = heapCost[0];
      const u = heapPop();
      if (c > cost[u]) continue; // ya lo habíamos sacado más barato
      for (let k = u * 4; k < u * 4 + 4; k++) {
        const v = g.flatNeighbors[k];
        if (v === -1) continue;
        const next = c + (toGo ? tileCost[u] : tileCost[v]);
        if (next < cost[v]) {
          cost[v] = next;
          heapPush(v, next);
        }
      }
    }
    return cost;
  }

  // Elige el movimiento: el costo de cada opción es pisar esa casilla + lo que falta
  // por el camino seguro. Quedarse también "pisa" la casilla actual sin avanzar, así
  // que nunca le gana a seguir la mejor ruta: el ratón ya no se congela.
  function chooseMove(here, target) {
    const toGo = safeCosts(target, true);
    let bestMove = 'STAY';
    let bestCost = tileCost[here] + toGo[here];
    for (const [move, t] of g.neighbors[here]) {
      const cost = tileCost[t] + toGo[t];
      if (cost < bestCost) {
        bestMove = move;
        bestCost = cost;
      }
    }
    return { move: bestMove, toGo };
  }

  // Tiles de debug: el camino seguro elegido y, en rojo intenso (peso 1), dónde creemos
  // que está el gato.
  function debugTiles(here, toGo) {
    const tiles = [];
    let t = here;
    for (let step = 0; step < 30 && toGo[t] > 0; step++) {
      let next = -1;
      for (const [, n] of g.neighbors[t]) if (next === -1 || tileCost[n] + toGo[n] < tileCost[next] + toGo[next]) next = n;
      if (next === -1 || toGo[next] === Infinity) break;
      t = next;
      tiles.push([g.xOf(t), g.yOf(t), 0.6]);
    }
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
      const canSprint = obs.cat.stamina >= CAT_SPRINT_STAMINA;
      cat = { tile: g.idx(obs.cat.x, obs.cat.y), turn, exact: true, canSprint };
    } else if (obs.bell !== null) {
      const guess = guessFromBell(here, obs.bell, obs.visible);
      if (guess !== null) cat = { tile: guess, turn, exact: false, canSprint: true };
    }
    for (const e of obs.events) {
      // Si nos atraparon, el gato estaba donde nos atrapó.
      if (e.type === 'caught') cat = { tile: g.idx(e.x, e.y), turn: turn - 1, exact: true, canSprint: true };
    }
    const catNote = cat ? `gato ${cat.exact ? 'visto' : 'estimado'} en ${g.xOf(cat.tile)},${g.yOf(cat.tile)} hace ${turn - cat.turn}t` : 'gato: ni idea';

    // Medir el peso del queso: ¿cuántos de los turnos con queso estuvimos pesados?
    if (me.carrying) {
      carryTurns++;
      if (me.heavy) heavyTurns++;
    }
    updateTileCosts(turn);

    // 2. ¿Soltamos el queso? Solo cuando es gratis: estamos pesados este turno (no
    //    podíamos movernos igual) y el gato está cerca. El turno siguiente ya huimos livianos.
    //    (Probamos también soltarlo cuando el gato llega a nuestra puerta antes que
    //    nosotros: fue peor, porque perdíamos un turno de huida. Ver README.)
    if (me.carrying && me.inHole === null && me.heavy) {
      const near = catDistance(here, turn);
      if (near <= DROP_DISTANCE) {
        return { move: 'STAY', drop: true, debug: `suelto el queso: gato a ${near} y estoy pesado. ${catNote}` };
      }
    }

    const cheeseTiles = obs.cheese.map(([x, y]) => g.idx(x, y));

    // 3. Dentro de un agujero: ¿salimos, esperamos o nos vamos por el túnel?
    //    Salimos si hay un queso con camino seguro. Si no (gato en la puerta, o todos los
    //    caminos pasan junto a él), esperamos; y si sigue así CAMP_TURNS turnos, nos vamos
    //    por el túnel al agujero con la puerta más lejos del gato. (v4.1: antes solo
    //    mirábamos la puerta; un gato sentado a 4 pasos nos dejaba adentro 371 turnos.)
    let plan = null;
    if (me.inHole !== null) {
      const doorDanger = catDistance(g.entranceTiles[me.inHole], turn);
      plan = doorDanger <= FLEE_DISTANCE ? null : bestCheese(here, cheeseTiles, turn);
      if (plan === null) {
        campedTurns++;
        let other = -1;
        g.entranceTiles.forEach((door, n) => {
          if (n !== me.inHole && (other === -1 || catDistance(door, turn) > catDistance(g.entranceTiles[other], turn))) other = n;
        });
        if (campedTurns >= CAMP_TURNS && other !== -1 && catDistance(g.entranceTiles[other], turn) > doorDanger + 2) {
          campedTurns = 0;
          return { move: 'STAY', tunnel: other, debug: `no puedo salir seguro: túnel al agujero ${other}. ${catNote}` };
        }
        return { move: 'STAY', debug: `no puedo salir seguro (puerta a ${doorDanger} del gato), espero. ${catNote}` };
      }
      campedTurns = 0;
    }

    // 4. Elegir el objetivo.
    let target;
    let why;
    if (plan !== null) {
      target = plan;
      why = 'salgo al queso';
    } else if (me.carrying || catDistance(here, turn) <= FLEE_DISTANCE) {
      const { hole } = safestHole(here, turn, me.carrying);
      target = g.holeTiles[hole];
      why = me.carrying ? `llevo el queso al agujero ${hole}` : `¡huyo al agujero ${hole}!`;
    } else {
      target = bestCheese(here, cheeseTiles, turn);
      why = 'voy al queso';
      if (target === null) {
        // Ningún queso es seguro: esperamos en el agujero más seguro.
        target = g.holeTiles[safestHole(here, turn, false).hole];
        why = 'ningún queso es seguro: me escondo';
      }
    }

    // Ya estamos escondidos y el objetivo es escondernos: esperar.
    if (target === here) return { move: 'STAY', debug: `${why}. ${catNote}` };

    // 5. Movernos por el camino seguro.
    const { move, toGo } = chooseMove(here, target);
    return {
      move,
      debug: `${why} en ${g.xOf(target)},${g.yOf(target)}. ${catNote}`,
      debugTiles: debugTiles(here, toGo),
    };
  };
}

// ------------------------------------------------------------------- gato
// Fase 4: el gato lleva un "mapa de sospecha" (belief): para cada casilla, qué tan
// probable es que el ratón esté ahí. Cada turno:
//   1. el mapa se esparce (el ratón se movió como mucho 1 casilla);
//   2. lo que vemos u olemos sin ratón se borra;
//   3. las pistas lo concentran: verlo, un rastro fresco de olor, un evento.
// Con el mapa decide adónde ir y hacia dónde mirar. Si ve al ratón, lo persigue o le
// corta el camino al agujero, y esprinta cuando el sprint lo alcanza.
// También aprende los números ocultos de la casa: costo del sprint, alcance de la
// vista, radio del olfato y velocidad a la que se borra el olor.

const TUNNEL_LEAK = 0.05; // parte de la sospecha de un agujero que "viaja" a los otros cada turno
const TABLE_HIDE = 0.3; // una mesa vista de lejos puede esconder al ratón: borramos solo el 70%
const SCENT_TRUST = 0.3; // usamos el rastro de olor solo si su intensidad es al menos esta
const OUTSIDE_TRAIL = 0.05; // lo que queda de la sospecha lejos de un rastro fresco
const HOLE_WEIGHT = 0.5; // ir a esperar a la puerta de un agujero vale la mitad
const CHASE_SPRINT_DISTANCE = 4; // esprintamos para acercarnos si el ratón está a esta distancia o más
const DRIFT = 0.5; // parte de la sospecha que fluye hacia la meta del ratón (queso o agujero)

const DIR_LIST = ['N', 'E', 'S', 'W'];
const TURN_RIGHT = { N: 'E', E: 'S', S: 'W', W: 'N' };

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createCat(setup, g) {
  const N = g.N;
  let belief = new Float32Array(N);
  let spread = new Float32Array(N);
  // Al empezar, el ratón está en alguno de los agujeros.
  for (const h of g.holeTiles) belief[h] = 1 / g.holeTiles.length;

  // Lo que aprendemos de esta casa (empezamos con valores razonables).
  const learned = { sprintCost: 5, vision: 3, smellRadius: 0, scentDecay: 0.05, decaySamples: 0 };
  let prevScent = new Map(); // casilla -> intensidad del olor el turno anterior
  let prevStamina = null;
  let sprintedLast = false;
  // ¿El ratón lleva queso? Lo sabemos por los eventos (y cuando lo vemos).
  let mouseCarrying = false;
  const toHoles = g.bfs(g.holeTiles); // distancia de cada casilla al agujero más cercano

  // ---------------------------------------------------------- aprender números
  function learn(obs, here) {
    // Costo del sprint: cuánta stamina perdimos el turno que esprintamos.
    if (sprintedLast && prevStamina !== null && prevStamina > obs.you.stamina) {
      learned.sprintCost = prevStamina - obs.you.stamina;
    }
    prevStamina = obs.you.stamina;

    // Alcance de la vista: la casilla visible más lejana (en línea recta).
    const cx = g.xOf(here);
    const cy = g.yOf(here);
    for (const [x, y] of obs.visible) learned.vision = Math.max(learned.vision, Math.hypot(x - cx, y - cy));

    // Radio del olfato y velocidad del olor: comparamos cada casilla con el turno anterior.
    const nowScent = new Map();
    for (const [x, y, s] of obs.scent) {
      const t = g.idx(x, y);
      nowScent.set(t, s);
      learned.smellRadius = Math.max(learned.smellRadius, Math.abs(x - cx) + Math.abs(y - cy));
      const before = prevScent.get(t);
      if (before !== undefined && s < before && before - s < 0.5) {
        learned.decaySamples++;
        learned.scentDecay += (before - s - learned.scentDecay) / learned.decaySamples; // promedio
      }
    }
    prevScent = nowScent;
  }

  // ------------------------------------------------------ 1. esparcir el mapa
  // Cada casilla reparte su sospecha entre ella y sus vecinas. El ratón no camina al
  // azar: sin queso va hacia un queso, con queso hacia un agujero. Por eso una parte
  // (DRIFT) de la sospecha "fluye" hacia las vecinas que lo acercan a su meta
  // (`goalDist`: distancia de cada casilla a la meta más cercana). El resto se reparte parejo.
  // Un agujero además manda un poco a los otros agujeros (el ratón pudo tomar un túnel).
  function diffuse(goalDist) {
    spread.fill(0);
    const holes = g.holeTiles.length;
    for (let t = 0; t < N; t++) {
      let mass = belief[t];
      if (mass === 0) continue;
      if (g.holeAt[t] !== -1 && holes > 1) {
        const leak = mass * TUNNEL_LEAK;
        mass -= leak;
        for (const h of g.holeTiles) if (h !== t) spread[h] += leak / (holes - 1);
      }
      let count = 1;
      let downhill = 0; // vecinas que acercan a la meta
      for (let k = t * 4; k < t * 4 + 4; k++) {
        const j = g.flatNeighbors[k];
        if (j === -1) continue;
        count++;
        if (goalDist && goalDist[j] !== -1 && goalDist[j] < goalDist[t]) downhill++;
      }
      const drift = downhill > 0 ? mass * DRIFT : 0;
      const share = (mass - drift) / count;
      spread[t] += share;
      for (let k = t * 4; k < t * 4 + 4; k++) {
        const j = g.flatNeighbors[k];
        if (j === -1) continue;
        spread[j] += share;
        if (drift > 0 && goalDist[j] !== -1 && goalDist[j] < goalDist[t]) spread[j] += drift / downhill;
      }
    }
    [belief, spread] = [spread, belief]; // intercambiamos los arrays en vez de crear nuevos
  }

  let maxBelief = 1; // la sospecha más alta del mapa (se actualiza al normalizar)

  function onlyAt(t) {
    belief.fill(0);
    belief[t] = 1;
    maxBelief = 1;
  }

  // --------------------------------------- 2 y 3. usar lo que vemos y olemos
  function observe(obs, here) {
    // Eventos del turno anterior: dicen exactamente dónde está el ratón ahora.
    for (const e of obs.events) {
      if (e.type === 'caught') onlyAt(g.holeTiles[e.respawnHole]);
      else if (e.type === 'delivered') onlyAt(g.holeTiles[e.hole]);
      else if (e.type === 'pickup' || e.type === 'dropped') onlyAt(g.idx(e.x, e.y));
    }

    if (obs.mouse) {
      onlyAt(g.idx(obs.mouse.x, obs.mouse.y));
      return;
    }

    // Lo que vemos sin ratón: se borra. Bajo una mesa lejana podría esconderse.
    const cx = g.xOf(here);
    const cy = g.yOf(here);
    for (const [x, y] of obs.visible) {
      const t = g.idx(x, y);
      const near = Math.max(Math.abs(x - cx), Math.abs(y - cy)) <= 1;
      belief[t] *= g.isTable(t) && !near ? TABLE_HIDE : 0;
    }

    // Lo que olemos sin olor: si el ratón estuviera ahí, dejaría olor de intensidad 1.
    const r = learned.smellRadius;
    const smelled = new Set(obs.scent.map(([x, y]) => g.idx(x, y)));
    for (let y = Math.max(0, cy - r); y <= Math.min(g.H - 1, cy + r); y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(g.W - 1, cx + r); x++) {
        const t = g.idx(x, y);
        if (Math.abs(x - cx) + Math.abs(y - cy) <= r && !smelled.has(t) && g.holeAt[t] === -1) belief[t] = 0;
      }
    }

    // Rastro fresco: el olor más fuerte dice dónde estuvo el ratón hace `age` turnos,
    // así que ahora está a `age` pasos o menos de ahí.
    let fresh = null;
    for (const [x, y, s] of obs.scent) if (!fresh || s > fresh[2]) fresh = [x, y, s];
    if (fresh && fresh[2] >= SCENT_TRUST) {
      const age = (1 - fresh[2]) / Math.max(learned.scentDecay, 0.01);
      const fromTrail = g.distancesFrom(g.idx(fresh[0], fresh[1]));
      for (let t = 0; t < N; t++) {
        if (belief[t] > 0 && (fromTrail[t] === -1 || fromTrail[t] > age + 1)) belief[t] *= OUTSIDE_TRAIL;
      }
    }

    // Normalizar: que todo sume 1. Si nos quedamos sin sospechas (las pistas se
    // contradicen), volvemos a empezar: el ratón puede estar en cualquier lugar no visto.
    let total = 0;
    for (let t = 0; t < N; t++) total += belief[t];
    if (total < 1e-9) {
      const visible = new Set(obs.visible.map(([x, y]) => g.idx(x, y)));
      for (let t = 0; t < N; t++) belief[t] = g.mouseCanWalk(t) && !visible.has(t) ? 1 : 0;
      total = 0;
      for (let t = 0; t < N; t++) total += belief[t];
    }
    maxBelief = 0;
    for (let t = 0; t < N; t++) {
      belief[t] /= total;
      if (belief[t] > maxBelief) maxBelief = belief[t]; // para debugTiles, sin recorrer otra vez
    }
  }

  // ----------------------------------------------------------- decidir
  // ¿A qué agujero va a correr el ratón que nos ve? Al más cercano de los que alcanza
  // antes que nosotros (llega al agujero en m pasos y pasa por la puerta en m-1; nosotros
  // llegamos a la puerta en c: está a salvo si m <= c). Si no hay ninguno, al más cercano.
  function predictHole(here, mouseTile) {
    const fromMouse = g.distancesFrom(mouseTile);
    const fromCat = g.distancesFrom(here);
    let nearest = -1;
    let nearestSafe = -1;
    g.holeTiles.forEach((h, n) => {
      const m = fromMouse[h];
      if (m === -1) return;
      if (nearest === -1 || m < fromMouse[g.holeTiles[nearest]]) nearest = n;
      const safe = fromCat[g.entranceTiles[n]] === -1 || m <= fromCat[g.entranceTiles[n]];
      if (safe && (nearestSafe === -1 || m < fromMouse[g.holeTiles[nearestSafe]])) nearestSafe = n;
    });
    return nearestSafe !== -1 ? nearestSafe : nearest;
  }

  // Si vemos al ratón: NOS ADELANTAMOS. Seguirlo por detrás no funciona (los dos
  // avanzamos 1 casilla por turno). Predecimos su camino hasta su agujero y buscamos
  // la primera casilla del camino a la que llegamos antes que él, o en el mismo turno
  // (si terminamos en la misma casilla, lo atrapamos). Vamos ahí.
  function chaseTarget(here, mouseTile) {
    const hole = predictHole(here, mouseTile);
    if (hole === -1) return { target: mouseTile, why: 'lo persigo' };
    const holeTile = g.holeTiles[hole];
    const fromCat = g.distancesFrom(here);
    let t = mouseTile;
    for (let k = 1; t !== holeTile && k < 60; k++) {
      const d = g.stepToward(t, holeTile);
      if (d === null) break;
      t = g.idx(g.xOf(t) + DX[d], g.yOf(t) + DY[d]); // casilla donde estará el ratón en k turnos
      if (g.holeAt[t] !== -1) break; // dentro del agujero ya no lo alcanzamos
      if (fromCat[t] !== -1 && fromCat[t] <= k) {
        return { target: t, why: `me adelanto: lo espero en ${g.xOf(t)},${g.yOf(t)} (llega en ${k})` };
      }
    }
    return { target: mouseTile, why: 'lo persigo' };
  }

  // Si no lo vemos: la casilla con más sospecha, castigando la distancia.
  function searchTarget(here) {
    const fromCat = g.distancesFrom(here);
    let best = null;
    let bestScore = 0;
    for (let t = 0; t < N; t++) {
      if (belief[t] === 0) continue;
      const hole = g.holeAt[t];
      const goal = hole === -1 ? t : g.entranceTiles[hole];
      if (fromCat[goal] === -1) continue;
      const score = (belief[t] * (hole === -1 ? 1 : HOLE_WEIGHT)) / (fromCat[goal] + 4);
      if (score > bestScore) {
        best = goal;
        bestScore = score;
      }
    }
    return best;
  }

  // ¿Conviene esprintar hacia `move`? Hace falta stamina y que las dos casillas del
  // sprint sean caminables.
  //   - Ratón pegado (distancia 1): sí. El sprint pasa por su casilla y la siguiente,
  //     así que si huye en línea recta lo atrapamos igual.
  //   - Si no: solo si la segunda casilla nos acerca todavía más al objetivo.
  function shouldSprint(here, move, target, stamina) {
    if (stamina < learned.sprintCost) return false;
    const x2 = g.xOf(here) + 2 * DX[move];
    const y2 = g.yOf(here) + 2 * DY[move];
    if (x2 < 0 || y2 < 0 || x2 >= g.W || y2 >= g.H) return false;
    const one = g.idx(g.xOf(here) + DX[move], g.yOf(here) + DY[move]);
    const two = g.idx(x2, y2);
    if (!g.catCanWalk(one) || !g.catCanWalk(two)) return false;
    const toTarget = g.distancesFrom(target);
    if (toTarget[here] === 1) return true;
    return toTarget[two] !== -1 && toTarget[two] < toTarget[one];
  }

  // Hacia dónde mirar desde `from`: la dirección cuyo cono de visión cubre más sospecha.
  function bestLook(from, facing) {
    const fx = g.xOf(from);
    const fy = g.yOf(from);
    const R = Math.ceil(learned.vision);
    const sums = { N: 0, E: 0, S: 0, W: 0 };
    for (let y = Math.max(0, fy - R); y <= Math.min(g.H - 1, fy + R); y++) {
      for (let x = Math.max(0, fx - R); x <= Math.min(g.W - 1, fx + R); x++) {
        const p = belief[g.idx(x, y)];
        if (p === 0) continue;
        const dx = x - fx;
        const dy = y - fy;
        if (dx * dx + dy * dy > R * R) continue;
        if (-dy >= 1 && Math.abs(dx) <= -dy) sums.N += p;
        if (dy >= 1 && Math.abs(dx) <= dy) sums.S += p;
        if (dx >= 1 && Math.abs(dy) <= dx) sums.E += p;
        if (-dx >= 1 && Math.abs(dy) <= -dx) sums.W += p;
      }
    }
    let best = TURN_RIGHT[facing]; // si no hay nada que mirar, giramos para explorar
    let bestSum = 0;
    for (const d of DIR_LIST) {
      if (sums[d] > bestSum) {
        best = d;
        bestSum = sums[d];
      }
    }
    return best;
  }

  // Tiles de debug: las casillas más sospechosas (peso según la sospecha) y el objetivo.
  // (Antes buscaba el máximo recorriendo todo el mapa: el perfilador mostró que esto solo
  // se llevaba el 27% del tiempo del bot. Ahora el máximo viene de `observe`.)
  function debugTiles(target) {
    const tiles = [];
    const cut = maxBelief * 0.2;
    for (let t = 0; t < N && tiles.length < 60; t++) {
      if (belief[t] > cut) tiles.push([g.xOf(t), g.yOf(t), belief[t] / maxBelief]);
    }
    if (target !== null) tiles.push([g.xOf(target), g.yOf(target), 1]);
    return tiles;
  }

  /** @param {CatObservation} obs @returns {Action} */
  return function act(obs) {
    const here = g.idx(obs.you.x, obs.you.y);
    learn(obs, here);

    // ¿Adónde quiere ir el ratón? Con queso, a un agujero; sin queso, al queso más cercano.
    for (const e of obs.events) {
      if (e.type === 'pickup') mouseCarrying = true;
      if (e.type === 'delivered' || e.type === 'caught' || e.type === 'dropped') mouseCarrying = false;
    }
    if (obs.mouse) mouseCarrying = obs.mouse.carrying;
    const goalDist = mouseCarrying
      ? toHoles
      : obs.cheese.length ? g.bfs(obs.cheese.map(([x, y]) => g.idx(x, y))) : null;

    diffuse(goalDist);
    observe(obs, here);

    let target;
    let why;
    const mouseTile = obs.mouse ? g.idx(obs.mouse.x, obs.mouse.y) : null;
    if (obs.mouse) {
      ({ target, why } = chaseTarget(here, mouseTile));
    } else {
      target = searchTarget(here);
      why = 'busco donde más sospecho';
    }

    const move = target === null ? null : g.stepToward(here, target, g.catCanWalk);
    let sprint = false;
    if (move && obs.mouse) {
      // Esprintar si el objetivo está muy cerca (el sprint puede pasar por encima del
      // ratón) o lejos (para acercarnos rápido). A distancia 3 no: no llega y gasta stamina.
      // (Probamos "esprintar solo si al ratón le queda recorrido": fue peor. Ver README.)
      const d = g.dist(here, target);
      sprint = (d <= 2 || d >= CHASE_SPRINT_DISTANCE) && shouldSprint(here, move, target, obs.you.stamina);
    }
    sprintedLast = sprint;

    // Mirar: hacia el ratón si lo vemos; si no, hacia la zona más sospechosa.
    const after = move ? g.idx(g.xOf(here) + DX[move], g.yOf(here) + DY[move]) : here;
    const look = bestLook(after, move || obs.you.facing);

    const note = `${why}${target !== null ? ` (${g.xOf(target)},${g.yOf(target)})` : ''}` +
      ` | sprint cuesta ${learned.sprintCost}, veo ${learned.vision.toFixed(1)}, huelo ${learned.smellRadius}, olor -${learned.scentDecay.toFixed(3)}/t`;
    return { move: move || 'STAY', sprint, look, debug: note, debugTiles: debugTiles(target) };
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
