// Avisa as telas no máximo uma vez por quadro. Ao abrir o app, o Firestore
// entrega cada coleção numa vez (lançamentos, configuração, base, RDOs...);
// sem juntar, a tela era recalculada e redesenhada a cada uma, várias vezes
// seguidas. O estado em si muda na hora: só o aviso espera o próximo quadro.
export function avisoPorQuadro(avisar) {
  let marcado = false;
  const agora = () => {
    marcado = false;
    avisar();
  };
  return () => {
    if (marcado) return;
    marcado = true;
    // com a aba escondida o navegador para os quadros: aí vai pelo relógio
    if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden) requestAnimationFrame(agora);
    else setTimeout(agora, 0);
  };
}
