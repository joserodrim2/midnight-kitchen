// Dibuja un turno en la terminal con colores ANSI.
//   C gato   m ratón   M ratón con queso   * queso
//   fondo azul = lo que ve el gato en este turno

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  red: '\x1b[31;1m',
  yellow: '\x1b[33;1m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  seen: '\x1b[44m',
};

function renderFrame(map, frame, catName, mouseName) {
  const seen = new Set(frame.catVisible.map(([x, y]) => `${x},${y}`));
  const cheese = new Set(frame.cheese.map(([x, y]) => `${x},${y}`));
  const lines = [];

  lines.push(
    `Turno ${frame.turn}  |  gato ${catName}: ${frame.score.cat}  -  ratón ${mouseName}: ${frame.score.mouse}` +
      `  |  stamina ${frame.cat.stamina}  |  campana ${frame.bell ?? '-'}`,
  );

  for (let y = 0; y < map.height; y++) {
    let line = '';
    for (let x = 0; x < map.width; x++) {
      const t = map.rows[y][x];
      let ch = t;
      let color = t === '#' ? COLORS.dim : t === 'H' ? COLORS.cyan : t === 'T' ? COLORS.green : '';
      if (cheese.has(`${x},${y}`)) {
        ch = '*';
        color = COLORS.yellow;
      }
      if (!frame.mouse.tunneling && frame.mouse.x === x && frame.mouse.y === y) {
        ch = frame.mouse.carrying ? 'M' : 'm';
        color = COLORS.yellow;
      }
      if (frame.cat.x === x && frame.cat.y === y) {
        ch = 'C';
        color = COLORS.red;
      }
      const bg = seen.has(`${x},${y}`) ? COLORS.seen : '';
      line += `${bg}${color}${ch}${COLORS.reset}`;
    }
    lines.push(line);
  }

  const describe = (a) => [a.move, a.sprint && 'sprint', a.look && `look ${a.look}`, a.tunnel !== null && a.tunnel !== undefined && `tunnel ${a.tunnel}`, a.drop && 'drop'].filter(Boolean).join(' ');
  lines.push(`Gato:  ${describe(frame.catAction)}  ${frame.catAction.debug || ''}${frame.catError ? `  ERROR ${frame.catError}` : ''}`);
  lines.push(`Ratón: ${describe(frame.mouseAction)}  ${frame.mouseAction.debug || ''}${frame.mouseError ? `  ERROR ${frame.mouseError}` : ''}`);
  if (frame.mouse.tunneling) lines.push(`(ratón en túnel hacia el agujero ${frame.mouse.tunneling.to})`);
  if (frame.events.length) lines.push(`Eventos: ${frame.events.map((e) => e.type).join(', ')}`);
  for (const l of [...frame.catLogs, ...frame.mouseLogs]) lines.push(`log: ${l}`);
  return lines.join('\n');
}

module.exports = { renderFrame };
