// Qué casillas ve cada animal.
// Paredes (#) y agujeros (H) bloquean la vista. Las reglas no dicen la forma exacta
// del campo visual del gato; usamos un cono de 90° hacia donde mira, más las 8
// casillas que lo rodean.

function blocksSight(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return true;
  const t = map.rows[y][x];
  return t === '#' || t === 'H';
}

// Línea de visión con el algoritmo de Bresenham: recorre las casillas que hay entre
// (x0,y0) y (x1,y1). Si alguna casilla intermedia bloquea, no se ve el destino.
// El destino en sí se puede ver aunque sea pared (vemos la pared).
function lineOfSight(map, x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  while (true) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0) && blocksSight(map, x, y)) return false;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

const FORWARD = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

function catVisibleTiles(map, cx, cy, facing, range) {
  const [fx, fy] = FORWARD[facing];
  const out = [];
  for (let y = cy - range; y <= cy + range; y++) {
    for (let x = cx - range; x <= cx + range; x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const dx = x - cx;
      const dy = y - cy;
      const near = Math.max(Math.abs(dx), Math.abs(dy)) <= 1; // las 8 casillas de alrededor
      const forward = dx * fx + dy * fy; // cuántas casillas hacia adelante
      const side = Math.abs(dx * fy - dy * fx); // cuántas casillas hacia el costado
      const inCone = forward >= 1 && side <= forward && dx * dx + dy * dy <= range * range;
      if ((near || inCone) && lineOfSight(map, cx, cy, x, y)) out.push([x, y]);
    }
  }
  return out;
}

// El ratón ve en todas direcciones, en un círculo de radio `range`.
function mouseVisibleTiles(map, mx, my, range) {
  const out = [];
  for (let y = my - range; y <= my + range; y++) {
    for (let x = mx - range; x <= mx + range; x++) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const dx = x - mx;
      const dy = y - my;
      if (dx * dx + dy * dy <= range * range && lineOfSight(map, mx, my, x, y)) out.push([x, y]);
    }
  }
  return out;
}

module.exports = { catVisibleTiles, mouseVisibleTiles, lineOfSight };
