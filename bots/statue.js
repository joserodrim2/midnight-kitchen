// Rival de prueba: el gato se queda quieto todo el partido (vimos gatos así en los logs
// reales: Agustin, 24/11). Mirando a su alrededor. El ratón no tiene excusa para no sumar.
// Como ratón, va al queso más cercano como greedy (no importa para la prueba).
function createBot(setup) {
  const turnRight = { N: 'E', E: 'S', S: 'W', W: 'N' };
  if (setup.role === 'cat') {
    return function act(obs) {
      return { move: 'STAY', look: turnRight[obs.you.facing] };
    };
  }
  return function act() {
    return 'STAY';
  };
}
