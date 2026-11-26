// Rival de prueba: el gato "que planta". Copia lo que nos hicieron Lucas e Imanol en los logs
// reales de la v6.2: cuando ve al ratón cerca, no intenta atraparlo (un ratón que esquiva no se
// deja), se sienta en diagonal entre el ratón y su agujero más cercano y espera. El ratón
// queda sin poder volver a casa y el partido se le va sin puntos.
// Si el ratón lleva queso (pesado, no puede esquivar), sí lo ataca con sprint.
// Como ratón, se queda quieto (no importa para las pruebas).
function createBot(setup) {
  const { map } = setup;
  const W = map.width;
  const H = map.height;
  const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  const catWalk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && (map.rows[y][x] === '.' || map.rows[y][x] === 'T');
  const mouseWalk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && map.rows[y][x] !== '#';

  function bfs(sx, sy, walk) {
    const dist = new Map([[`${sx},${sy}`, 0]]);
    const queue = [[sx, sy]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const d in DIRS) {
        const nx = x + DIRS[d][0];
        const ny = y + DIRS[d][1];
        if (walk(nx, ny) && !dist.has(`${nx},${ny}`)) {
          dist.set(`${nx},${ny}`, dist.get(`${x},${y}`) + 1);
          queue.push([nx, ny]);
        }
      }
    }
    return dist;
  }

  function stepTo(you, tx, ty, wantSprint) {
    const from = bfs(tx, ty, catWalk);
    let move = 'STAY';
    let best = from.get(`${you.x},${you.y}`) ?? 999;
    for (const d in DIRS) {
      const k = `${you.x + DIRS[d][0]},${you.y + DIRS[d][1]}`;
      if (from.has(k) && from.get(k) < best) {
        best = from.get(k);
        move = d;
      }
    }
    let sprint = false;
    if (wantSprint && move !== 'STAY') {
      const x2 = you.x + 2 * DIRS[move][0];
      const y2 = you.y + 2 * DIRS[move][1];
      sprint = catWalk(x2, y2) && ((from.get(`${x2},${y2}`) ?? 999) < best || best === 0);
    }
    return { move, sprint };
  }

  if (setup.role !== 'cat') return () => 'STAY';

  let lastSeen = null;
  return function act(obs) {
    const you = obs.you;
    if (obs.events.some((e) => e.type === 'caught' || e.type === 'delivered')) lastSeen = null;
    if (obs.mouse) lastSeen = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn, carrying: obs.mouse.carrying };
    if (lastSeen && obs.turn - lastSeen.turn <= 8) {
      const m = lastSeen;
      const d = Math.abs(m.x - you.x) + Math.abs(m.y - you.y);
      if (m.carrying || d > 4) return stepTo(you, m.x, m.y, you.stamina >= 4);
      // Plantarlo: la diagonal del ratón más cercana a su agujero más cercano.
      const fromMouse = bfs(m.x, m.y, mouseWalk);
      let hole = map.holes[0];
      for (const h of map.holes) if ((fromMouse.get(`${h.x},${h.y}`) ?? 999) < (fromMouse.get(`${hole.x},${hole.y}`) ?? 999)) hole = h;
      const fromHole = bfs(hole.x, hole.y, mouseWalk);
      let spot = null;
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = m.x + dx;
        const y = m.y + dy;
        if (!catWalk(x, y)) continue;
        const v = fromHole.get(`${x},${y}`) ?? 999;
        if (!spot || v < spot[2]) spot = [x, y, v];
      }
      if (!spot) return stepTo(you, m.x, m.y, false);
      // Ya en la diagonal: quietos, mirando al ratón (si no, lo perdemos de vista).
      const dx = m.x - you.x;
      const dy = m.y - you.y;
      const look = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
      if (spot[0] === you.x && spot[1] === you.y) return { move: 'STAY', look };
      return stepTo(you, spot[0], spot[1], false);
    }
    // Sin verlo: al queso más cercano (por ahí pasa el ratón).
    if (!obs.cheese.length) return { move: 'STAY' };
    const fromMe = bfs(you.x, you.y, catWalk);
    let best = obs.cheese[0];
    for (const c of obs.cheese) if ((fromMe.get(`${c[0]},${c[1]}`) ?? 999) < (fromMe.get(`${best[0]},${best[1]}`) ?? 999)) best = c;
    return stepTo(you, best[0], best[1], false);
  }
}
