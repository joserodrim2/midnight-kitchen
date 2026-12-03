// Midnight Kitchen: bot de joserodrim2. Versión v7.1.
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
// v5.3: seguro de tiempo. El bot mide su tiempo real en el servidor. Si la partida ya gastó
// TIGHT_MS, el mapa del gato se mide desde menos casillas (más barato). Si llega a PANIC_MS,
// el ratón deja de pensar: se esconde en el agujero más cercano. Pasarse de 5 s es peor:
// el bot queda quieto el resto de la partida.
const TIGHT_MS = 3000;
const TIGHT_SOURCES = 5;
const PANIC_MS = 4300;
const CAT_SOURCES = 15; // medimos desde las 15 casillas más probables (el servidor es lento; con 30 no mejoraba)
// Un queso con el gato a esta distancia o menos no es seguro. v5: bajó de 4 a 3 (nos
// arriesgamos un poco más): con el mapa del gato la distancia es más confiable, y en el
// simulador sumó en casi todos los rivales (ver README).
const CHEESE_DANGER = 3;
const FLEE_DISTANCE = 3; // si el gato puede estar a esta distancia o menos, huimos
const CAMP_TURNS = 3; // turnos con el gato en la puerta antes de irnos por el túnel
const CARRY_WEIGHT = 1.5; // al elegir queso, cada paso cargándolo cuenta como 1.5 pasos
const DROP_DISTANCE = 3; // estando pesados, soltamos el queso si el gato está a esta distancia o menos
// v6.5: RATÓN PRECAVIDO contra gatos cazadores. Si el gato ya nos atrapó una vez en esta
// pierna, hacemos lo que los ratones de Meowtel (a ellos los atrapan el 1% de los viajes con
// queso; a nosotros, contra los gatos fuertes, el 24%): con queso, si VEMOS al gato a
// CAUTIOUS_DROP o menos, lo soltamos ya, pesados o no, y huimos livianos (sin queso, con el
// gato a 1–2, nos atrapan menos del 1%). Los de Meowtel sueltan con el gato a 2–5.
// En los logs de la v6.3–v6.4, después de la 1ra captura: de 25 capturas de gatos fuertes,
// la regla soltaba antes en 24 y cortaba solo 2 de 40 entregas. Contra gatos que no nos
// atrapan nunca no cambia nada (en el simulador, soltar antes SIEMPRE restaba 2–7 puntos).
// (Probamos también no ir por quesos con el cazador a 5 o menos: en el simulador costaba
// entregas y no evitaba capturas. No va.)
const CAUTIOUS_DROP = 4;
const CAT_SPRINT_STAMINA = 4; // con al menos esta stamina suponemos que el gato puede esprintar
const RISK_LIMIT = 25; // si el camino más seguro cuesta esto más que el corto, no hay camino seguro
// v6: CARNADA (idea de Jose). Si el gato viene a la puerta de nuestro agujero, nos vamos por
// el túnel a otra puerta lejos de él, con un queso cerca. En los logs reales, después de
// entrar perseguidos por un gato fuerte: salir por OTRA puerta -> entregamos el 37% de las
// veces (el gato quedó a ~23 casillas); salir por la MISMA -> entregamos el 1%.
// v6.2: persecución eterna. En los logs de la v6.1 el gato de Lucas estuvo pegado a nuestro
// ratón 358 de 400 turnos: el esquive evitaba la captura, pero el camino "seguro" de Dijkstra
// rodeaba al gato y el ratón daba vueltas sin llegar nunca a casa (0 entregas). Si el gato lleva
// STUCK_TURNS turnos seguidos a 2 o menos, vamos por el camino MÁS CORTO al agujero más cercano,
// esquivando solo lo que el gato alcanza este turno.
const STUCK_TURNS = 6;
// v6.3: el gato que nos planta (Lucas, Imanol) se pone entre nosotros y el agujero más
// cercano, porque sabe que vamos siempre a ese. Idea de Jose: hacer lo que no espera. Con el
// gato pegado buscamos el agujero más cercano por un camino que NO pase por donde llega el
// gato: si el más cercano está detrás de él, vamos al segundo (o al tercero).
const MAX_STILL = 2; // con el gato pegado, como mucho 2 turnos seguidos quietos
// (v6.3 probó soltar el queso apenas se ve al gato cerca: menos capturas, pero muchas menos
// entregas; en el simulador restó 2–7 puntos. Igual que en la v6. No va.)
const FLEE_STICKY = 2; // v6.1: cambiamos de agujero destino solo si otro da 2+ turnos más de ventaja
const BAIT_DOOR = 6; // el gato a esto o menos de nuestra puerta: nos vamos por el túnel
const BAIT_MARGIN = 6; // la otra puerta tiene que quedar al menos a esto del gato al llegar
// Viaje por túnel (medido en 1154 viajes reales): turnos ≈ 1.8 + 0.24 × distancia.
const TUNNEL_BASE = 1.8;
const TUNNEL_PER_TILE = 0.24;

