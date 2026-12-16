// Painel do planejador, do administrador e do gestor (este só olha).
import { el, mount } from '../../base/dom.js';
import { credito } from '../../base/ui.js';
import { initials } from '../../base/format.js';
import { ic } from '../../lib/icones.js';
import { assinar } from '../../lib/banco.js';
import { assinarUsuarios } from '../../lib/acesso.js';
import { calcular, checklists } from '../../lib/calculo.js';
import { PAPEIS } from '../../data/obra.js';
import { chipSinc } from '../../components/sinc.js';
import { chipPasta } from '../../components/pastaCartao.js';
import { abrirTrocarSenha } from '../../components/trocarSenha.js';
import { iniciarPasta, aoMudarPasta } from '../../lib/pasta.js';
import { paginaVisao } from './Visao.js';
import { paginaMapa } from './Mapa.js';
import { paginaCurva } from './Curva.js';
import { paginaRdo } from './Rdo.js';
import { paginaChecklists } from './Checklists.js';
import { paginaLancamentos } from './Lancamentos.js';
import { paginaAprovacoes } from './Aprovacoes.js';
import { paginaDesvios } from './Desvios.js';
import { paginaConfig } from './Config.js';
import { paginaDocumentos } from './Documentos.js';
import { paginaUsuarios } from './Usuarios.js';
import { hoje } from '../../lib/datas.js';

const TODAS = [
  { id: 'visao', nome: 'Visão geral', icone: ic.grid(18), sub: 'Bateria em tempo real', pagina: paginaVisao },
  { id: 'mapa', nome: 'Mapa visual', icone: ic.mapa(18), sub: 'Andaime, demolição, assentamento e revestimento de cada primária', pagina: paginaMapa },
  { id: 'curva', nome: 'Curva S', icone: ic.curva(18), sub: 'Previsto da planilha × realizado, semana a semana, como no Excel', pagina: paginaCurva },
  { id: 'rdo', nome: 'RDO', icone: ic.diario(18), sub: 'Relatório diário, montado pelos lançamentos e pelo diário do campo', pagina: paginaRdo },
  { id: 'checklists', nome: 'Checklists', icone: ic.camera(18), sub: 'Fotos de entrega dos fornos e relação para a medição', pagina: paginaChecklists },
  { id: 'documentos', nome: 'Documentos', icone: ic.documento(18), sub: 'PDFs e planilhas de controle preenchidas pelo app', pagina: paginaDocumentos },
  { id: 'lancamentos', nome: 'Lançamentos', icone: ic.list(18), sub: 'Tudo o que o campo lançou', pagina: paginaLancamentos },
  { id: 'aprovacoes', nome: 'Correções', icone: ic.pedido(18), sub: 'Pedidos de correção do campo', pagina: paginaAprovacoes, gestao: true },
  { id: 'desvios', nome: 'Desvios', icone: ic.alert(18), sub: 'Motivos de baixa aderência', pagina: paginaDesvios },
  { id: 'usuarios', nome: 'Usuários', icone: ic.usuarios(18), sub: 'Quem entra no app e com qual papel', pagina: paginaUsuarios, admin: true },
  { id: 'config', nome: 'Configuração', icone: ic.engrenagem(18), sub: 'Numeração do RDO, peso das etapas e base da planilha', pagina: paginaConfig, gestao: true }
];

