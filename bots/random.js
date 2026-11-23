// Rival de prueba: se mueve al azar. Si nuestro bot no le gana siempre, algo anda mal.
function createBot(setup) {
  const moves = ['N', 'S', 'E', 'W'];
  return function act(obs) {
    return moves[Math.floor(Math.random() * moves.length)];
  };
}
