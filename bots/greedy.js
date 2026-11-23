// Rival de prueba "codicioso": la estrategia más obvia, sin memoria ni trucos.
// Gato: persigue al ratón si lo ve; si no, va al olor más fuerte; si no, vigila un queso.
// Ratón: va al queso más cercano, lo lleva al agujero más cercano y huye si el gato está cerca.
function createBot(setup) {
  const { role, map } = setup;
  const W = map.width;
  const H = map.height;
  const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  const tile = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : map.rows[y][x]);
  const catCanWalk = (x, y) => tile(x, y) === '.' || tile(x, y) === 'T';
  const mouseCanWalk = (x, y) => tile(x, y) !== '#';

  // BFS: devuelve la primera dirección del camino más corto hacia la casilla objetivo
  // más cercana, o null si no hay camino.
  function firstStep(sx, sy, isGoal, canWalk) {
    const from = new Map([[`${sx},${sy}`, null]]);
    const queue = [[sx, sy]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      if (isGoal(x, y) && !(x === sx && y === sy)) {
        // Caminamos hacia atrás hasta el primer paso.
        let k = `${x},${y}`;
        while (true) {
          const [prevKey, dir] = from.get(k);
          if (prevKey === `${sx},${sy}`) return dir;
          k = prevKey;
        }
      }
      for (const d in DIRS) {
        const nx = x + DIRS[d][0];
        const ny = y + DIRS[d][1];
        const nk = `${nx},${ny}`;
        if (!from.has(nk) && canWalk(nx, ny)) {
          from.set(nk, [`${x},${y}`, d]);
          queue.push([nx, ny]);
        }
      }
    }
    return null;
  }

  if (role === 'cat') {
    let lastSeen = null;
    const turnOrder = ['N', 'E', 'S', 'W'];
    return function act(obs) {
      const { x, y } = obs.you;
      if (obs.mouse) lastSeen = [obs.mouse.x, obs.mouse.y];
      if (lastSeen && lastSeen[0] === x && lastSeen[1] === y) lastSeen = null;

      let target = lastSeen;
      let why = 'persigo';
      if (!target) {
        const smells = obs.scent.filter((s) => !(s[0] === x && s[1] === y)).sort((a, b) => b[2] - a[2]);
        if (smells.length) {
          target = [smells[0][0], smells[0][1]];
          why = 'huelo';
        }
      }
      if (!target && obs.cheese.length) {
        target = obs.cheese[0];
        why = 'vigilo queso';
      }

      const dir = target && firstStep(x, y, (a, b) => a === target[0] && b === target[1], catCanWalk);
      if (!dir) {
        // Sin destino: giro para mirar alrededor.
        const look = turnOrder[(turnOrder.indexOf(obs.you.facing) + 1) % 4];
        return { move: 'STAY', look, debug: 'miro alrededor' };
      }
      const dist = Math.abs(target[0] - x) + Math.abs(target[1] - y);
      return { move: dir, sprint: !!obs.mouse && dist >= 2 && dist <= 4, debug: `${why} ${target}` };
    };
  }

  const isHole = (x, y) => tile(x, y) === 'H';
  return function act(obs) {
    const me = obs.you;
    if (me.tunneling) return 'STAY';
    const cat = obs.cat;
    const catNear = cat && Math.abs(cat.x - me.x) + Math.abs(cat.y - me.y) <= 3;

    if (me.inHole !== null) {
      if (catNear) return { move: 'STAY', debug: 'me escondo' };
      const h = map.holes[me.inHole];
      const dir = Object.keys(DIRS).find((d) => h.x + DIRS[d][0] === h.entrance.x && h.y + DIRS[d][1] === h.entrance.y);
      return { move: dir, debug: 'salgo' };
    }
    if (me.carrying || catNear) {
      return { move: firstStep(me.x, me.y, isHole, mouseCanWalk) || 'STAY', debug: catNear ? 'huyo' : 'llevo queso' };
    }
    if (obs.cheese.length) {
      const isCheese = (x, y) => obs.cheese.some((c) => c[0] === x && c[1] === y);
      return { move: firstStep(me.x, me.y, isCheese, mouseCanWalk) || 'STAY', debug: 'voy al queso' };
    }
    return 'STAY';
  };
}
