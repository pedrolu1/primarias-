// Câmera dentro do app, para as fotos do checklist.
//
// Antes o app abria a câmera do celular, que é outro aplicativo. Com pouca
// memória livre (RAM, não o espaço de armazenamento), o Android fecha o
// navegador enquanto essa câmera está aberta. Na volta, o Chrome avisa
// "Devido à insuficiência de memória, não foi possível concluir a operação
// anterior" e a foto se perde. Aqui a imagem vem da câmera direto para a
// página, sem sair do app, e o Android não tem o que fechar.
//
// Se o navegador não deixar usar a câmera dentro do app, fica o botão para a
// câmera do celular. Nesse caminho o app guarda um lembrete: se o Android
// fechar o navegador, o app reabre no mesmo checklist e avisa o que houve.
import { el } from '../base/dom.js';
import { ic } from '../lib/icones.js';

const LEMBRETE = 'prim:camera-do-celular';
const VALIDADE = 15 * 60 * 1000;

/**
 * Abre a câmera e devolve a foto (Blob ou File), ou null se a pessoa desistir.
 * Chame dentro do toque no botão: sem câmera no navegador, abre direto a do
 * celular, e isso só funciona durante o toque.
 * lembrete: o que guardar para voltar à tela se o Android fechar o navegador
 * com a câmera do celular aberta (veja retomarCamera).
 */
export function tirarFoto({ titulo = 'Foto', detalhe = '', exemplo = null, lembrete = null } = {}) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return cameraDoCelular(lembrete);
  return new Promise((resolver) => abrir({ titulo, detalhe, exemplo, lembrete, resolver }));
}

/**
 * O lembrete deixado pela câmera do celular, se o Android fechou o navegador
 * com ela aberta há pouco (o app abriu de novo do zero). Lê uma vez só.
 */
export function retomarCamera() {
  try {
    const bruto = localStorage.getItem(LEMBRETE);
    localStorage.removeItem(LEMBRETE);
    const l = bruto ? JSON.parse(bruto) : null;
    return l && Date.now() - l.em < VALIDADE ? l : null;
  } catch {
    return null;
  }
}

function lembrar(lembrete) {
  try {
    if (lembrete) localStorage.setItem(LEMBRETE, JSON.stringify({ ...lembrete, em: Date.now() }));
  } catch {
    /* sem armazenamento: só não reabre a tela */
  }
}

function esquecer() {
  try {
    localStorage.removeItem(LEMBRETE);
  } catch {
    /* sem armazenamento */
  }
}

/** A câmera do celular (outro aplicativo), pelo campo de arquivo do navegador. */
function cameraDoCelular(lembrete) {
  return new Promise((resolver) => {
    let feito = false;
    const entrada = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'foto-entrada' });
    const acabar = (arquivo) => {
      if (feito) return;
      feito = true;
      esquecer();
      document.removeEventListener('visibilitychange', voltou);
      window.removeEventListener('pagehide', esquecer);
      entrada.remove();
      resolver(arquivo || null);
    };
    // a página voltou à tela: o navegador não foi fechado, o lembrete não serve
    const voltou = () => !document.hidden && esquecer();
    entrada.addEventListener('change', () => acabar(entrada.files?.[0]));
    entrada.addEventListener('cancel', () => acabar(null));
    document.addEventListener('visibilitychange', voltou);
    window.addEventListener('pagehide', esquecer);
    document.body.appendChild(entrada);
    lembrar(lembrete);
    entrada.click();
    // a câmera pode demorar: o campo some depois que a foto chega (ou em 10 min)
    setTimeout(() => acabar(null), 10 * 60 * 1000);
  });
}

/** Quanto a tela está girada (0, 90, 180 ou 270 graus). Com o app travado em pé, fica em 0. */
function anguloDaTela() {
  const a = screen.orientation?.angle;
  if (typeof a === 'number') return ((a % 360) + 360) % 360;
  return typeof window.orientation === 'number' ? (window.orientation + 360) % 360 : 0;
}

