// Motor del juego: aplica las reglas de RULES.md turno a turno.
//
// IMPORTANTE: los números ocultos (visión, olor, campana, stamina, peso del queso,
// túneles...) NO los conocemos. randomParams() inventa valores razonables y distintos
// en cada partida, igual que hace el juego real. Así obligamos a nuestro bot a no
// depender de un número fijo. Cuando aprendamos algo de las repeticiones reales,
// ajustamos estos rangos.

const { makeRng, randInt, pick } = require('./rng');
const { generateMap } = require('./maps');
const { catVisibleTiles, mouseVisibleTiles } = require('./vision');
const { startBot } = require('./loadBot');

// Los únicos números que el juego sí publica (setup.rules).
// debugMaxTiles = 400 sale de los logs reales; debugMaxChars sigue siendo una suposición.
const RULES = {
  maxTurns: 400,
  catchPoints: 3,
  cheesePoints: 3,
  hidingTaxEvery: 15,
  botTimeMs: 50,
  gameTimeMs: 5000,
  initTimeMs: 500,
  debugMaxChars: 200,
  debugMaxTiles: 400,
};

const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

// Los marcados con (real) salen de 36 casas reales (logs del 23/11). El resto siguen
// siendo suposiciones: los logs no los muestran.
function randomParams(rng) {
  return {
    catVision: randInt(rng, 5, 9), // (real) alcance del cono de visión del gato
    mouseVision: randInt(rng, 4, 6), // (real) radio de visión del ratón
    tableSpot: randInt(rng, 1, 2), // bajo una mesa, el gato solo ve al ratón a esta distancia
    smellRadius: randInt(rng, 2, 4), // el gato huele casillas a esta distancia (Manhattan)
    scentLife: randInt(rng, 8, 30), // turnos que tarda el olor en desaparecer
    bellRange: randInt(rng, 9, 14), // (real, 25/11) distancia a la que el ratón oye la campana
    bellLoudFactor: 1.5, // al esprintar, la campana se oye más lejos
    // ±45% de error en la distancia que oye el ratón. Calibrado el 25/11: con este valor el
    // estimado de nuestro ratón se equivoca lo mismo que en los logs reales (~5 casillas).
    bellNoise: 0.45,
    staminaMax: randInt(rng, 20, 40), // (real)
    sprintCost: randInt(rng, 4, 8), // (real: vimos 4, 5, 7 y 8)
    staminaRegen: 1, // (real) stamina recuperada por turno sin esprintar
    // (real) probabilidad de que el queso no deje moverse ese turno: en los logs del 24/11
    // hay casas con 0% y casas con 22–36%.
    heavyChance: rng() < 0.3 ? 0 : 0.22 + rng() * 0.14,
    tunnelSpeed: randInt(rng, 3, 8), // casillas por turno dentro de los túneles
    cheeseCount: randInt(rng, 3, 6), // (real) quesos en la casa a la vez
    cheeseRespawn: randInt(rng, 3, 15), // turnos hasta que aparece queso nuevo
  };
}

const key = (x, y) => `${x},${y}`;

