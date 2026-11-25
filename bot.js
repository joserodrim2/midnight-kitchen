// Midnight Kitchen: bot de joserodrim2. Versión v5.1.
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

// v5: el ratón ya no adivina UNA casilla para el gato. En los logs reales ese estimado por la
// campana se equivocaba 5 casillas en promedio (13 o más en 1 de cada 10 turnos), y el ratón
// caminaba directo hacia gatos quietos. Ahora lleva un MAPA de dónde puede estar el gato
// (como el mapa de sospecha de nuestro gato, pero al revés):
//   10. cada turno el mapa se esparce: el gato camina 1 casilla (2 si esprintó: bellLoud);
//   11. lo que vemos sin gato se borra;
//   12. la campana dice a qué distancia está, más o menos: pesa más el anillo de esa distancia.
//       Si NO suena, el gato está lejos (en los logs reales suena el 97% de las veces si el
//       gato está a 8 o menos);
//   13. la "distancia al gato" de una casilla es a cuántos pasos está el CAT_CONFIDENCE (20%)
//       del mapa. Si el mapa está muy repartido (no sabemos bien dónde está), ninguna casilla
//       tiene tanto gato cerca y el ratón no se asusta de más.

const CAT_MEMORY = 25; // turnos sin ver ni oír al gato antes de olvidar el mapa
const BELL_SILENT = 8; // si la campana no suena, el gato está a más de esto (en línea recta)
const BELL_SPREAD = 0.25; // error de la campana, como parte de la distancia que dice
const CAT_CONFIDENCE = 0.2; // "el gato está a k pasos" = el 20% del mapa está a k pasos o menos
const NEAR_STEPS = 8; // hasta acá medimos con el mapa; más lejos, desde la zona más probable
const CAT_SOURCES = 15; // medimos desde las 15 casillas más probables (el servidor es lento; con 30 no mejoraba)
// Un queso con el gato a esta distancia o menos no es seguro. v5: bajó de 4 a 3 (nos
// arriesgamos un poco más): con el mapa del gato la distancia es más confiable, y en el
// simulador sumó en casi todos los rivales (ver README).
const CHEESE_DANGER = 3;
const FLEE_DISTANCE = 3; // si el gato puede estar a esta distancia o menos, huimos
const CAMP_TURNS = 3; // turnos con el gato en la puerta antes de irnos por el túnel
const CARRY_WEIGHT = 1.5; // al elegir queso, cada paso cargándolo cuenta como 1.5 pasos
const DROP_DISTANCE = 3; // estando pesados, soltamos el queso si el gato está a esta distancia o menos
const CAT_SPRINT_STAMINA = 4; // con al menos esta stamina suponemos que el gato puede esprintar
const RISK_LIMIT = 25; // si el camino más seguro cuesta esto más que el corto, no hay camino seguro

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createMouse(setup, g) {
  let campedTurns = 0;

  // Qué tan seguido el queso no nos deja movernos. Empezamos suponiendo 25% (como si
  // ya hubiéramos visto 1 turno pesado de 4) y lo ajustamos con lo que pasa.
  let carryTurns = 4;
  let heavyTurns = 1;
  // Velocidad con queso: casillas por turno (1 = normal).
  const carrySpeed = () => 1 - heavyTurns / carryTurns;
  // Turnos que tardamos en recorrer `steps` casillas.
  const travelTime = (steps, carrying) => (carrying ? steps / carrySpeed() : steps);

  // ------------------------------------------------- v5: mapa del gato
  let catMap = new Float32Array(g.N); // qué tan probable es que el gato esté en cada casilla (suma 1)
  let catSpread = new Float32Array(g.N); // auxiliar para esparcir
  let catKnown = false; // ¿tenemos alguna idea de dónde está?
  let catHeard = 0; // turno de la última vez que lo vimos u oímos
  let catUpdated = 0; // turno de la última vez que actualizamos el mapa
  let catSeen = null; // la última vez que lo VIMOS: { tile, turn }
  let canSprint = true; // ¿le alcanza la stamina para esprintar? (si no lo vemos, suponemos que sí)
  let catMode = -1; // la casilla más probable (para el debug)
  const catDist = new Float64Array(g.N).fill(Infinity); // "distancia al gato" de cada casilla

  // Vecinos por donde camina el gato (sin agujeros).
  const catNeighbors = new Int32Array(g.N * 4).fill(-1);
  for (let t = 0; t < g.N; t++) {
    if (!g.catCanWalk(t)) continue;
    for (let k = t * 4; k < t * 4 + 4; k++) {
      const j = g.flatNeighbors[k];
      if (j !== -1 && g.catCanWalk(j)) catNeighbors[k] = j;
    }
  }

  function catOnlyAt(t) {
    catMap.fill(0);
    catMap[t] = 1;
    catKnown = true;
  }

  // 10. El gato pudo moverse: cada casilla reparte su probabilidad entre ella y sus vecinas.
  function spreadCat() {
    catSpread.fill(0);
    for (let t = 0; t < g.N; t++) {
      const m = catMap[t];
      if (m === 0) continue;
      let count = 1;
      for (let k = t * 4; k < t * 4 + 4; k++) if (catNeighbors[k] !== -1) count++;
      const share = m / count;
      catSpread[t] += share;
      for (let k = t * 4; k < t * 4 + 4; k++) if (catNeighbors[k] !== -1) catSpread[catNeighbors[k]] += share;
    }
    [catMap, catSpread] = [catSpread, catMap];
  }

  function updateCat(obs, here, turn) {
    for (const e of obs.events) {
      // Si nos atraparon, el gato estaba donde nos atrapó (hace un turno).
      if (e.type === 'caught') {
        catOnlyAt(g.idx(e.x, e.y));
        catHeard = turn;
      }
    }
    if (obs.cat) {
      catOnlyAt(g.idx(obs.cat.x, obs.cat.y));
      catSeen = { tile: g.idx(obs.cat.x, obs.cat.y), turn };
      catHeard = turn;
      catUpdated = turn;
      canSprint = obs.cat.stamina >= CAT_SPRINT_STAMINA;
      measureCat();
      return;
    }
    canSprint = true;
    if (obs.bell !== null) catHeard = turn;
    if (!catKnown) {
      if (obs.bell === null) return; // ni lo vemos ni lo oímos: está lejos y no sabemos dónde
      for (const t of g.catTiles) catMap[t] = 1; // primera noticia: cualquier casilla
      catKnown = true;
    } else {
      // Un paso por cada turno que pasó (en el túnel no actualizamos) y otro si esprintó.
      const steps = Math.min(turn - catUpdated, 6) + (obs.bellLoud ? 1 : 0);
      for (let i = 0; i < steps; i++) spreadCat();
    }
    catUpdated = turn;
    if (turn - catHeard > CAT_MEMORY) {
      catKnown = false; // hace mucho que no sabemos nada: olvidamos el mapa
      catDist.fill(Infinity);
      catMode = -1;
      return;
    }

    // 11. Lo que vemos, sin gato: el gato no está ahí.
    for (const [x, y] of obs.visible) catMap[g.idx(x, y)] = 0;

    // 12. La campana.
    const mx = g.xOf(here);
    const my = g.yOf(here);
    const sigma = obs.bell === null ? 0 : BELL_SPREAD * obs.bell + 0.75;
    let total = 0;
    for (const t of g.catTiles) {
      if (catMap[t] === 0) continue;
      const r = Math.hypot(g.xOf(t) - mx, g.yOf(t) - my);
      if (obs.bell !== null) {
        const z = (r - obs.bell) / sigma;
        catMap[t] *= Math.exp(-0.5 * z * z);
      } else if (r <= BELL_SILENT) {
        catMap[t] *= 0.05; // si estuviera tan cerca, casi seguro la oiríamos
      }
      total += catMap[t];
    }
    if (total < 1e-12) {
      // Las pistas se contradicen: empezamos de nuevo solo con la campana.
      if (obs.bell === null) {
        catKnown = false;
        catDist.fill(Infinity);
        catMode = -1;
        return;
      }
      const seen = new Set(obs.visible.map(([x, y]) => g.idx(x, y)));
      for (const t of g.catTiles) {
        if (seen.has(t)) continue;
        const z = (Math.hypot(g.xOf(t) - mx, g.yOf(t) - my) - obs.bell) / sigma;
        catMap[t] = Math.exp(-0.5 * z * z);
        total += catMap[t];
      }
    }
    for (let t = 0; t < g.N; t++) catMap[t] /= total;
    measureCat();
  }

  // 13. Para cada casilla, a cuántos pasos está el CAT_CONFIDENCE del mapa. Hacemos un BFS
  // corto (hasta NEAR_STEPS) desde las CAT_SOURCES casillas más probables y sumamos su
  // probabilidad según la distancia. Más lejos de NEAR_STEPS, medimos desde la casilla más
  // probable (ahí ya no importa tanto la precisión).
  const near = new Float32Array(g.N * (NEAR_STEPS + 1)); // near[t * (NEAR_STEPS + 1) + d]
  const depth = new Int16Array(g.N);
  const stampOf = new Int32Array(g.N);
  const queue = new Int32Array(g.N);
  let stamp = 0;
  function measureCat() {
    near.fill(0);
    const sources = [];
    for (const t of g.catTiles) {
      if (catMap[t] === 0) continue;
      if (sources.length < CAT_SOURCES) sources.push(t);
      else if (catMap[t] > catMap[sources[CAT_SOURCES - 1]]) sources[CAT_SOURCES - 1] = t;
      else continue;
      // mantener la lista ordenada de mayor a menor (es corta)
      for (let i = sources.length - 1; i > 0 && catMap[sources[i]] > catMap[sources[i - 1]]; i--) {
        [sources[i], sources[i - 1]] = [sources[i - 1], sources[i]];
      }
    }
    catMode = sources.length ? sources[0] : -1;
    for (const s of sources) {
      const m = catMap[s];
      stamp++;
      stampOf[s] = stamp;
      depth[s] = 0;
      let tail = 0;
      queue[tail++] = s;
      for (let head = 0; head < tail; head++) {
        const t = queue[head];
        near[t * (NEAR_STEPS + 1) + depth[t]] += m;
        if (depth[t] === NEAR_STEPS) continue;
        for (let k = t * 4; k < t * 4 + 4; k++) {
          const j = g.flatNeighbors[k]; // el ratón puede estar en casillas donde el gato no (agujeros)
          if (j === -1 || stampOf[j] === stamp) continue;
          stampOf[j] = stamp;
          depth[j] = depth[t] + 1;
          queue[tail++] = j;
        }
      }
    }
    const far = catMode === -1 ? null : g.distancesFrom(catMode);
    for (let t = 0; t < g.N; t++) {
      let acc = 0;
      let d = 0;
      for (; d <= NEAR_STEPS; d++) {
        acc += near[t * (NEAR_STEPS + 1) + d];
        if (acc >= CAT_CONFIDENCE) break;
      }
      if (d <= NEAR_STEPS) catDist[t] = d;
      else catDist[t] = far === null || far[t] === -1 ? Infinity : Math.max(NEAR_STEPS + 1, far[t]);
    }
  }

  // ¿A cuántos pasos puede estar el gato de la casilla t? Infinity = lejos o no sabemos nada.
  const catDistance = (t) => catDist[t];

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
      const advantage = Math.min(catDistance(g.entranceTiles[n]), 50) - travelTime(fromHere[hole], carrying);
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
      if (catDistance(c) <= CHEESE_DANGER) continue; // el gato está al lado del queso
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
    const reach = canSprint ? 2 : 1;
    for (let t = 0; t < g.N; t++) {
      const danger = g.holeAt[t] !== -1 ? Infinity : catDistance(t); // en un agujero no nos toca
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
    if (catMode !== -1) tiles.push([g.xOf(catMode), g.yOf(catMode), 1]);
    return tiles;
  }

  /** @param {MouseObservation} obs @returns {Action} */
  return function act(obs) {
    const me = obs.you;
    const turn = obs.turn;
    if (me.tunneling) return { move: 'STAY', debug: `túnel al agujero ${me.tunneling.to}` };

    const here = g.idx(me.x, me.y);

    // 1. Actualizar el mapa del gato.
    updateCat(obs, here, turn);
    let catNote = 'gato: ni idea';
    if (catSeen && catSeen.turn === turn) catNote = `gato visto en ${g.xOf(catSeen.tile)},${g.yOf(catSeen.tile)}`;
    else if (catMode !== -1) catNote = `gato probable en ${g.xOf(catMode)},${g.yOf(catMode)} (a ${catDist[here]} de mí)`;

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
      const near = catDistance(here);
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
      const doorDanger = catDistance(g.entranceTiles[me.inHole]);
      plan = doorDanger <= FLEE_DISTANCE ? null : bestCheese(here, cheeseTiles, turn);
      if (plan === null) {
        campedTurns++;
        let other = -1;
        g.entranceTiles.forEach((door, n) => {
          if (n !== me.inHole && (other === -1 || catDistance(door) > catDistance(g.entranceTiles[other]))) other = n;
        });
        if (campedTurns >= CAMP_TURNS && other !== -1 && catDistance(g.entranceTiles[other]) > doorDanger + 2) {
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
    } else if (me.carrying || catDistance(here) <= FLEE_DISTANCE) {
      const { hole } = safestHole(here, turn, me.carrying);
      target = hole === -1 ? here : g.holeTiles[hole]; // v5: sin agujero alcanzable no nos rompemos
      why = me.carrying ? `llevo el queso al agujero ${hole}` : `¡huyo al agujero ${hole}!`;
    } else {
      target = bestCheese(here, cheeseTiles, turn);
      why = 'voy al queso';
      if (target === null) {
        // Ningún queso es seguro: esperamos en el agujero más seguro.
        const { hole } = safestHole(here, turn, false);
        target = hole === -1 ? here : g.holeTiles[hole];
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

const TABLE_HIDE = 0.3; // una mesa vista de lejos puede esconder al ratón: borramos solo el 70%
const SCENT_TRUST = 0.3; // usamos el rastro de olor solo si su intensidad es al menos esta
const OUTSIDE_TRAIL = 0.05; // lo que queda de la sospecha lejos de un rastro fresco
const HOLE_WEIGHT = 0.5; // ir a esperar a la puerta de un agujero vale la mitad
const DRIFT = 0.5; // parte de la sospecha que fluye hacia la meta del ratón (queso o agujero)

// v5.1: números medidos en los logs reales (436 logs, 25/11). Ver README.
// Túneles: todos los agujeros se conectan con todos. En 1154 viajes reales, un viaje tarda
// unos TUNNEL_BASE + TUNNEL_PER_TILE × distancia turnos (10 casillas ≈ 4 turnos, 30 ≈ 9).
const TUNNEL_BASE = 1.8;
const TUNNEL_PER_TILE = 0.24;
// El 33% de las veces que un ratón entra a un agujero, se va por un túnel. Es el punto de
// partida: durante la partida lo ajustamos a lo que hace ESTE ratón (ver learnTunnels).
const TUNNEL_PRIOR = 0.33;
const TUNNEL_PRIOR_WEIGHT = 6; // cuántas observaciones "vale" el dato de los logs
// Acecho: al salir de un agujero, el 76% de los ratones va al queso más cercano a ese
// agujero. Si no tenemos pistas frescas, lo esperamos ahí: a AMBUSH_DISTANCE pasos del
// queso, del lado contrario a su agujero (en 212 emboscadas reales que terminaron en
// captura, 131 fueron de ese lado), quietos, mirando el queso y recuperando stamina.
const HUNT_TURNS = 6; // con una pista de hace menos turnos que esto, cazamos; si no, acechamos
const AMBUSH_DISTANCE = 4;
const AMBUSH_STICKY = 1.5; // cambiamos de queso solo si el otro es esto más probable
// Stamina: el 81% de las capturas reales usó 1 o 2 sprints en los últimos 3 turnos, y el
// gato atrapa el 38–41% de las persecuciones si empieza con 2 o más sprints disponibles
// (24% si no). Por eso guardamos RESERVE_SPRINTS para el remate.
const RESERVE_SPRINTS = 2;
const POUNCE_DISTANCE = 3; // a esta distancia del ratón o menos, rematamos: se usa la reserva
const TRAVEL_SPRINT_DISTANCE = 6; // sin ver al ratón, esprintamos solo para ir lejos...
const TRAVEL_KEEP = 0.6; // ...y si después del sprint nos queda al menos el 60% de la stamina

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
  let lastClue = 0; // v5.1: turno de la última pista buena del ratón
  let maxStamina = 0; // v5.1: la stamina con la que empezamos (la máxima)
  const toHoles = g.bfs(g.holeTiles); // distancia de cada casilla al agujero más cercano

  // v5.1: túneles con tiempo de viaje. travel[a][b] = turnos para ir del agujero a al b.
  // La sospecha que entra a un túnel no está en el mapa mientras viaja: la guardamos en
  // `transit` (un "calendario" circular) y aparece en el agujero de destino al llegar.
  const holeCount = g.holeTiles.length;
  const travel = g.holeTiles.map((a) => g.holeTiles.map((b) =>
    Math.max(1, Math.round(TUNNEL_BASE + TUNNEL_PER_TILE * (Math.abs(g.xOf(a) - g.xOf(b)) + Math.abs(g.yOf(a) - g.yOf(b)))))));
  const RING = Math.max(1, ...travel.flat()) + 1;
  const transit = new Float32Array(RING * holeCount); // transit[(turno % RING) * holeCount + b]
  let clock = 0;
  const transitMass = () => transit.reduce((a, b) => a + b, 0);

  // v5.1: ¿qué tan seguido usa túneles ESTE ratón? Empezamos con lo de los logs (33%) y
  // lo ajustamos: cuando sabemos en qué agujero estaba (entregó o lo atrapamos) y después
  // agarra un queso, miramos si ese queso queda más cerca de OTRO agujero (= salió por otro).
  let knownHole = -1; // agujero donde sabemos que está, desde el último evento
  let tunnelSeen = 0;
  let tunnelChecks = 0;
  const tunnelRate = () => (tunnelSeen + TUNNEL_PRIOR * TUNNEL_PRIOR_WEIGHT) / (tunnelChecks + TUNNEL_PRIOR_WEIGHT);
  function learnTunnels(obs) {
    for (const e of obs.events) {
      if (e.type === 'delivered') knownHole = e.hole;
      else if (e.type === 'caught') knownHole = e.respawnHole;
      else if (e.type === 'pickup' && knownHole !== -1) {
        const fromCheese = g.distancesFrom(g.idx(e.x, e.y));
        let nearest = 0;
        g.holeTiles.forEach((h, n) => { if (fromCheese[h] < fromCheese[g.holeTiles[nearest]]) nearest = n; });
        tunnelChecks++;
        if (nearest !== knownHole) tunnelSeen++;
        knownHole = -1;
      }
    }
    if (obs.mouse) knownHole = -1; // lo vimos afuera: ya no sabemos de qué agujero vino
  }
  // Parte de la sospecha de un agujero que entra al túnel cada turno. El esparcido manda la
  // mitad del resto a la puerta, así que por visita: share / (share + (1 - share) / 2) = rate.
  const tunnelShare = () => { const r = tunnelRate(); return r / (2 - r); };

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
  // v5.1: un agujero manda una parte (tunnelShare) al túnel, hacia los otros agujeros por
  // igual (en los logs el destino es casi al azar), y llega después de travel[a][b] turnos.
  function diffuse(goalDist) {
    spread.fill(0);
    clock++;
    const share = holeCount > 1 ? tunnelShare() : 0;
    // Llegadas de este turno: aparecen en su agujero.
    const slot = (clock % RING) * holeCount;
    for (let b = 0; b < holeCount; b++) {
      spread[g.holeTiles[b]] += transit[slot + b];
      transit[slot + b] = 0;
    }
    for (let t = 0; t < N; t++) {
      let mass = belief[t];
      if (mass === 0) continue;
      const a = g.holeAt[t];
      if (a !== -1 && share > 0) {
        const leak = mass * share;
        mass -= leak;
        for (let b = 0; b < holeCount; b++) {
          if (b !== a) transit[((clock + travel[a][b]) % RING) * holeCount + b] += leak / (holeCount - 1);
        }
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
      const even = (mass - drift) / count;
      spread[t] += even;
      for (let k = t * 4; k < t * 4 + 4; k++) {
        const j = g.flatNeighbors[k];
        if (j === -1) continue;
        spread[j] += even;
        if (drift > 0 && goalDist[j] !== -1 && goalDist[j] < goalDist[t]) spread[j] += drift / downhill;
      }
    }
    [belief, spread] = [spread, belief]; // intercambiamos los arrays en vez de crear nuevos
  }

  let maxBelief = 1; // la sospecha más alta del mapa (se actualiza al normalizar)

  function onlyAt(t) {
    belief.fill(0);
    transit.fill(0); // sabemos dónde está: no está viajando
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
    // v5.1: lo que está viajando por los túneles también cuenta.
    let total = transitMass();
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
    for (let i = 0; i < transit.length; i++) transit[i] /= total;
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

  // v5.1: ACECHO. ¿A qué queso va a ir el ratón? Cada parte del mapa de sospecha "vota" por
  // un queso, con su probabilidad como peso:
  //   - en el piso: por el queso más cercano a esa casilla;
  //   - en un agujero: por el queso más cercano a ese agujero (en los logs, el 76% de las
  //     veces el ratón sale y va a ese queso);
  //   - viajando por un túnel: por el queso más cercano al agujero de destino.
  // Vigilamos el queso con más votos.
  let guarded = -1; // queso que estamos vigilando (para no cambiar a cada rato)
  let guardSpot = -1; // dónde nos sentamos a vigilarlo (no lo cambiamos mientras sea el mismo queso)
  function ambushSpot(here, cheeseTiles) {
    const dists = cheeseTiles.map((c) => g.distancesFrom(c));
    const nearestCheese = (t) => {
      let best = -1;
      for (let k = 0; k < cheeseTiles.length; k++) {
        const d = dists[k][t];
        if (d !== -1 && (best === -1 || d < dists[best][t])) best = k;
      }
      return best;
    };
    const votes = new Float64Array(cheeseTiles.length);
    for (let t = 0; t < N; t++) {
      if (belief[t] === 0) continue;
      const k = nearestCheese(t);
      if (k !== -1) votes[k] += belief[t];
    }
    for (let b = 0; b < holeCount; b++) {
      let mass = 0;
      for (let slot = 0; slot < RING; slot++) mass += transit[slot * holeCount + b];
      const k = mass > 0 ? nearestCheese(g.holeTiles[b]) : -1;
      if (k !== -1) votes[k] += mass;
    }
    let pick = 0;
    for (let k = 1; k < votes.length; k++) if (votes[k] > votes[pick]) pick = k;
    const old = cheeseTiles.indexOf(guarded);
    if (old !== -1 && votes[old] * AMBUSH_STICKY >= votes[pick]) pick = old;
    const cheese = cheeseTiles[pick];
    const sameCheese = cheese === guarded;
    guarded = cheese;
    const fromCheese = dists[pick];
    if (sameCheese && guardSpot !== -1 && fromCheese[guardSpot] === AMBUSH_DISTANCE) return { spot: guardSpot, cheese };

    // Dónde sentarnos: a AMBUSH_DISTANCE del queso y NO del lado de la puerta por donde
    // llega el ratón (si nos ve venir, no viene). Entre esas casillas, la más cercana a esa
    // puerta: cuando agarre el queso y vuelva, le cortamos el paso.
    let door = -1;
    g.holeTiles.forEach((h, n) => {
      if (fromCheese[h] !== -1 && (door === -1 || fromCheese[h] < fromCheese[g.holeTiles[door]])) door = n;
    });
    const fromDoor = door === -1 ? null : g.distancesFrom(g.entranceTiles[door]);
    const cheeseToDoor = fromDoor ? fromDoor[cheese] : 0;
    const fromCat = g.distancesFrom(here);
    let spot = cheese;
    let bestScore = Infinity;
    for (const t of g.catTiles) {
      if (fromCheese[t] !== AMBUSH_DISTANCE || fromCat[t] === -1) continue;
      if (fromDoor && fromDoor[t] < cheeseToDoor) continue; // del lado de la puerta: nos vería
      const score = (fromDoor ? fromDoor[t] : 0) + fromCat[t] * 0.01;
      if (score < bestScore) {
        spot = t;
        bestScore = score;
      }
    }
    guardSpot = spot;
    return { spot, cheese };
  }

  // Dirección para mirar desde `from` hacia la casilla `t` (el eje con más diferencia).
  function dirTo(from, t) {
    const dx = g.xOf(t) - g.xOf(from);
    const dy = g.yOf(t) - g.yOf(from);
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'E' : 'W';
    return dy > 0 ? 'S' : 'N';
  }

  // ¿Conviene esprintar hacia `move`? Hace falta stamina y que las dos casillas del
  // sprint sean caminables.
  //   - Ratón pegado (distancia 1): sí. El sprint pasa por su casilla y la siguiente,
  //     así que si huye en línea recta lo atrapamos igual. v5: SOLO si el objetivo es el
  //     ratón mismo. Si el objetivo es la casilla donde lo esperamos (chaseTarget), esprintar
  //     a distancia 1 nos deja una casilla más allá, fuera de su camino. (Idea tomada de la
  //     "v5 externa" que revisamos el 25/11.)
  //   - Si no: solo si la segunda casilla nos acerca todavía más al objetivo.
  function shouldSprint(here, move, target, stamina, targetIsMouse) {
    if (stamina < learned.sprintCost) return false;
    const x2 = g.xOf(here) + 2 * DX[move];
    const y2 = g.yOf(here) + 2 * DY[move];
    if (x2 < 0 || y2 < 0 || x2 >= g.W || y2 >= g.H) return false;
    const one = g.idx(g.xOf(here) + DX[move], g.yOf(here) + DY[move]);
    const two = g.idx(x2, y2);
    if (!g.catCanWalk(one) || !g.catCanWalk(two)) return false;
    const toTarget = g.distancesFrom(target);
    if (toTarget[here] === 1) return targetIsMouse;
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
    learnTunnels(obs);
    if (obs.turn === 1 || obs.you.stamina > maxStamina) maxStamina = obs.you.stamina; // empezamos llenos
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

    // v5.1: ¿cuándo tuvimos la última pista buena? (verlo, que agarre o suelte queso, un rastro fresco)
    if (obs.mouse || obs.events.some((e) => e.type === 'pickup' || e.type === 'dropped') ||
      obs.scent.some(([, , s]) => s >= SCENT_TRUST)) lastClue = obs.turn;

    let target;
    let why;
    let watch = null; // en el acecho, el queso que miramos
    const mouseTile = obs.mouse ? g.idx(obs.mouse.x, obs.mouse.y) : null;
    if (obs.mouse) {
      ({ target, why } = chaseTarget(here, mouseTile));
    } else if (!mouseCarrying && obs.cheese.length && obs.turn - lastClue > HUNT_TURNS) {
      // v5.1: sin pistas frescas y sin queso en la boca del ratón: lo acechamos en su queso.
      const ambush = ambushSpot(here, obs.cheese.map(([x, y]) => g.idx(x, y)));
      target = ambush.spot;
      watch = ambush.cheese;
      why = `acecho el queso ${g.xOf(watch)},${g.yOf(watch)}`;
    } else {
      target = searchTarget(here);
      why = 'busco donde más sospecho';
    }

    const move = target === null || target === here ? null : g.stepToward(here, target, g.catCanWalk);
    // v5.1: dosificar la stamina. Guardamos RESERVE_SPRINTS para el remate.
    //   - Viendo al ratón: si está a POUNCE_DISTANCE o menos, rematamos (usamos la reserva);
    //     si está más lejos, esprintamos solo si después nos queda la reserva.
    //   - Sin verlo: solo para ir lejos y si nos queda al menos TRAVEL_KEEP de la stamina.
    // (v5 esprintaba siempre que acercaba: en los logs reales, el 36% de los turnos en que
    // veía al ratón no tenía stamina, y no atrapó nunca a los ratones de Meowtel.)
    let sprint = false;
    const stamina = obs.you.stamina;
    const reserve = RESERVE_SPRINTS * learned.sprintCost;
    if (move && shouldSprint(here, move, target, stamina, target === mouseTile)) {
      const left = stamina - learned.sprintCost; // stamina después de esprintar
      if (obs.mouse) {
        sprint = g.dist(here, mouseTile) <= POUNCE_DISTANCE || left >= reserve;
      } else {
        sprint = g.dist(here, target) >= TRAVEL_SPRINT_DISTANCE && left >= Math.max(reserve, TRAVEL_KEEP * maxStamina);
      }
    }
    sprintedLast = sprint;

    // Mirar: acechando, al queso; si no, hacia la zona más sospechosa.
    const after = move ? g.idx(g.xOf(here) + DX[move], g.yOf(here) + DY[move]) : here;
    const look = watch !== null && !move && watch !== here ? dirTo(here, watch) : bestLook(after, move || obs.you.facing);

    const note = `${why}${target !== null ? ` (${g.xOf(target)},${g.yOf(target)})` : ''}` +
      ` | túnel ${Math.round(100 * tunnelRate())}%, sprint ${learned.sprintCost}, veo ${learned.vision.toFixed(1)}, huelo ${learned.smellRadius}`;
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
