// Rival de prueba: el gato "emboscador". Copia lo que hacen los gatos que más nos atrapan en
// los logs reales (APaggiHitta, Agustin, Bruno): se sienta quieto a unos 4 pasos de un queso,
// mirándolo y recuperando stamina, y cuando ve al ratón lo persigue esprintando en cadena.
// Si lo pierde de vista, sigue unos turnos hacia donde lo vio por última vez.
// Como ratón, se queda quieto (no importa para las pruebas).
function createBot(setup) {
  const { map } = setup;
  const W = map.width;
  const H = map.height;
  const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && (map.rows[y][x] === '.' || map.rows[y][x] === 'T');

  function bfs(sx, sy) {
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

  // Paso hacia (tx, ty) y si conviene esprintar (las dos casillas en línea recta acercan).
  function stepTo(you, tx, ty, wantSprint) {
    const from = bfs(tx, ty);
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
      sprint = walk(x2, y2) && (from.get(`${x2},${y2}`) ?? 999) < best;
      if (best === 0) sprint = walk(x2, y2); // pegado: el sprint revisa las dos casillas
    }
    return { move, sprint };
  }

  if (setup.role !== 'cat') return () => 'STAY';

  let cheeseKey = null; // queso que vigilamos
  let spot = null;
  let lastSeen = null; // { x, y, turn }
  return function act(obs) {
    const you = obs.you;
    if (obs.events.some((e) => e.type === 'caught' || e.type === 'delivered')) lastSeen = null;
    if (obs.mouse) lastSeen = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
    if (lastSeen && obs.turn - lastSeen.turn <= 4 && (you.x !== lastSeen.x || you.y !== lastSeen.y)) {
      return stepTo(you, lastSeen.x, lastSeen.y, you.stamina >= 4);
    }
    if (!obs.cheese.length) return { move: 'STAY', look: 'N' };
    // Vigilamos el queso más cercano a nosotros; si desapareció, elegimos otro.
    if (!obs.cheese.some(([x, y]) => `${x},${y}` === cheeseKey)) {
      const fromMe = bfs(you.x, you.y);
      let best = obs.cheese[0];
      for (const c of obs.cheese) if ((fromMe.get(`${c[0]},${c[1]}`) ?? 999) < (fromMe.get(`${best[0]},${best[1]}`) ?? 999)) best = c;
      cheeseKey = `${best[0]},${best[1]}`;
      const fromCheese = bfs(best[0], best[1]);
      spot = null;
      for (const [k, d] of fromCheese) {
        if (d !== 4) continue;
        const [x, y] = k.split(',').map(Number);
        const mine = fromMe.get(k) ?? 999;
        if (!spot || mine < spot[2]) spot = [x, y, mine];
      }
      if (!spot) spot = [best[0], best[1], 0];
    }
    const [cx, cy] = cheeseKey.split(',').map(Number);
    const { move } = stepTo(you, spot[0], spot[1], false);
    const dx = cx - (you.x + (move === 'STAY' ? 0 : DIRS[move][0]));
    const dy = cy - (you.y + (move === 'STAY' ? 0 : DIRS[move][1]));
    const look = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
    return { move, look };
  };
}