// Juega una pierna: un bot hace de gato y el otro de ratón durante maxTurns turnos.
// `start` es opcional y solo lo usan las pruebas (sim/selftest.js) para fijar dónde
// empieza cada uno: { cat: [x, y], mouseHole: n, cheese: [[x, y], ...] }.
function runLeg({ map, params, rules, catBot, mouseBot, seed, record, start }) {
  const rng = makeRng(seed);
  const W = map.width;
  const H = map.height;
  const tile = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : map.rows[y][x]);
  const catCanStand = (x, y) => tile(x, y) === '.' || tile(x, y) === 'T';
  const holeAt = (x, y) => map.holes.findIndex((h) => h.x === x && h.y === y);

  // Lo que recibe createBot. No incluimos `theme`: el bot real no lo recibe.
  const setupMap = { width: W, height: H, rows: map.rows, holes: map.holes };
  const catAI = startBot(catBot, { role: 'cat', map: setupMap, rules }, seed * 2 + 1, rules);
  const mouseAI = startBot(mouseBot, { role: 'mouse', map: setupMap, rules }, seed * 2 + 2, rules);

  // Casillas donde puede pararse el gato (piso y mesas).
  const walkable = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (catCanStand(x, y)) walkable.push([x, y]);

  // El gato empieza lejos de los agujeros: elegimos al azar entre el tercio más lejano.
  const distToHoles = bfsDistances(W, H, map.holes.map((h) => [h.entrance.x, h.entrance.y]), catCanStand);
  const farTiles = walkable
    .slice()
    .sort((a, b) => distToHoles[b[1] * W + b[0]] - distToHoles[a[1] * W + a[0]])
    .slice(0, Math.max(1, Math.floor(walkable.length / 3)));
  const [cx, cy] = start ? start.cat : pick(rng, farTiles);

  const cat = { x: cx, y: cy, facing: 'N', stamina: params.staminaMax, sprinted: false };
  const startHole = start ? start.mouseHole : randInt(rng, 0, map.holes.length - 1);
  const mouse = {
    x: map.holes[startHole].x,
    y: map.holes[startHole].y,
    carrying: false,
    inHole: startHole,
    tunneling: null,
    noPickupTile: null, // después de soltar el queso hay que salir de la casilla para volver a tomarlo
  };

  const entrances = new Set(map.holes.map((h) => key(h.entrance.x, h.entrance.y)));
  let cheese = []; // quesos en el piso: [[x, y], ...]
  const pendingSpawns = []; // turnos en los que aparece queso nuevo
  const scent = new Float32Array(W * H); // olor por casilla, de 0 a 1
  const score = { cat: 0, mouse: 0 };
  let hiddenTurns = 0;
  let events = []; // eventos del turno anterior
  const frames = [];

  function spawnCheese() {
    const options = walkable.filter(
      ([x, y]) =>
        !entrances.has(key(x, y)) &&
        !(x === cat.x && y === cat.y) &&
        !(x === mouse.x && y === mouse.y) &&
        !cheese.some((c) => c[0] === x && c[1] === y),
    );
    if (options.length) cheese.push(pick(rng, options).slice());
  }
  if (start) cheese = start.cheese.map((c) => c.slice());
  else for (let i = 0; i < params.cheeseCount; i++) spawnCheese();

  for (let turn = 1; turn <= rules.maxTurns; turn++) {
    // ---------------------------------------------------------- observaciones
    const heavy = mouse.carrying && rng() < params.heavyChance;
    const mouseHidden = mouse.inHole !== null || mouse.tunneling !== null;

    const catVis = catVisibleTiles(map, cat.x, cat.y, cat.facing, params.catVision);
    const catVisSet = new Set(catVis.map(([x, y]) => key(x, y)));
    let mouseSeen = null;
    if (!mouseHidden && catVisSet.has(key(mouse.x, mouse.y))) {
      const dist = Math.max(Math.abs(mouse.x - cat.x), Math.abs(mouse.y - cat.y));
      const underTable = tile(mouse.x, mouse.y) === 'T' && dist > params.tableSpot;
      if (!underTable) mouseSeen = { x: mouse.x, y: mouse.y, carrying: mouse.carrying };
    }
    const scentObs = [];
    const r = params.smellRadius;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cat.x + dx;
        const y = cat.y + dy;
        if (Math.abs(dx) + Math.abs(dy) > r || x < 0 || y < 0 || x >= W || y >= H) continue;
        const s = scent[y * W + x];
        if (s > 0.01) scentObs.push([x, y, Math.round(s * 100) / 100]);
      }
    }

    const mouseVis = mouse.tunneling ? [] : mouseVisibleTiles(map, mouse.x, mouse.y, params.mouseVision);
    const mouseVisSet = new Set(mouseVis.map(([x, y]) => key(x, y)));
    const catSeen = mouseVisSet.has(key(cat.x, cat.y))
      ? { x: cat.x, y: cat.y, facing: cat.facing, stamina: cat.stamina }
      : null;
    let bell = null;
    let bellLoud = false;
    if (!mouse.tunneling) {
      const d = Math.hypot(cat.x - mouse.x, cat.y - mouse.y);
      const range = params.bellRange * (cat.sprinted ? params.bellLoudFactor : 1);
      if (d <= range) {
        bell = Math.round(d * (1 + (rng() * 2 - 1) * params.bellNoise) * 10) / 10;
        bellLoud = cat.sprinted;
      }
    }

    const catObs = {
      turn,
      maxTurns: rules.maxTurns,
      role: 'cat',
      score: { ...score },
      you: { x: cat.x, y: cat.y, facing: cat.facing, stamina: cat.stamina },
      mouse: mouseSeen,
      visible: catVis,
      scent: scentObs,
      cheese: cheese.map((c) => c.slice()),
      events,
    };
    const mouseObs = {
      turn,
      maxTurns: rules.maxTurns,
      role: 'mouse',
      score: { ...score },
      you: {
        x: mouse.x,
        y: mouse.y,
        carrying: mouse.carrying,
        inHole: mouse.inHole,
        tunneling: mouse.tunneling ? { ...mouse.tunneling } : null,
        heavy,
      },
      cat: catSeen,
      bell,
      bellLoud,
      visible: mouseVis,
      cheese: cheese.map((c) => c.slice()),
      events,
    };

    // ------------------------------------------------- los dos bots deciden a la vez
    const catRes = catAI.act(catObs);
    const mouseRes = mouseAI.act(mouseObs);
    const ca = catRes.action;
    const ma = mouseRes.action;
    const newEvents = [];

    // ------------------------------------------------------- movimiento del ratón
    const mOld = { x: mouse.x, y: mouse.y };
    const mouseWasOnFloor = !mouseHidden;
    if (mouse.tunneling) {
      mouse.tunneling.turnsLeft--;
      if (mouse.tunneling.turnsLeft <= 0) {
        const to = mouse.tunneling.to;
        mouse.x = map.holes[to].x;
        mouse.y = map.holes[to].y;
        mouse.inHole = to;
        mouse.tunneling = null;
      }
    } else if (
      // Las reglas escriben túnel y soltar siempre con move 'STAY'. Exigimos eso mismo:
      // si el simulador fuera más permisivo que el juego real, un bug pasaría desapercibido.
      ma.move === 'STAY' &&
      mouse.inHole !== null &&
      ma.tunnel !== null &&
      ma.tunnel >= 0 &&
      ma.tunnel < map.holes.length &&
      ma.tunnel !== mouse.inHole
    ) {
      const from = map.holes[mouse.inHole];
      const to = map.holes[ma.tunnel];
      const tiles = Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
      mouse.tunneling = { to: ma.tunnel, turnsLeft: Math.max(1, Math.ceil(tiles / params.tunnelSpeed)) };
      mouse.inHole = null;
    } else if (ma.move === 'STAY' && ma.drop && mouse.carrying && mouse.inHole === null) {
      cheese.push([mouse.x, mouse.y]);
      mouse.carrying = false;
      mouse.noPickupTile = key(mouse.x, mouse.y);
      newEvents.push({ type: 'dropped', x: mouse.x, y: mouse.y });
    } else if (ma.move !== 'STAY' && !heavy) {
      const nx = mouse.x + DIRS[ma.move][0];
      const ny = mouse.y + DIRS[ma.move][1];
      if (tile(nx, ny) !== '#') {
        mouse.x = nx;
        mouse.y = ny;
        mouse.inHole = tile(nx, ny) === 'H' ? holeAt(nx, ny) : null;
      }
    }

    // -------------------------------------------------------- movimiento del gato
    const cOld = { x: cat.x, y: cat.y };
    const catPath = []; // casillas que el gato pisó este turno (2 si esprintó)
    let sprinted = false;
    if (ca.move !== 'STAY') {
      const [dx, dy] = DIRS[ca.move];
      sprinted = ca.sprint && cat.stamina >= params.sprintCost;
      const steps = sprinted ? 2 : 1;
      for (let s = 0; s < steps; s++) {
        if (!catCanStand(cat.x + dx, cat.y + dy)) break;
        cat.x += dx;
        cat.y += dy;
        catPath.push([cat.x, cat.y]);
      }
      if (sprinted) cat.stamina -= params.sprintCost;
      cat.facing = ca.move;
    }
    if (!sprinted) cat.stamina = Math.min(params.staminaMax, cat.stamina + params.staminaRegen);
    if (ca.look) cat.facing = ca.look;
    cat.sprinted = sprinted;

    // --------------------------------------------------------------- captura
    // Caza si terminan en la misma casilla, si el sprint pasó por encima del ratón,
    // o si se cruzaron (intercambiaron casillas).
    const onPath = (x, y) => catPath.some((p) => p[0] === x && p[1] === y);
    const mouseOnFloor = mouse.inHole === null && mouse.tunneling === null;
    let caught = false;
    if (mouseOnFloor) {
      if (mouse.x === cat.x && mouse.y === cat.y) caught = true;
      else if (onPath(mouse.x, mouse.y)) caught = true;
      else if (mouseWasOnFloor && onPath(mOld.x, mOld.y) && mouse.x === cOld.x && mouse.y === cOld.y) caught = true;
    }

    if (caught) {
      score.cat += rules.catchPoints;
      if (mouse.carrying) pendingSpawns.push(turn + params.cheeseRespawn); // el queso se pierde
      const respawnHole = randInt(rng, 0, map.holes.length - 1);
      newEvents.push({ type: 'caught', x: mouse.x, y: mouse.y, respawnHole });
      Object.assign(mouse, {
        x: map.holes[respawnHole].x,
        y: map.holes[respawnHole].y,
        carrying: false,
        inHole: respawnHole,
        tunneling: null,
        noPickupTile: null,
      });
    } else {
      // Entrega: entrar a cualquier agujero con queso.
      if (mouse.inHole !== null && mouse.carrying) {
        mouse.carrying = false;
        score.mouse += rules.cheesePoints;
        newEvents.push({ type: 'delivered', hole: mouse.inHole });
        pendingSpawns.push(turn + params.cheeseRespawn);
      }
      // Recoger: pisar un queso sin llevar otro.
      const here = key(mouse.x, mouse.y);
      if (mouse.noPickupTile && mouse.noPickupTile !== here) mouse.noPickupTile = null;
      if (mouseOnFloor && !mouse.carrying && mouse.noPickupTile !== here) {
        const idx = cheese.findIndex((c) => c[0] === mouse.x && c[1] === mouse.y);
        if (idx !== -1) {
          cheese.splice(idx, 1);
          mouse.carrying = true;
          newEvents.push({ type: 'pickup', x: mouse.x, y: mouse.y });
        }
      }
    }

    // ------------------------------------------------------------------ olor
    for (let i = 0; i < scent.length; i++) scent[i] = Math.max(0, scent[i] - 1 / params.scentLife);
    if (mouse.inHole === null && mouse.tunneling === null) scent[mouse.y * W + mouse.x] = 1;

    // ---------------------------------------------- impuesto por esconderse
    if (mouse.inHole !== null || mouse.tunneling !== null) {
      hiddenTurns++;
      if (hiddenTurns % rules.hidingTaxEvery === 0) {
        score.cat += 1;
        newEvents.push({ type: 'hidingTax' });
      }
    }

    // ------------------------------------------------------------ queso nuevo
    for (let i = pendingSpawns.length - 1; i >= 0; i--) {
      if (pendingSpawns[i] <= turn) {
        pendingSpawns.splice(i, 1);
        spawnCheese();
        newEvents.push({ type: 'cheeseSpawned' });
      }
    }

    if (record) {
      frames.push({
        turn,
        cat: { x: cat.x, y: cat.y, facing: cat.facing, stamina: cat.stamina },
        mouse: { x: mouse.x, y: mouse.y, carrying: mouse.carrying, inHole: mouse.inHole, tunneling: mouse.tunneling },
        cheese: cheese.map((c) => c.slice()),
        catVisible: catVis,
        scent: scentObs,
        score: { ...score },
        bell,
        catAction: ca,
        mouseAction: ma,
        catLogs: catRes.logs,
        mouseLogs: mouseRes.logs,
        catError: catRes.error,
        mouseError: mouseRes.error,
        events: newEvents,
      });
    }
    events = newEvents;
  }

  return { score, catStats: catAI.stats, mouseStats: mouseAI.stats, frames };
}