export function montarPainel(root, { perfil, menuDemo, trocarVisao }) {
  const papel = PAPEIS[perfil.papel] || {};
  const leitura = Boolean(papel.somenteLeitura);
  const NAV = TODAS.filter((n) => (!n.gestao || papel.gestao) && (!n.admin || papel.admin));
  let rota = NAV.find((n) => n.id === location.hash.slice(2)) ? location.hash.slice(2) : 'visao';
  let usuarios = [];
  let calc = null;
  let mudou = new Set();
  let nivelAnterior = null;
  let pendente = false;
  let diaDesenhado = null;
  let rotaDesenhada = null;

  const conteudo = el('div', { class: 'desktop-content' });
  const titulo = el('h1', {}, '');
  const subtitulo = el('p', { class: 'fraco', style: { fontSize: '13px' } }, '');
  const links = {};
  const badges = {
    aprovacoes: el('span', { class: 'badge badge-warn', style: { display: 'none' } }, '0'),
    checklists: el('span', { class: 'badge badge-info', style: { display: 'none' } }, '0'),
    usuarios: el('span', { class: 'badge badge-warn', style: { display: 'none' } }, '0')
  };
  const sinc = chipSinc();
  const pasta = chipPasta((r) => (location.hash = `/${r}`));
  const nav = el('nav', { class: 'sidebar-nav', 'aria-label': 'Páginas do painel' }, NAV.map((n) => {
    const b = el('button', { class: 'sidebar-link', type: 'button', title: n.nome, onclick: () => (location.hash = `/${n.id}`) }, [el('span', { class: 'sidebar-icon', html: n.icone }), el('span', { class: 'sidebar-label' }, n.nome), badges[n.id] || null]);
    links[n.id] = b;
    return b;
  }));

  const MENU = 'prim.menu';
  let recolhido;
  try {
    recolhido = (localStorage.getItem(MENU) || (innerWidth < 1200 ? 'recolhido' : 'aberto')) === 'recolhido';
  } catch {
    recolhido = innerWidth < 1200;
  }
  const alternar = el('button', { class: 'sidebar-toggle', type: 'button', onclick: () => recolher(!recolhido) });

  // bloco da conta (nome, ver app de campo, trocar senha, sair): começa fechado
  const CONTA = 'prim.menu.conta';
  let contaAberta = false;
  try {
    contaAberta = localStorage.getItem(CONTA) === 'aberta';
  } catch {
    /* sem armazenamento: começa fechado */
  }
  const seta = el('span', { class: 'sidebar-seta sidebar-label', html: ic.chevronLeft(16) });
  const botaoConta = el('button', { class: 'sidebar-user', type: 'button', title: perfil.nome, onclick: () => abrirConta(!contaAberta) }, [
    el('span', { class: 'avatar' }, initials(perfil.nome)),
    el('div', { class: 'sidebar-label' }, [el('div', { class: 'sidebar-user-name' }, perfil.nome), el('div', { class: 'sidebar-user-role' }, PAPEIS[perfil.papel].nome)]),
    seta
  ]);
  const rodape = el('div', { class: 'sidebar-footer' }, [
    botaoConta,
    el('div', { class: 'sidebar-conta', id: 'sidebar-conta' }, [
      trocarVisao ? el('button', { class: 'btn btn-outline btn-sm btn-block', title: 'Ver o app como o campo vê', type: 'button', onclick: () => trocarVisao('campo') }, [el('span', { class: 'sidebar-icon', html: ic.clock(15) }), el('span', { class: 'sidebar-label' }, 'Ver app de campo')]) : null,
      el('button', { class: 'btn btn-ghost btn-sm btn-block', title: 'Trocar minha senha', type: 'button', onclick: abrirTrocarSenha }, [el('span', { class: 'sidebar-icon', html: ic.key(15) }), el('span', { class: 'sidebar-label' }, 'Trocar senha')]),
      el('button', { class: 'btn btn-ghost btn-sm btn-block', title: 'Sair', type: 'button', onclick: () => window.dispatchEvent(new CustomEvent('prim:sair')) }, [el('span', { class: 'sidebar-icon', html: ic.logout(15) }), el('span', { class: 'sidebar-label' }, 'Sair')]),
      credito('credito-sidebar')
    ])
  ]);
  botaoConta.setAttribute('aria-controls', 'sidebar-conta');
  function abrirConta(v) {
    contaAberta = v;
    rodape.classList.toggle('conta-aberta', v);
    botaoConta.setAttribute('aria-expanded', String(v));
    try {
      localStorage.setItem(CONTA, v ? 'aberta' : 'fechada');
    } catch {
      /* sem armazenamento: vale até recarregar */
    }
  }
  abrirConta(contaAberta);
  const shell = el('div', { class: 'desktop-shell' }, [
    el('aside', { class: 'desktop-sidebar' }, [
      el('div', { class: 'sidebar-brand' }, [el('div', { class: 'sidebar-brand-text' }, [el('div', { class: 'marca' }, 'Primárias'), el('div', { class: 'marca-tag' }, 'REFRAMAX · Coqueria')]), alternar]),
      nav,
      rodape
    ]),
    el('main', { class: 'desktop-main' }, [
      el('div', { class: 'desktop-topbar' }, [
        el('div', {}, [titulo, subtitulo]),
        el('div', { class: 'topo-acoes' }, [
          leitura ? el('span', { class: 'somente-leitura' }, [el('span', { html: ic.olho(14), style: { display: 'inline-flex' } }), 'Só leitura']) : null,
          pasta.no,
          sinc.no,
          el('span', { class: 'ao-vivo' }, 'ao vivo'),
          menuDemo ? el('button', { class: 'demo-pilula', type: 'button', onclick: menuDemo }, [el('span', { class: 'vivo' }), 'Demonstração']) : null
        ])
      ]),
      conteudo
    ])
  ]);
  mount(root, [shell]);
  recolher(recolhido);

  function recolher(v) {
    recolhido = v;
    shell.classList.toggle('menu-recolhido', v);
    alternar.innerHTML = v ? ic.menu(18) : ic.chevronLeft(18);
    alternar.setAttribute('aria-label', v ? 'Abrir menu' : 'Recolher menu');
    try {
      localStorage.setItem(MENU, v ? 'recolhido' : 'aberto');
    } catch {
      /* sem armazenamento */
    }
  }

  const aoMudarHash = () => {
    const r = location.hash.slice(2);
    rota = NAV.find((n) => n.id === r) ? r : 'visao';
    window.scrollTo({ top: 0 });
    desenhar();
  };
  window.addEventListener('hashchange', aoMudarHash);
  const digitando = () => conteudo.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  conteudo.addEventListener('focusout', () => pendente && setTimeout(() => !digitando() && desenhar(), 0));

  const pararUsuarios = papel.admin ? assinarUsuarios((lista) => {
    usuarios = lista;
    if (calc && !digitando()) desenhar();
    else if (calc) pendente = true;
  }) : null;

  // pasta primarias: só o planejador e o administrador leem e gravam as planilhas
  const pararPasta = papel.gestao && !leitura ? aoMudarPasta(() => {
    pasta.atualizar();
    if (calc && ['documentos', 'rdo'].includes(rota) && !digitando()) desenhar();
  }) : null;
  if (pararPasta) iniciarPasta(() => calc);

  const parar = assinar((estado) => {
    sinc.atualizar(estado);
    calc = calcular(estado);
    // o indicador da pasta mostra o que ainda não foi para as planilhas
    if (pararPasta) pasta.atualizar();
    mudou = new Set();
    if (nivelAnterior) calc.nivel.forEach((n, i) => n > nivelAnterior[i] && mudou.add(i));
    nivelAnterior = calc.nivel.slice();
    if (digitando()) pendente = true;
    else desenhar();
  });

  function desenhar() {
    pendente = false;
    diaDesenhado = hoje();
    const n = NAV.find((x) => x.id === rota);
    titulo.textContent = n.nome;
    subtitulo.textContent = n.sub;
    Object.entries(links).forEach(([id, b]) => b.classList.toggle('active', id === rota));
    const pedidos = calc.estado.correcoes.filter((c) => c.status === 'pendente').length;
    const ckEnviados = Object.values(checklists(calc)).filter((c) => c.status === 'enviado').length;
    badges.aprovacoes.style.display = pedidos ? 'inline-flex' : 'none';
    badges.aprovacoes.textContent = String(pedidos);
    badges.checklists.style.display = ckEnviados ? 'inline-flex' : 'none';
    badges.checklists.textContent = String(ckEnviados);
    const novos = usuarios.filter((u) => u.status === 'pendente').length;
    badges.usuarios.style.display = novos ? 'inline-flex' : 'none';
    badges.usuarios.textContent = String(novos);
    const ctx = { calc, perfil, leitura, admin: Boolean(papel.admin), usuarios, mudou, redesenhar: () => desenhar(), ir: (r) => (location.hash = `/${r}`) };
    const pagina = el('div', { class: rotaDesenhada === rota ? 'painel-pagina sem-entrada' : 'painel-pagina' }, n.pagina(ctx));
    rotaDesenhada = rota;
    mount(conteudo, [pagina]);
  }

  // painel aberto de um dia para o outro: a visão, o RDO e as metas passam
  // para o dia novo sem esperar um lançamento
  const aoVirarODia = () => {
    if (document.hidden || !calc || diaDesenhado === hoje()) return;
    if (digitando()) pendente = true;
    else desenhar();
  };
  document.addEventListener('visibilitychange', aoVirarODia);
  const relogio = setInterval(aoVirarODia, 60000);

  return () => {
    parar();
    pararUsuarios?.();
    pararPasta?.();
    window.removeEventListener('hashchange', aoMudarHash);
    document.removeEventListener('visibilitychange', aoVirarODia);
    clearInterval(relogio);
  };
}
