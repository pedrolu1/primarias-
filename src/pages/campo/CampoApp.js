// App do líder: Hoje, Mapa, Lançar, Fotos do checklist e Diário.
// Tudo funciona sem internet: o que for lançado fica no aparelho e sobe
// sozinho quando a conexão voltar (o chip no topo mostra isso).
import { el, mount } from '../../base/dom.js';
import { ic } from '../../lib/icones.js';
import { assinar } from '../../lib/banco.js';
import { calcular, numerosPessoa, checklists } from '../../lib/calculo.js';
import { initials } from '../../base/format.js';
import { abrirLancamento, mostrarBlocoAtivo } from '../../components/lancar.js';
import { chipSinc } from '../../components/sinc.js';
import { paginaHoje } from './Hoje.js';
import { paginaMapa } from './Mapa.js';
import { paginaFotos } from './Fotos.js';
import { paginaDiario } from './Diario.js';
import { paginaPerfil } from './Perfil.js';
import { retomarCamera } from '../../components/camera.js';
import { abrirChecklistFotos } from '../../components/checklistFotos.js';
import { FORNOS } from '../../data/obra.js';
import { toast } from '../../base/toast.js';
import { hoje } from '../../lib/datas.js';

const PAGINAS = { hoje: paginaHoje, mapa: paginaMapa, fotos: paginaFotos, diario: paginaDiario, perfil: paginaPerfil };

export function montarCampo(root, { perfil, menuDemo, trocarVisao }) {
  let rota = PAGINAS[location.hash.slice(2)] ? location.hash.slice(2) : 'hoje';
  let calc = null;
  let mudou = new Set();
  let nivelAnterior = null;
  let pendente = false;
  let diaDesenhado = null;

  const conteudo = el('main', { class: 'campo-conteudo entrando' });
  setTimeout(() => conteudo.classList.remove('entrando'), 600);
  const sinc = chipSinc();
  const perfilBotao = el('button', { class: 'perfil-botao', type: 'button', 'aria-label': 'Meu perfil', title: perfil.nome, onclick: () => ir('perfil') }, initials(perfil.nome));
  const navItens = {
    hoje: navItem('hoje', ic.casa(22), 'Hoje'),
    mapa: navItem('mapa', ic.mapa(22), 'Mapa'),
    fotos: navItem('fotos', ic.camera(22), 'Fotos'),
    diario: navItem('diario', ic.diario(22), 'Diário')
  };
  const fab = el('button', { class: 'fab', type: 'button', 'aria-label': 'Lançar', onclick: () => abrirLancamento({ perfil }), html: ic.plus(30) });

  mount(root, [
    el('div', { class: 'campo' }, [
      el('header', { class: 'campo-topo' }, [
        el('div', { class: 'marca marca-sm' }, 'Primárias'),
        menuDemo ? el('button', { class: 'demo-pilula', type: 'button', onclick: menuDemo }, [el('span', { class: 'vivo' }), 'Demo']) : null,
        sinc.no,
        perfilBotao
      ]),
      conteudo,
      el('nav', { class: 'campo-nav', 'aria-label': 'Navegação' }, [navItens.hoje, navItens.mapa, fab, navItens.fotos, navItens.diario])
    ])
  ]);

  function navItem(id, svg, rotulo) {
    return el('button', { class: 'nav-item', type: 'button', onclick: () => ir(id) }, [el('span', { html: svg, style: { display: 'inline-flex' } }), rotulo]);
  }

  function ir(r) {
    location.hash = `/${r}`;
  }
  const aoMudarHash = () => {
    const r = location.hash.slice(2);
    rota = PAGINAS[r] ? r : 'hoje';
    window.scrollTo({ top: 0 });
    // a animação de entrada só na troca de aba, não a cada atualização ao vivo
    conteudo.classList.add('entrando');
    desenhar();
    setTimeout(() => conteudo.classList.remove('entrando'), 500);
  };
  window.addEventListener('hashchange', aoMudarHash);

  // redesenha a cada mudança no banco, mas não enquanto alguém digita
  const digitando = () => conteudo.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  const aoSairDoCampo = () => pendente && setTimeout(() => !digitando() && desenhar(), 0);
  conteudo.addEventListener('focusout', aoSairDoCampo);

  const parar = assinar((estado) => {
    calc = calcular(estado);
    // primárias que avançaram desde o último desenho acendem no mapa
    mudou = new Set();
    if (nivelAnterior) calc.nivel.forEach((n, i) => n > nivelAnterior[i] && mudou.add(i));
    nivelAnterior = calc.nivel.slice();
    sinc.atualizar(estado);
    if (digitando()) pendente = true;
    else desenhar();
  });

  function desenhar() {
    pendente = false;
    diaDesenhado = hoje();
    const s = numerosPessoa(calc, perfil.uid);
    perfilBotao.classList.toggle('ativo', rota === 'perfil');
    Object.entries(navItens).forEach(([id, b]) => b.classList.toggle('ativo', id === rota));
    // fotos que esperam o líder: devolvidas e fornos concluídos sem checklist enviado
    const ck = checklists(calc);
    const aFazer = Object.values(ck).filter((c) => c.status === 'devolvido' || (c.concluidoEm && ['pendente', 'rascunho'].includes(c.status))).length;
    navItens.fotos.querySelector('.badge')?.remove();
    if (aFazer) navItens.fotos.appendChild(el('span', { class: 'badge' }, String(aFazer)));
    fab.classList.toggle('chamando', s.hojeEtapas === 0);
    const ctx = { calc, perfil, stats: s, mudou, ir, redesenhar: () => desenhar(), lancar: (etapa, fornoId) => abrirLancamento({ perfil, etapa, fornoId }), trocarVisao };
    mount(conteudo, PAGINAS[rota](ctx));
    mostrarBlocoAtivo(conteudo);
  }

  // O Android fechou o navegador com a câmera do celular aberta (falta de
  // memória) e o app abriu de novo do zero: volta ao checklist daquele forno.
  const volta = retomarCamera();
  if (volta && FORNOS.some((f) => f.id === volta.fid)) {
    abrirChecklistFotos(volta.fid, { perfil, modo: 'campo' });
    toast('O Android fechou o app enquanto a câmera do celular estava aberta, por falta de memória livre, e a foto não chegou. Tire de novo pela câmera do app.', 'info', 10000);
  }

  // o app ficou aberto de um dia para o outro (no celular, em segundo plano):
  // a tela de hoje e o diário passam para o dia novo sem esperar um lançamento
  const aoVirarODia = () => {
    if (document.hidden || !calc || diaDesenhado === hoje()) return;
    if (digitando()) pendente = true;
    else desenhar();
  };
  document.addEventListener('visibilitychange', aoVirarODia);
  const relogio = setInterval(aoVirarODia, 60000);

  return () => {
    parar();
    window.removeEventListener('hashchange', aoMudarHash);
    document.removeEventListener('visibilitychange', aoVirarODia);
    clearInterval(relogio);
  };
}