// Distancia en pasos desde varias casillas de origen a todas las demás (BFS).
function bfsDistances(W, H, sources, canWalk) {
  const dist = new Int32Array(W * H).fill(-1);
  const queue = [];
  for (const [x, y] of sources) {
    dist[y * W + x] = 0;
    queue.push([x, y]);
  }
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of Object.values(DIRS)) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || dist[ny * W + nx] !== -1 || !canWalk(nx, ny)) continue;
      dist[ny * W + nx] = dist[y * W + x] + 1;
      queue.push([nx, ny]);
    }
  }
  return dist;
}

// Un partido = dos piernas en la misma casa con los mismos números:
// gato A vs ratón B, y después gato B vs ratón A.
// opts.realMaps: lista de casas reales; si viene, se juega en una de ellas en vez de
// generar una casa al azar.
function runMatch(botA, botB, seed, opts = {}) {
  const rng = makeRng(seed);
  const map = opts.realMaps && opts.realMaps.length
    ? opts.realMaps[seed % opts.realMaps.length]
    : generateMap(rng, opts.theme);
  const params = randomParams(rng);
  const rules = { ...RULES };
  const leg1 = runLeg({ map, params, rules, catBot: botA, mouseBot: botB, seed: seed * 7 + 1, record: opts.record });
  const leg2 = runLeg({ map, params, rules, catBot: botB, mouseBot: botA, seed: seed * 7 + 2, record: opts.record });
  return {
    seed,
    map,
    params,
    legs: [leg1, leg2],
    scoreA: leg1.score.cat + leg2.score.mouse,
    scoreB: leg2.score.cat + leg1.score.mouse,
  };
}

module.exports = { runMatch, runLeg, randomParams, RULES };
