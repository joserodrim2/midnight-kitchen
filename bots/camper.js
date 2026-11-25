// Rival de prueba: el gato "campero". Se sienta a 3 pasos de la puerta del agujero donde
// está (o reapareció) el ratón y la mira. Vimos gatos así en los logs reales (Bruno, Lucas):
// nuestro ratón se quedaba escondido cientos de turnos y regalaba el impuesto.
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

  if (setup.role !== 'cat') return () => 'STAY';

  let hole = 0; // agujero que vigilamos
  let spot = null; // casilla donde nos sentamos
  return function act(obs) {
    for (const e of obs.events) {
      if (e.type === 'caught') hole = e.respawnHole;
      if (e.type === 'delivered') hole = e.hole;
    }
    const door = map.holes[hole].entrance;
    const fromDoor = bfs(door.x, door.y);
    // La casilla a 3 pasos de la puerta más cercana a nosotros.
    if (!spot || fromDoor.get(`${spot[0]},${spot[1]}`) !== 3) {
      let best = null;
      for (const [k, d] of fromDoor) {
        if (d !== 3) continue;
        const [x, y] = k.split(',').map(Number);
        const mine = Math.abs(x - obs.you.x) + Math.abs(y - obs.you.y);
        if (!best || mine < best[2]) best = [x, y, mine];
      }
      spot = best ? [best[0], best[1]] : [door.x, door.y];
    }
    if (obs.mouse) {
      // Si lo vemos cerca, lo perseguimos.
      const fromMouse = bfs(obs.mouse.x, obs.mouse.y);
      let move = 'STAY';
      let bestD = fromMouse.get(`${obs.you.x},${obs.you.y}`) ?? 999;
      for (const d in DIRS) {
        const k = `${obs.you.x + DIRS[d][0]},${obs.you.y + DIRS[d][1]}`;
        if (fromMouse.has(k) && fromMouse.get(k) < bestD) {
          bestD = fromMouse.get(k);
          move = d;
        }
      }
      return { move };
    }
    // Ir al lugar de vigilancia y mirar hacia la puerta.
    const fromSpot = bfs(spot[0], spot[1]);
    let move = 'STAY';
    let bestD = fromSpot.get(`${obs.you.x},${obs.you.y}`) ?? 999;
    for (const d in DIRS) {
      const k = `${obs.you.x + DIRS[d][0]},${obs.you.y + DIRS[d][1]}`;
      if (fromSpot.has(k) && fromSpot.get(k) < bestD) {
        bestD = fromSpot.get(k);
        move = d;
      }
    }
    const dx = door.x - obs.you.x;
    const dy = door.y - obs.you.y;
    const look = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
    return { move, look };
  };
}