/** @param {Setup} setup @param {ReturnType<typeof makeGrid>} g */
function createMouse(setup, g, clock) {
  let campedTurns = 0;
  let fleeHole = -1; // v6.1: el agujero al que estamos huyendo (o llevando el queso)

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
  let catSeen = null; // la última vez que lo VIMOS: { tile, turn, stamina }
  let catSprintCost = CAT_SPRINT_STAMINA; // v6.2: lo aprendemos al verlo esprintar (antes: siempre 4)
  let stuckTurns = 0; // v6.2: turnos seguidos con el gato a 2 o menos
  let stillTurns = 0; // v6.3: turnos seguidos quietos con el gato pegado
  let catStillTurns = 0; // v6.3: turnos seguidos que vemos al gato en la misma casilla
  const recent = []; // v6.3: nuestras últimas 8 casillas (para ver si damos vueltas)
  let hunterCat = false; // v6.5: ¿este gato ya nos atrapó? Entonces somos precavidos
  let canSprint = true; // ¿le alcanza la stamina para esprintar? (si no lo vemos, suponemos que sí)
  let catMode = -1; // la casilla más probable (para el debug)
  const catDist = new Float64Array(g.N).fill(Infinity); // "distancia al gato" de cada casilla

  // Vecinos por donde camina el gato (sin agujeros), y cuántos tiene cada casilla.
  // v5.3: todo en arrays tipados y bucles con índice. El servidor es MUY lento con for...of,
  // desestructuración y Math.hypot (ya lo vimos en la v1): en los logs reales de la v5.2 el
  // ratón llegó a 4.1 s de los 5 s por partida.
  const catNeighbors = new Int32Array(g.N * 4).fill(-1);
  const catDegree = new Int8Array(g.N);
  for (let t = 0; t < g.N; t++) {
    if (!g.catCanWalk(t)) continue;
    for (let k = t * 4; k < t * 4 + 4; k++) {
      const j = g.flatNeighbors[k];
      if (j !== -1 && g.catCanWalk(j)) {
        catNeighbors[k] = j;
        catDegree[t]++;
      }
    }
  }
  const catTileList = Int32Array.from(g.catTiles); // casillas del gato
  const walkList = []; // casillas del ratón (las únicas donde nos importa la distancia al gato)
  for (let t = 0; t < g.N; t++) if (g.mouseCanWalk(t)) walkList.push(t);
  const mouseTileList = Int32Array.from(walkList);

  function catOnlyAt(t) {
    catMap.fill(0);
    catMap[t] = 1;
    catKnown = true;
  }

  // 10. El gato pudo moverse: cada casilla reparte su probabilidad entre ella y sus vecinas.
  function spreadCat() {
    catSpread.fill(0);
    for (let i = 0; i < catTileList.length; i++) {
      const t = catTileList[i];
      const m = catMap[t];
      if (m === 0) continue;
      const share = m / (catDegree[t] + 1);
      catSpread[t] += share;
      for (let k = t * 4; k < t * 4 + 4; k++) if (catNeighbors[k] !== -1) catSpread[catNeighbors[k]] += share;
    }
    const swap = catMap;
    catMap = catSpread;
    catSpread = swap;
  }

  function updateCat(obs, here, turn) {
    for (const e of obs.events) {
      // Si nos atraparon, el gato estaba donde nos atrapó (hace un turno).
      if (e.type === 'caught') {
        catOnlyAt(g.idx(e.x, e.y));
        catHeard = turn;
        hunterCat = true; // v6.5
      }
    }
    if (obs.cat) {
      catOnlyAt(g.idx(obs.cat.x, obs.cat.y));
      const tile = g.idx(obs.cat.x, obs.cat.y);
      // v6.2: costo del sprint: si lo vimos el turno anterior y avanzó 2 casillas, lo que
      // perdió de stamina es lo que cuesta esprintar. Si no le alcanza, no puede esprintar.
      if (catSeen && catSeen.turn === turn - 1 && g.dist(catSeen.tile, tile) === 2 && catSeen.stamina > obs.cat.stamina) {
        catSprintCost = catSeen.stamina - obs.cat.stamina;
      }
      catStillTurns = catSeen && catSeen.turn === turn - 1 && catSeen.tile === tile ? catStillTurns + 1 : 0;
      catSeen = { tile, turn, stamina: obs.cat.stamina };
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
      for (let i = 0; i < catTileList.length; i++) catMap[catTileList[i]] = 1; // primera noticia: cualquier casilla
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
    for (let i = 0; i < obs.visible.length; i++) catMap[g.idx(obs.visible[i][0], obs.visible[i][1])] = 0;

    // 12. La campana.
    const mx = g.xOf(here);
    const my = g.yOf(here);
    const sigma = obs.bell === null ? 0 : BELL_SPREAD * obs.bell + 0.75;
    let total = 0;
    for (let i = 0; i < catTileList.length; i++) {
      const t = catTileList[i];
      if (catMap[t] === 0) continue;
      const dx = g.xOf(t) - mx;
      const dy = g.yOf(t) - my;
      const r = Math.sqrt(dx * dx + dy * dy);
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
      for (let i = 0; i < catTileList.length; i++) {
        const t = catTileList[i];
        if (seen.has(t)) continue;
        const dx = g.xOf(t) - mx;
        const dy = g.yOf(t) - my;
        const z = (Math.sqrt(dx * dx + dy * dy) - obs.bell) / sigma;
        catMap[t] = Math.exp(-0.5 * z * z);
        total += catMap[t];
      }
    }
    for (let i = 0; i < catTileList.length; i++) catMap[catTileList[i]] /= total;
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
  // v5.3: casillas a las que llegó algún BFS este turno. Solo esas tienen algo en `near`:
  // las limpiamos y las medimos a ellas; el resto usa directamente la distancia "lejana".
  const touched = new Int32Array(g.N);
  const touchedMark = new Int32Array(g.N);
  let touchedCount = 0;
  let measureId = 0;
  function measureCat() {
    for (let i = 0; i < touchedCount; i++) {
      const base = touched[i] * (NEAR_STEPS + 1);
      for (let d = 0; d <= NEAR_STEPS; d++) near[base + d] = 0;
    }
    touchedCount = 0;
    measureId++;
    const maxSources = clock.usedMs > TIGHT_MS ? TIGHT_SOURCES : CAT_SOURCES; // v5.3: seguro de tiempo
    const sources = [];
    for (let i = 0; i < catTileList.length; i++) {
      const t = catTileList[i];
      if (catMap[t] === 0) continue;
      if (sources.length < maxSources) sources.push(t);
      else if (catMap[t] > catMap[sources[maxSources - 1]]) sources[maxSources - 1] = t;
      else continue;
      // mantener la lista ordenada de mayor a menor (es corta)
      for (let k = sources.length - 1; k > 0 && catMap[sources[k]] > catMap[sources[k - 1]]; k--) {
        const tmp = sources[k];
        sources[k] = sources[k - 1];
        sources[k - 1] = tmp;
      }
    }
    catMode = sources.length ? sources[0] : -1;
    for (let si = 0; si < sources.length; si++) {
      const s = sources[si];
      const m = catMap[s];
      stamp++;
      stampOf[s] = stamp;
      depth[s] = 0;
      let tail = 0;
      queue[tail++] = s;
      for (let head = 0; head < tail; head++) {
        const t = queue[head];
        near[t * (NEAR_STEPS + 1) + depth[t]] += m;
        if (touchedMark[t] !== measureId) {
          touchedMark[t] = measureId;
          touched[touchedCount++] = t;
        }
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
    // Primero, todas con la distancia "lejana"; después corregimos las que tocó algún BFS.
    for (let i = 0; i < mouseTileList.length; i++) {
      const t = mouseTileList[i];
      catDist[t] = far === null || far[t] === -1 ? Infinity : Math.max(NEAR_STEPS + 1, far[t]);
    }
    for (let i = 0; i < touchedCount; i++) {
      const t = touched[i];
      let acc = 0;
      for (let d = 0; d <= NEAR_STEPS; d++) {
        acc += near[t * (NEAR_STEPS + 1) + d];
        if (acc >= CAT_CONFIDENCE) {
          catDist[t] = d;
          break;
        }
      }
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
    const advantages = [];
    g.holeTiles.forEach((hole, n) => {
      if (n === except || fromHere[hole] === -1) return;
      const advantage = Math.min(catDistance(g.entranceTiles[n]), 50) - travelTime(fromHere[hole], carrying);
      advantages[n] = advantage;
      const score = advantage - fromHere[hole] * 0.01; // a igual ventaja, el más cercano
      if (score > bestScore) {
        best = n;
        bestAdvantage = advantage;
        bestScore = score;
      }
    });
    // v6.1: comprometernos con el agujero al que ya íbamos, salvo que otro sea claramente
    // mejor. Con un gato pegado, el "más seguro" cambiaba cada turno y el ratón daba vueltas
    // en un cuadrado de 2x2 sin llegar a ninguno (lo vimos al probar el esquive).
    if (fleeHole !== -1 && fleeHole !== best && advantages[fleeHole] !== undefined &&
      advantages[fleeHole] >= bestAdvantage - FLEE_STICKY) {
      return { hole: fleeHole, advantage: advantages[fleeHole] };
    }
    return { hole: best, advantage: bestAdvantage };
  }

  // v6: ¿a qué agujero nos conviene ir por el túnel? Al que, cuando lleguemos, tenga la
  // puerta más lejos del gato (el gato pudo acercarse 1 casilla por turno de viaje) y un
  // queso cerca de esa puerta. -1 si ninguno queda al menos a BAIT_MARGIN del gato.
  function bestTunnel(from, cheeseTiles) {
    let best = -1;
    let bestScore = -Infinity;
    g.holeTiles.forEach((hole, n) => {
      if (n === from) return;
      const a = g.holeTiles[from];
      const trip = Math.round(TUNNEL_BASE + TUNNEL_PER_TILE * (Math.abs(g.xOf(a) - g.xOf(hole)) + Math.abs(g.yOf(a) - g.yOf(hole))));
      const far = Math.min(catDistance(g.entranceTiles[n]), 30) - trip;
      if (far < BAIT_MARGIN) return;
      const fromHole = g.distancesFrom(hole);
      let cheese = 15; // sin quesos: como si el más cercano estuviera lejos
      for (const c of cheeseTiles) if (fromHole[c] !== -1 && fromHole[c] < cheese) cheese = fromHole[c];
      const score = far - 0.5 * cheese;
      if (score > bestScore) {
        best = n;
        bestScore = score;
      }
    });
    return best;
  }

  // v6.1: ESQUIVE. ¿A qué casillas puede llegar el gato ESTE turno? Las reglas: se queda,
  // camina 1, o esprinta 2 en línea recta y el sprint revisa LAS DOS casillas que cruza.
  // Huir en la misma línea que el gato es lo peor: el sprint nos alcanza. Por eso los ratones
  // de Meowtel se corren de costado o se quedan quietos (con el gato en diagonal no llega).
  const catReach = new Int32Array(g.N);
  let reachStamp = 0;
  function markCatReach(cat) {
    reachStamp++;
    const c = g.idx(cat.x, cat.y);
    catReach[c] = reachStamp; // se queda
    const canSprint = cat.stamina >= catSprintCost; // v6.2: con el costo aprendido
    for (const d of DIRS) {
      const x1 = cat.x + DX[d];
      const y1 = cat.y + DY[d];
      if (x1 < 0 || y1 < 0 || x1 >= g.W || y1 >= g.H || !g.catCanWalk(g.idx(x1, y1))) continue;
      catReach[g.idx(x1, y1)] = reachStamp; // camina 1
      const x2 = x1 + DX[d];
      const y2 = y1 + DY[d];
      if (canSprint && x2 >= 0 && y2 >= 0 && x2 < g.W && y2 < g.H && g.catCanWalk(g.idx(x2, y2))) catReach[g.idx(x2, y2)] = reachStamp; // sprint
    }
  }
  // Si el movimiento elegido nos deja donde el gato puede llegar, buscamos otro seguro: el
  // que mejor sigue el plan (menor costo de Dijkstra hasta el objetivo). Si no hay ninguno
  // seguro, seguimos con el plan.
  function dodgeMove(here, move, toGo, cat) {
    if (Math.abs(cat.x - g.xOf(here)) + Math.abs(cat.y - g.yOf(here)) > 4) return move;
    markCatReach(cat);
    const landing = move === 'STAY' ? here : g.idx(g.xOf(here) + DX[move], g.yOf(here) + DY[move]);
    if (catReach[landing] !== reachStamp) return move; // ya es seguro
    let best = null;
    let bestCost = Infinity;
    const options = [['STAY', here]].concat(g.neighbors[here]);
    for (const [m, t] of options) {
      if (catReach[t] === reachStamp) continue;
      const cost = tileCost[t] + toGo[t] + (m === 'STAY' ? 1 : 0);
      if (cost < bestCost) {
        best = m;
        bestCost = cost;
      }
    }
    return best === null ? move : best;
  }

  // v6.2: el paso que más nos acerca al objetivo (BFS, sin castigos) entre los que el gato no
  // alcanza este turno. A igual distancia, el que nos deja más lejos del gato. null si no hay.
  function shortestSafeMove(here, target, cat) {
    markCatReach(cat);
    const toTarget = g.distancesFrom(target);
    let best = null;
    let bestDist = Infinity;
    let bestFar = -1;
    const options = [['STAY', here]].concat(g.neighbors[here]);
    for (const [m, t] of options) {
      if (catReach[t] === reachStamp || toTarget[t] === -1) continue;
      const far = Math.abs(g.xOf(t) - cat.x) + Math.abs(g.yOf(t) - cat.y);
      if (toTarget[t] < bestDist || (toTarget[t] === bestDist && far > bestFar)) {
        best = m;
        bestDist = toTarget[t];
        bestFar = far;
      }
    }
    return best;
  }

  // v6.3: primer paso hacia el agujero más cercano por un camino que evita las casillas que el
  // gato alcanza este turno (BFS que no las pisa). Así, si el gato tapa el agujero más
  // cercano, el camino nos lleva a otro. Devuelve { move, hole } o null si no hay camino.
  const escFrom = new Int32Array(g.N); // por qué vecino llegamos a cada casilla
  const escSeen = new Int32Array(g.N);
  const escQueue = new Int32Array(g.N);
  let escStamp = 0;
  function escapeStep(here, cat) {
    markCatReach(cat);
    escStamp++;
    escSeen[here] = escStamp;
    escFrom[here] = -1;
    let tail = 0;
    escQueue[tail++] = here;
    for (let head = 0; head < tail; head++) {
      const t = escQueue[head];
      if (g.holeAt[t] !== -1 && t !== here) {
        let step = t; // volvemos hacia atrás hasta el primer paso
        while (escFrom[step] !== here) step = escFrom[step];
        for (const [m, n] of g.neighbors[here]) if (n === step) return { move: m, hole: g.holeAt[t] };
      }
      for (let k = t * 4; k < t * 4 + 4; k++) {
        const j = g.flatNeighbors[k];
        if (j === -1 || escSeen[j] === escStamp || catReach[j] === reachStamp) continue;
        escSeen[j] = escStamp;
        escFrom[j] = t;
        escQueue[tail++] = j;
      }
    }
    return null;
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

    // v5.3: modo pánico (casi sin tiempo): al agujero más cercano, sin calcular nada más.
    if (clock.usedMs > PANIC_MS) {
      if (me.inHole !== null) return { move: 'STAY', debug: 'sin tiempo: me quedo escondido' };
      const hole = g.nearest(here, g.holeTiles);
      return { move: (hole === null ? null : g.stepToward(here, hole)) || 'STAY', debug: 'sin tiempo: voy al agujero' };
    }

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
    // v6.5: contra un gato cazador que estamos VIENDO, soltamos antes (pesados o no).
    if (me.carrying && me.inHole === null && hunterCat && catSeen !== null && catSeen.turn === turn) {
      const near = catDistance(here);
      // v6.7: a 1 casilla, quedarnos a soltar es la captura segura (18 de 18 en los logs de la
      // v6.5–v6.6): sin estar pesados, mejor esquivar con el queso.
      if (near <= CAUTIOUS_DROP && near >= 2) {
        return { move: 'STAY', drop: true, debug: `precavido: suelto el queso, el gato cazador está a ${near}. ${catNote}` };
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
      // v6: carnada. El gato vino a nuestra puerta: no esperamos, nos vamos ya por el túnel.
      if (doorDanger <= BAIT_DOOR) {
        const other = bestTunnel(me.inHole, cheeseTiles);
        if (other !== -1) {
          campedTurns = 0;
          return { move: 'STAY', tunnel: other, debug: `carnada: gato a ${doorDanger} de mi puerta, túnel al agujero ${other}. ${catNote}` };
        }
      }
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
    if (me.inHole !== null || (!me.carrying && catDistance(here) > FLEE_DISTANCE)) fleeHole = -1; // llegamos o ya no huimos
    if (plan !== null) {
      target = plan;
      why = 'salgo al queso';
    } else if (me.carrying || catDistance(here) <= FLEE_DISTANCE) {
      const { hole } = safestHole(here, turn, me.carrying);
      fleeHole = hole;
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
    // v6.2: ¿el gato está pegado hace rato? Entonces camino más corto + esquive.
    const glued = obs.cat && me.inHole === null && Math.abs(obs.cat.x - me.x) + Math.abs(obs.cat.y - me.y) <= 2;
    stuckTurns = glued ? stuckTurns + 1 : 0;
    if (stuckTurns < STUCK_TURNS) stillTurns = 0;
    recent.push(here);
    if (recent.length > 8) recent.shift();
    // v6.3: ¿empate trampa? El gato pegado y quieto, nosotros quietos, o dando vueltas por
    // las mismas 4 casillas. Solo ahí rodeamos: en una persecución normal, como la v6.2.
    const looping = recent.length === 8 && new Set(recent).size <= 4;
    const standoff = stuckTurns >= STUCK_TURNS && (catStillTurns >= 2 || stillTurns >= MAX_STILL || looping);
    if (stuckTurns >= STUCK_TURNS && !(me.carrying && me.heavy)) {
      // v6.3: el agujero más cercano por un camino que esquiva al gato (puede ser el segundo).
      const esc = standoff ? escapeStep(here, obs.cat) : null;
      if (esc !== null) {
        stillTurns = 0;
        return { move: esc.move, debug: `gato pegado hace ${stuckTurns}t: rodeo al agujero ${esc.hole} (${esc.move}). ${catNote}`, debugTiles: debugTiles(here, toGo) };
      }
      // Sin camino libre: al más cercano esquivando, pero sin quedarnos quietos de más.
      const home = g.nearest(here, g.holeTiles);
      let short = shortestSafeMove(here, home === null ? target : home, obs.cat);
      if (short === 'STAY' && standoff && stillTurns >= MAX_STILL) {
        // Cualquier paso seguro, el que más nos aleje del gato (markCatReach ya está hecho).
        let far = -1;
        for (const [m, t] of g.neighbors[here]) {
          const d = Math.abs(g.xOf(t) - obs.cat.x) + Math.abs(g.yOf(t) - obs.cat.y);
          if (catReach[t] !== reachStamp && d > far) {
            short = m;
            far = d;
          }
        }
      }
      if (short !== null) {
        stillTurns = short === 'STAY' ? stillTurns + 1 : 0;
        return { move: short, debug: `gato pegado hace ${stuckTurns}t: voy derecho (${short}). ${why}. ${catNote}`, debugTiles: debugTiles(here, toGo) };
      }
    }
    // v6.1: esquive de cerca (lo que hacen los ratones de Meowtel: 0% de capturas en 5800
    // situaciones con el gato a 1–2 casillas; nosotros, 12%).
    if (obs.cat && !(me.carrying && me.heavy)) {
      const dodge = dodgeMove(here, move, toGo, obs.cat);
      if (dodge !== move) {
        return { move: dodge, debug: `esquivo (${dodge}): el gato llega a mi camino. ${why}. ${catNote}`, debugTiles: debugTiles(here, toGo) };
      }
    }
    return {
      move,
      debug: `${why} en ${g.xOf(target)},${g.yOf(target)}. ${catNote}`,
      debugTiles: debugTiles(here, toGo),
    };
  };
}

// ------------------------------------------------------------------- gato
// v5.4: este es el gato de la v5, sin cambios. Las v5.1–v5.3 le agregaron acecho, stamina
// dosificada y túneles con tiempo de viaje; en los logs reales (106 piernas) rindió entre 3 y
// 6 puntos netos menos por partido contra los mismos rivales. La razón más probable: el gato
// de la v5 esprinta siempre hacia el ratón, y esa presión hace que el ratón rival SUELTE el
// queso para escapar (4.5 por partido, contra 1.8 con la stamina dosificada). Ver README.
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
const DRIFT = 0.5; // parte de la sospecha que fluye hacia la meta del ratón (queso o agujero)
// v6.3: PLANTAR al ratón (lo que nos hicieron Lucas e Imanol). Si no podemos atraparlo (no
// hay casilla de su camino a la que lleguemos antes), en vez de seguirlo por detrás nos
// sentamos en su diagonal del lado de su agujero más cercano. Desde la diagonal llegamos a
// las dos casillas que lo acercan a casa: un ratón cuidadoso no puede pasar y no entrega.
const PIN_DISTANCE = 4; // plantamos si el ratón está a esto o menos
// ...pero solo contra ratones que esquivan: contra los comunes, perseguir atrapa mucho más
// (en el simulador, plantar siempre restó 5–9 puntos contra ellos). Lo aprendemos en el
// partido: si pasamos DODGER_TURNS turnos a 2 o menos del ratón y no lo atrapamos nunca, es
// un esquivador (los de Meowtel: 0% de capturas a 1–2 casillas).
const DODGER_TURNS = 15;
// v6.4: ...y si mientras lo plantamos el ratón queda JUSTO al lado, lo atacamos con sprint
// (el sprint revisa su casilla y la siguiente). En los logs de la v6.3, dos ratones copiaban
// cada paso del gato y quedaban al lado ~340 turnos: el gato, con stamina llena, nunca atacó.
// Si falla, volvemos a plantar; esperamos STAB_EVERY turnos entre ataques (la stamina se
// recupera mientras plantamos) y atacamos solo con stamina para 2 sprints.
const STAB_EVERY = 3;
// v6.6: DE CERCA, DIRECTO AL RATÓN. En los logs de la v6.3–v6.5, con el ratón a 1–2 casillas,
// "me adelanto" (esperarlo más adelante en su camino) atrapó el 1–4% de las veces; ir directo
// ("lo persigo"), el 12–17% sin queso y el 46–74% con queso. De cerca, el ratón no pisa la
// casilla donde lo esperamos: esquiva o suelta el queso. Agustin y Lucas (Meowtel) atrapan
// a nuestro ratón con queso el 55–68% de las veces así: sprint directo.
const CHASE_DIRECT = 2;
// v6.8: CORRO A SU PUERTA. Cuando el ratón levanta un queso, el juego nos avisa dónde (evento
// `pickup` con x, y). En los logs de la v6.7 el ratón entregó en el agujero más cercano a ese
// queso el 96% de las veces y tardó ~10 turnos (el queso pesa). Nuestro gato, buscando a
// ciegas y caminando, llegaba a esa puerta a tiempo el 2–4% de las veces; esprintando
// (con la stamina real) llegaría el 13–33%. Así que: si no lo vemos, vamos esprintando a la
// puerta de ese agujero y nos quedamos ahí hasta GUARD_TURNS turnos. Si llegamos antes, el
// ratón no puede entrar (la puerta es la única entrada); si llegamos tarde, igual quedamos
// cerca de un ratón cargado, que es cuando más lo atrapamos (36–50%).
const GUARD_TURNS = 30;
const GUARD_SLOW = 1.4; // con queso el ratón tarda ~1.4 turnos por casilla (medido: mediana 1.38)
// v6.9: corremos aunque lleguemos hasta GUARD_SLACK turnos tarde: igual quedamos cerca de un ratón
// cargado. En la v6.8, de 114 carreras: 35 capturas, 49 veces soltó el queso, solo 28 entregas.
const GUARD_SLACK = 3;
// v6.9: PUNTO DE GUARDIA. Sin pistas del ratón (ni visto ni olido hace LOST_TURNS turnos), en
// vez de deambular esperamos quietos en la casilla desde donde la puerta más lejana (la del
// agujero más cercano a cada queso) queda lo más cerca posible. Así, cuando levante un queso,
// llegamos a cortarlo: en los logs de la v6.6–v6.8 habríamos llegado en el 89% de las
// levantadas (desde donde estaba el gato, 68%). Es lo que hacen Timothy y Jioyi (quietos el
// 27–41% de los turnos; el nuestro, 6%), los gatos que menos entregas nos dejan.
// v7.0: de 8 a 3 turnos. En el ladder de la v6.9, cuando el ratón levantaba un queso mientras
// vigilábamos, entregaba el 43% de las veces; mientras buscábamos, el 64%. Y vigilar atrapa más:
// 50 capturas saliendo de "vigilo" (20% de los turnos) contra 42 saliendo de "busco" (36%).
const LOST_TURNS = 3;
// (v6 probó acercarse "en silencio", sin esprintar de lejos: en los logs reales el ratón rival
// soltó menos queso (1.9 vs 3.2 por partido) y lo atrapamos menos. El 87% de los quesos que
// sueltan es con el gato a 3 casillas o menos: hay que llegar rápido. v6.1 lo sacó.)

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
  let closeTurns = 0; // v6.3: turnos con el ratón a 2 o menos
  let catches = 0; // v6.3: capturas en esta pierna
  let lastStab = -99; // v6.4: turno del último ataque desde el plantado
  let guardDoor = -1; // v6.8: la puerta a la que corremos (-1: ninguna)
  let guardUntil = 0; // v6.8: hasta qué turno la cuidamos
  let guardPath = []; // v6.8: su camino probable: del queso a la puerta
  let guardStart = 0;
  let lastClue = -99; // v6.9: último turno que lo vimos u olimos
  let spotKey = ''; // v6.9: los quesos para los que calculamos el punto de guardia
  let spot = -1;
  let spotDoor = 0; // v7.1: la puerta más lejana desde el punto de guardia (para el debug)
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
    if (g.dist(here, mouseTile) <= CHASE_DIRECT) return { target: mouseTile, why: 'lo persigo' }; // v6.6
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

  // v6.9: el punto de guardia: la casilla del gato que minimiza la distancia a la puerta más
  // lejana entre las de cada queso (la puerta del agujero más cercano a ese queso).
  // (v7.1 probó elegir el punto por el "atraso" de cada viaje: lo que tardamos a la puerta menos
  // lo que tarda el ratón cargado. Solo no estaba mal, pero junto con el cambio del olor rindió
  // menos que el olor solo en el simulador (+2.7 contra +3.4 de promedio en 450 partidos). No va.)
  function guardSpot(cheese) {
    const doors = [];
    for (const c of cheese) {
      const hole = g.nearest(c, g.holeTiles);
      if (hole !== null) doors.push(g.distancesFrom(g.entranceTiles[g.holeTiles.indexOf(hole)]));
    }
    if (doors.length === 0) return -1;
    let best = -1;
    let bestWorst = Infinity;
    for (let t = 0; t < N; t++) {
      if (!g.catCanWalk(t)) continue;
      let worst = 0;
      for (let k = 0; k < doors.length; k++) {
        const d = doors[k][t] === -1 ? 999 : doors[k][t];
        if (d > worst) worst = d;
      }
      if (worst < bestWorst) {
        bestWorst = worst;
        best = t;
      }
    }
    spotDoor = bestWorst;
    return best;
  }

  // v6.3: la diagonal del ratón más cercana a su agujero más cercano (null si no hay).
  function pinSpot(mouseTile) {
    const fromMouse = g.distancesFrom(mouseTile);
    let hole = -1;
    for (const h of g.holeTiles) if (fromMouse[h] !== -1 && (hole === -1 || fromMouse[h] < fromMouse[hole])) hole = h;
    if (hole === -1) return null;
    const fromHole = g.distancesFrom(hole);
    const mx = g.xOf(mouseTile);
    const my = g.yOf(mouseTile);
    let best = null;
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = mx + dx;
      const y = my + dy;
      if (x < 0 || y < 0 || x >= g.W || y >= g.H) continue;
      const t = g.idx(x, y);
      if (!g.catCanWalk(t) || fromHole[t] === -1) continue;
      if (best === null || fromHole[t] < fromHole[best]) best = t;
    }
    return best;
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
    for (const e of obs.events) {
      if (e.type === 'caught') catches++; // v6.3: para saber si el ratón es un esquivador
      if (e.type === 'pickup' || e.type === 'dropped') lastClue = obs.turn; // v6.9: sabemos dónde está
      if (e.type === 'pickup') {
        mouseCarrying = true;
        // v6.8: la puerta del agujero más cercano al queso que levantó.
        const from = g.idx(e.x, e.y);
        const hole = g.nearest(from, g.holeTiles);
        if (hole !== null) {
          const door = g.entranceTiles[g.holeTiles.indexOf(hole)];
          // ¿Llegamos antes que él? Él tarda (pasos hasta la puerta) x GUARD_SLOW (el queso pesa);
          // nosotros caminamos 1 por turno y cada sprint suma 1 casilla más.
          const mouseTurns = Math.ceil(g.dist(from, door) * GUARD_SLOW);
          const sprints = Math.min(mouseTurns, Math.floor((obs.you.stamina + mouseTurns) / learned.sprintCost));
          const catSteps = g.distancesFrom(door)[g.idx(obs.you.x, obs.you.y)];
          if (catSteps !== -1 && catSteps <= mouseTurns + sprints + GUARD_SLACK) {
            guardDoor = door;
            guardUntil = obs.turn + GUARD_TURNS;
            guardPath = [from];
            for (let t = from, k = 0; t !== door && k < 80; k++) {
              const d = g.stepToward(t, door);
              if (d === null) break;
              t = g.idx(g.xOf(t) + DX[d], g.yOf(t) + DY[d]);
              guardPath.push(t);
            }
            guardStart = obs.turn;
          }
        }
      }
      if (e.type === 'delivered' || e.type === 'caught' || e.type === 'dropped') {
        mouseCarrying = false;
        guardDoor = -1; // v6.8: ya no lleva queso a ningún lado
      }
    }
    if (obs.turn > guardUntil) guardDoor = -1;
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
      lastClue = obs.turn; // v6.9
      ({ target, why } = chaseTarget(here, mouseTile));
      // v6.3: no lo alcanzamos y no lleva queso (si lo lleva, pesa y no puede esquivar): plantarlo.
      if (g.dist(here, mouseTile) <= 2) closeTurns++;
      const dodger = closeTurns >= DODGER_TURNS && catches === 0;
      if (dodger && why === 'lo persigo' && !obs.mouse.carrying && g.dist(here, mouseTile) <= PIN_DISTANCE) {
        const spot = pinSpot(mouseTile);
        if (spot !== null) {
          target = spot;
          why = 'lo planto';
        }
        // v6.4: pegado a nosotros y con stamina de sobra: ¡ataque!
        if (g.dist(here, mouseTile) === 1 && obs.you.stamina >= 2 * learned.sprintCost && obs.turn - lastStab >= STAB_EVERY) {
          target = mouseTile;
          why = 'lo planto y ataco';
          lastStab = obs.turn;
        }
      }
    } else {
      target = searchTarget(here);
      why = 'busco donde más sospecho';
      // v6.9: sin pistas hace rato: al punto de guardia, y ahí quietos.
      // v7.1: el olor solo cuenta como pista si es reciente. Su intensidad dice hace cuántos
      // turnos pasó el ratón por ahí (age). Antes cualquier olor, aunque fuera viejo, nos dejaba
      // "buscando": en la v7.0 el gato buscó el 29% del partido, y mientras buscaba el ratón
      // estaba escondido el 45% de esos turnos y a 9+ casillas otro 41%. Si levantaba un queso
      // mientras buscábamos, lo entregaba el 70% de las veces; mientras vigilábamos, el 42%.
      let strongest = 0;
      for (const [, , s] of obs.scent) if (s > strongest) strongest = s;
      if (strongest > 0) {
        const age = (1 - strongest) / Math.max(learned.scentDecay, 0.01);
        if (obs.turn - age > lastClue) lastClue = obs.turn - age;
      }
      if (obs.turn - lastClue > LOST_TURNS && obs.cheese.length > 0) {
        const key = obs.cheese.map(([x, y]) => x + ',' + y).join(';');
        if (key !== spotKey) {
          spotKey = key;
          spot = guardSpot(obs.cheese.map(([x, y]) => g.idx(x, y)));
        }
        if (spot !== -1) {
          target = spot;
          why = `vigilo los quesos: puerta a ${spotDoor}`;
        }
      }
      if (guardDoor !== -1 && mouseCarrying) {
        // v6.8: la primera casilla de su camino a la que llegamos antes que él (cortarle el paso);
        // si no hay ninguna, la puerta.
        target = guardDoor;
        why = 'corro a su puerta';
        const fromCat = g.distancesFrom(here);
        const gone = (obs.turn - guardStart) / GUARD_SLOW; // casillas que ya avanzó
        for (let k = 0; k < guardPath.length; k++) {
          if (k < gone) continue;
          const t = guardPath[k];
          if (!g.catCanWalk(t) || fromCat[t] === -1) continue;
          if (fromCat[t] <= (k - gone) * GUARD_SLOW + 1) {
            target = t;
            why = 'corro a su puerta';
            break;
          }
        }
      }
    }

    const move = target === null ? null : g.stepToward(here, target, g.catCanWalk);
    let sprint = false;
    if (move && (obs.mouse || why === 'corro a su puerta')) { // v6.8: también corriendo a la puerta
      // v5: esprintamos SIEMPRE que el sprint nos acerque (antes no a distancia 3, "porque no
      // llega y gasta stamina"). Los gatos reales que más atrapan esprintan en cadena; en el
      // simulador, contra los ratones v4 y v4.1, el gato sumó ~5 puntos netos por partido.
      // (Probamos "esprintar solo si al ratón le queda recorrido": fue peor. Ver README.)
      sprint = why !== 'lo planto' && shouldSprint(here, move, target, obs.you.stamina, target === mouseTile);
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
  const clock = { usedMs: 0 }; // v5.3: tiempo real usado en la partida (lo lee el ratón)
  const act = setup.role === 'cat' ? createCat(setup, grid) : createMouse(setup, grid, clock);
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
    clock.usedMs = totalMs;
    if (action && typeof action === 'object') {
      const timing = ` [${ms}ms, total ${totalMs}ms, init ${initMs}ms]`;
      action.debug = ((action.debug || '') + timing).slice(-setup.rules.debugMaxChars);
    }
    return action;
  };
}