function abrir({ titulo, detalhe, exemplo, lembrete, resolver }) {
  let stream = null;
  let fim = false;
  let vez = 0; // cada pedido de câmera tem um número: resposta atrasada de um pedido velho é descartada
  let estado = 'abrindo';
  let lanterna = false;
  let giro = null; // ângulo do aparelho na mão; null = sem acelerômetro
  let virar = 0; // quanto girar a foto tirada para ficar em pé

  const video = el('video', { class: 'camera-video' });
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  const quadro = el('canvas', { class: 'camera-quadro', hidden: true });
  const aviso = el('div', { class: 'camera-aviso', role: 'status' }, 'Abrindo a câmera…');
  const base = el('div', { class: 'camera-base' });
  const raiz = el('div', { class: 'camera', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo }, [
    el('div', { class: 'camera-topo' }, [
      el('button', { type: 'button', class: 'camera-fechar', 'aria-label': 'Fechar a câmera', html: ic.x(22), onclick: () => sair(null) }),
      el('div', { class: 'camera-titulo' }, [el('strong', {}, titulo), detalhe ? el('small', {}, detalhe) : null]),
      exemplo ? el('img', { class: 'camera-exemplo', src: exemplo, alt: 'Exemplo de como enquadrar' }) : null
    ]),
    el('div', { class: 'camera-visor' }, [video, quadro, aviso]),
    base
  ]);

  // O app fica travado em pé. Se a pessoa deita o celular para fotografar, a
  // imagem da câmera continua em pé em relação à tela: o acelerômetro diz
  // como o aparelho está e a foto é girada na hora de guardar.
  const aoMover = (e) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    // quase deitado na horizontal (foto de cima ou de baixo): fica o último lado conhecido
    if (Math.max(Math.abs(g.x), Math.abs(g.y)) < 5.5) return;
    giro = Math.abs(g.x) > Math.abs(g.y) ? (g.x > 0 ? 90 : 270) : g.y > 0 ? 0 : 180;
  };
  // Esc fecha só a câmera, não o checklist que está atrás dela
  const tecla = (e) => {
    if (e.key !== 'Escape') return;
    e.stopImmediatePropagation();
    sair(null);
  };
  const aoVoltar = () => {
    if (fim) return;
    if (document.hidden) desligar();
    else if (estado === 'abrindo' || estado === 'mirando') ligar();
  };

  const botaoCelular = (texto, classe) => el('button', {
    type: 'button', class: classe,
    // dentro do toque: abre a câmera do celular e fecha esta
    onclick: () => sair(cameraDoCelular(lembrete))
  }, [el('span', { html: ic.camera(18) }), texto]);

  function mirar() {
    estado = 'mirando';
    aviso.hidden = true;
    quadro.hidden = true;
    video.hidden = false;
    const trilha = stream?.getVideoTracks()[0];
    const temLanterna = Boolean(trilha?.getCapabilities?.().torch);
    const disparo = el('button', { type: 'button', class: 'camera-disparo', 'aria-label': 'Tirar a foto', onclick: disparar });
    base.replaceChildren(
      el('div', { class: 'camera-lado' }, temLanterna
        ? el('button', { type: 'button', class: `camera-mini${lanterna ? ' ativo' : ''}`, 'aria-pressed': String(lanterna), onclick: alternarLanterna }, [el('span', { html: ic.bolt(18) }), 'Luz'])
        : null),
      disparo,
      el('div', { class: 'camera-lado' }, botaoCelular('Câmera do celular', 'camera-mini'))
    );
    disparo.focus();
  }

  function conferir() {
    estado = 'conferindo';
    const usar = el('button', { type: 'button', class: 'btn btn-brasa', onclick: guardar }, 'Usar esta foto');
    base.replaceChildren(
      el('button', { type: 'button', class: 'btn btn-ghost btn-lg camera-outra', onclick: outra }, 'Tirar outra'),
      usar
    );
    usar.focus();
  }

  function falhar(texto, { tentar = true } = {}) {
    estado = 'erro';
    desligar();
    video.hidden = true;
    quadro.hidden = true;
    aviso.hidden = false;
    aviso.textContent = texto;
    base.replaceChildren(...[
      tentar ? el('button', { type: 'button', class: 'btn btn-ghost btn-lg camera-outra', onclick: () => ligar() }, 'Tentar de novo') : null,
      botaoCelular('Abrir a câmera do celular', 'btn btn-brasa')
    ].filter(Boolean));
  }

  async function ligar() {
    const minha = ++vez;
    estado = 'abrindo';
    video.hidden = false;
    quadro.hidden = true;
    aviso.hidden = false;
    aviso.textContent = 'Abrindo a câmera…';
    base.replaceChildren();
    let s;
    try {
      s = await pedir();
    } catch (err) {
      if (minha === vez && !fim) falhar(...motivo(err));
      return;
    }
    if (minha !== vez || fim || document.hidden) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    lanterna = false;
    const trilha = s.getVideoTracks()[0];
    trilha?.addEventListener('ended', () => minha === vez && !fim && estado !== 'conferindo' && falhar('A câmera parou de responder.'));
    video.srcObject = s;
    try {
      await video.play();
    } catch {
      /* alguns navegadores começam a mostrar mesmo assim */
    }
    if (minha === vez && !fim) mirar();
  }

  async function pedir() {
    const md = navigator.mediaDevices;
    try {
      // 1920 px já sobra: a foto é guardada com o lado maior até 1600 px
      return await md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    } catch (err) {
      if (['NotAllowedError', 'SecurityError'].includes(err?.name)) throw err;
      return md.getUserMedia({ audio: false, video: true });
    }
  }

  function motivo(err) {
    const n = err?.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') {
      return ['O navegador não liberou a câmera para o app. Para tirar a foto aqui dentro, permita a câmera nas configurações do site no navegador. Ou use a câmera do celular.', { tentar: false }];
    }
    if (n === 'NotReadableError' || n === 'AbortError') return ['A câmera está ocupada por outro aplicativo. Feche o outro aplicativo e toque em "Tentar de novo".'];
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return ['Não achei a câmera deste aparelho.', { tentar: false }];
    return ['Não consegui abrir a câmera dentro do app.'];
  }

  function disparar() {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return; // a imagem ainda não chegou
    quadro.width = w;
    quadro.height = h;
    quadro.getContext('2d').drawImage(video, 0, 0, w, h);
    virar = giro == null ? 0 : (giro - anguloDaTela() + 360) % 360;
    video.pause();
    video.hidden = true;
    quadro.hidden = false;
    conferir();
  }

  function outra() {
    if (stream && stream.getVideoTracks()[0]?.readyState === 'live') {
      video.play().catch(() => {});
      mirar();
    } else {
      ligar();
    }
  }

  function guardar() {
    const final = virar ? girado(quadro, virar) : quadro;
    final.toBlob((blob) => {
      if (final !== quadro) final.width = final.height = 0;
      if (blob) sair(blob);
      else falhar('Não consegui guardar a foto. Tente de novo.');
    }, 'image/jpeg', 0.92);
  }

  function alternarLanterna(ev) {
    const trilha = stream?.getVideoTracks()[0];
    if (!trilha) return;
    const botao = ev.currentTarget;
    trilha.applyConstraints({ advanced: [{ torch: !lanterna }] }).then(() => {
      lanterna = !lanterna;
      botao.classList.toggle('ativo', lanterna);
      botao.setAttribute('aria-pressed', String(lanterna));
    }, () => {});
  }

  function desligar() {
    vez++;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }

  function sair(valor) {
    if (fim) return;
    fim = true;
    desligar();
    window.removeEventListener('devicemotion', aoMover);
    document.removeEventListener('keydown', tecla, true);
    document.removeEventListener('visibilitychange', aoVoltar);
    raiz.remove();
    quadro.width = quadro.height = 0;
    resolver(valor);
  }

  window.addEventListener('devicemotion', aoMover);
  document.addEventListener('keydown', tecla, true);
  document.addEventListener('visibilitychange', aoVoltar);
  document.body.appendChild(raiz);
  ligar();
}

/** Cópia do quadro girada em sentido anti-horário (90), de cabeça para baixo (180) ou horário (270). */
function girado(origem, graus) {
  const w = origem.width;
  const h = origem.height;
  const tela = document.createElement('canvas');
  const deitado = graus !== 180;
  tela.width = deitado ? h : w;
  tela.height = deitado ? w : h;
  const ctx = tela.getContext('2d');
  if (graus === 90) {
    // aparelho girado para a esquerda: o lado direito da imagem é o de cima
    ctx.translate(0, w);
    ctx.rotate(-Math.PI / 2);
  } else if (graus === 270) {
    ctx.translate(h, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(w, h);
    ctx.rotate(Math.PI);
  }
  ctx.drawImage(origem, 0, 0);
  return tela;
}
