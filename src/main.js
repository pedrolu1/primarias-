import './styles/main.css';
import { el, mount } from './base/dom.js';
import { CREDITO } from './base/ui.js';
import { toast } from './base/toast.js';
import {
  observarAcesso, entrar, cadastrar, solicitarAcesso, sair, criarSenhaPropria, mensagemDeErro, matriculaValida,
  modoDemo, PERFIS_DEMO, entrarDemo, pedirNovaSenha, assumirComoDono, statusServidor
} from './lib/acesso.js';
import { PAPEIS, FORNOS, contratoAtivo } from './data/obra.js';
import { calcular } from './lib/calculo.js';
import { estadoAtual, restaurarDemo } from './lib/banco.js';
import { simulando, alternarSimulacao } from './lib/simulacao.js';
import { abrirFolha, cel } from './components/base.js';
import { ic } from './lib/icones.js';
import { instalado, instalarApp } from './components/instalar.js';

// Depois de uma publicação nova, uma aba aberta há tempo ainda roda a versão
// antiga e pode pedir uma parte do app que não existe mais (PDF, planilhas,
// painel): recarrega uma vez para pegar a versão nova em vez de travar.
window.addEventListener('vite:preloadError', (ev) => {
  let ultima = 0;
  try { ultima = Number(sessionStorage.getItem('prim:recarregou')) || 0; } catch { /* sem armazenamento */ }
  if (Date.now() - ultima < 30000) return; // acabou de recarregar: deixa o erro aparecer
  ev.preventDefault();
  try { sessionStorage.setItem('prim:recarregou', String(Date.now())); } catch { /* sem armazenamento */ }
  location.reload();
});

const app = document.getElementById('app');
let desmontar = null;
let visao = null; // planejador/admin podem abrir o app do líder e voltar
let telaLogin = 'entrar';
let ultimo = null;
// app montado agora (perfil + visão): o mesmo aviso de acesso não remonta tudo
let aberto = null;
const chaveDoApp = (perfil) => JSON.stringify([perfil, visao]);

function trocarTela(fn, chave = null) {
  desmontar?.();
  desmontar = null;
  aberto = chave;
  fn();
}

observarAcesso((a) => {
  ultimo = a;
  mostrar(a);
});

function mostrar(a) {
  if (a.estado === 'carregando') return trocarTela(() => mount(app, [el('div', { class: 'boot-splash' }, [el('div', { class: 'boot-mark' }, el('div', { class: 'marca marca-lg' }, 'Primárias')), el('div', { class: 'marca-tag' }, 'Carregando…')])]));
  if (a.estado === 'sem-login') return trocarTela(() => (modoDemo ? entradaDemo() : login()));
  if (a.estado === 'sem-acesso') return trocarTela(() => pedirAcesso(a.sugestao || {}));
  if (a.estado === 'pendente') {
    trocarTela(() => (a.semDono ? primeiraConta(a.perfil) : aviso('Acesso em análise', `Olá, ${a.perfil.nome}. Seu pedido chegou ao administrador. Assim que ele liberar, esta tela abre o app sozinha.`)));
    // o navegador não conseguiu ler se o app tem dono: o servidor responde
    if (a.donoDesconhecido) statusServidor().then((s) => s.temDono === false && ultimo === a && trocarTela(() => primeiraConta(a.perfil)));
    return;
  }
  if (a.estado === 'negado') return trocarTela(() => aviso('Acesso não liberado', 'O administrador não liberou seu acesso ao Primárias. Fale com o planejamento.'));
  if (a.estado === 'trocar-senha') return trocarTela(() => novaSenha(a.perfil));
  // ao abrir, o app grava o último acesso da pessoa e o cadastro dela avisa de
  // novo (duas vezes): com o mesmo perfil, o app que já está aberto continua
  if (a.estado === 'ok' && aberto !== chaveDoApp(a.perfil)) return abrirApp(a.perfil);
}

function abrirApp(perfil) {
  const campo = visao ? visao === 'campo' : Boolean(PAPEIS[perfil.papel]?.campo);
  const chave = chaveDoApp(perfil);
  aberto = chave;
  const carregar = campo ? import('./pages/campo/CampoApp.js').then((m) => m.montarCampo) : import('./pages/painel/PainelApp.js').then((m) => m.montarPainel);
  carregar.then((montar) => {
    if (aberto !== chave) return; // outra tela abriu enquanto carregava
    trocarTela(() => {
      desmontar = montar(app, {
        perfil,
        menuDemo: modoDemo ? menuDemo : null,
        trocarVisao: PAPEIS[perfil.papel]?.gestao ? (v) => { visao = v; location.hash = ''; abrirApp(perfil); } : null
      });
    }, chave);
  }, () => {
    if (aberto === chave) aberto = null; // o próximo aviso tenta de novo
    toast('Não deu para abrir o app agora. Confira a internet e recarregue a página.', 'error', 10000);
  });
}

// ---------------------------------------------------------------------------
// Telas de acesso
// ---------------------------------------------------------------------------
function cabecalho(texto) {
  return el('div', { class: 'acesso-topo' }, [
    el('div', { class: 'marca-reframax' }, 'REFRAMAX'),
    el('div', { class: 'marca marca-lg' }, 'Primárias'),
    texto ? el('p', {}, texto) : null
  ]);
}

function login() {
  const erro = el('div', { class: 'acesso-erro', style: { display: 'none' } });
  const mostrarErro = (t) => {
    erro.textContent = t;
    erro.style.display = t ? 'block' : 'none';
  };
  const cadastro = telaLogin === 'cadastro';
  const nome = el('input', { class: 'input', id: 'ac-nome', autocomplete: 'name', placeholder: 'Nome e sobrenome' });
  const matricula = el('input', { class: 'input', id: 'ac-mat', inputmode: 'numeric', autocomplete: 'username', maxlength: 6, placeholder: '6 números' });
  const senha = el('input', { class: 'input', id: 'ac-senha', type: 'password', autocomplete: cadastro ? 'new-password' : 'current-password', placeholder: cadastro ? 'Pelo menos 6 caracteres' : 'Sua senha' });
  const botao = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, cadastro ? 'Criar conta e pedir acesso' : 'Entrar');
  const enviar = async (ev) => {
    ev.preventDefault();
    mostrarErro('');
    if (!matriculaValida(matricula.value)) return mostrarErro('A matrícula tem 6 números.');
    if (cadastro && nome.value.trim().length < 3) return mostrarErro('Escreva seu nome completo.');
    botao.disabled = true;
    try {
      if (cadastro) await cadastrar({ nome: nome.value, matricula: matricula.value, senha: senha.value });
      else await entrar(matricula.value, senha.value);
    } catch (err) {
      mostrarErro(mensagemDeErro(err));
      botao.disabled = false;
    }
  };
  mount(app, [
    el('div', { class: 'acesso' }, [
      el('div', { class: 'acesso-caixa' }, [
        cabecalho(cadastro ? 'Primeiro acesso: crie sua conta. O administrador libera e define o seu papel.' : 'Lançamento e acompanhamento da substituição das válvulas primárias. Entre com sua matrícula e senha.'),
        el('form', { class: 'acesso-form', onsubmit: enviar }, [
          cadastro ? el('div', { class: 'field' }, [el('label', { class: 'field-label', for: 'ac-nome' }, 'Nome'), nome]) : null,
          el('div', { class: 'field' }, [el('label', { class: 'field-label', for: 'ac-mat' }, 'Matrícula'), matricula]),
          el('div', { class: 'field' }, [el('label', { class: 'field-label', for: 'ac-senha' }, 'Senha'), senha]),
          erro,
          botao
        ]),
        el('div', { class: 'acesso-troca' }, cadastro
          ? ['Já tem conta? ', el('button', { type: 'button', onclick: () => { telaLogin = 'entrar'; login(); } }, 'Entrar')]
          : ['Primeiro acesso? ', el('button', { type: 'button', onclick: () => { telaLogin = 'cadastro'; login(); } }, 'Criar conta')]),
        cadastro ? null : el('div', { class: 'acesso-troca' }, el('button', { type: 'button', onclick: () => esqueciSenha(matricula.value) }, 'Esqueci minha senha')),
        instalado() ? null : el('div', { class: 'acesso-troca' }, el('button', { type: 'button', onclick: instalarApp }, 'Colocar o app na tela do celular')),
        el('div', { class: 'credito' }, CREDITO)
      ])
    ])
  ]);
  (cadastro ? nome : matricula).focus();
}

function pedirAcesso(sugestao) {
  const nome = el('input', { class: 'input', value: sugestao.nome || '', placeholder: 'Nome e sobrenome' });
  const botao = el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
    if (nome.value.trim().length < 3) return toast('Escreva seu nome completo.', 'error');
    botao.disabled = true;
    try {
      await solicitarAcesso({ nome: nome.value, matricula: sugestao.matricula });
    } catch (err) {
      botao.disabled = false;
      toast(mensagemDeErro(err), 'error', 7000);
    }
  } }, 'Pedir acesso ao Primárias');
  mount(app, [el('div', { class: 'acesso' }, [el('div', { class: 'acesso-caixa' }, [
    cabecalho(),
    el('div', { class: 'acesso-cartao' }, [
      el('h3', {}, 'Falta liberar o Primárias'),
      el('p', {}, `Sua conta (matrícula ${sugestao.matricula || ''}) já existe, mas ainda não tem acesso a este app. Peça abaixo: o administrador libera e define o seu papel.`),
      el('div', { class: 'field', style: { width: '100%' } }, [el('label', { class: 'field-label' }, 'Seu nome'), nome]),
      botao,
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => sair() }, 'Sair')
    ])
  ])])]);
}

/** "Esqueci a senha": o pedido vai para o administrador, que gera uma provisória. */
function esqueciSenha(matriculaDigitada = '') {
  const campo = el('input', { class: 'input', inputmode: 'numeric', maxlength: 6, placeholder: '6 números', value: matriculaValida(matriculaDigitada) ? matriculaDigitada : '' });
  const botao = el('button', { class: 'btn btn-primary', type: 'button', style: { flex: 1 }, onclick: async () => {
    if (!matriculaValida(campo.value)) return toast('A matrícula tem 6 números.', 'error');
    botao.disabled = true;
    try {
      await pedirNovaSenha(campo.value);
      folha.montar({
        corpo: [el('p', {}, 'Pedido enviado. O administrador vai gerar uma senha provisória e passar para você (pelo WhatsApp ou pessoalmente). Com ela, você entra e cria a sua senha.')],
        pe: [el('button', { class: 'btn btn-primary', type: 'button', style: { flex: 1 }, onclick: () => folha.fechar() }, 'Entendi')]
      });
    } catch (err) {
      botao.disabled = false;
      toast(err?.code === 'nao-configurado' ? 'O pedido pelo app ainda não está ligado. Fale com o planejamento para receber uma senha nova.' : mensagemDeErro(err), 'error', 7000);
    }
  } }, 'Pedir senha nova');
  const folha = abrirFolha({
    titulo: 'Esqueci minha senha',
    subtitulo: 'O administrador recebe o pedido no app',
    corpo: [el('div', { class: 'field' }, [el('label', { class: 'field-label' }, 'Sua matrícula'), campo])],
    pe: [botao]
  });
  setTimeout(() => campo.focus(), 60);
}

/** A primeira conta ficou pendente e o app ainda não tem dono: ela assume. */
function primeiraConta(perfil) {
  const nota = el('div', { class: 'acesso-erro', style: { display: 'none' } });
  const recarregar = el('button', { class: 'btn btn-primary btn-block', type: 'button', style: { display: 'none' }, onclick: () => location.reload() }, 'Recarregar o app');
  const botao = el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
    botao.disabled = true;
    try {
      const r = await assumirComoDono(perfil);
      toast('Pronto: você é o dono do app.', 'ok');
      // o servidor conta o que viu: regras do banco e se o cadastro tinha chegado lá
      const avisos = [
        r.regras === 'antigas' ? 'As regras do banco no Firebase não são as deste app, e algumas telas podem não abrir. Publique as regras do arquivo firestore.rules no Firebase.' : null,
        r.cadastroNoServidor === false ? 'O seu navegador não tinha conseguido gravar no banco do app. Se o app não abrir, a rede deste computador pode estar bloqueando o Firebase: teste no celular, fora do Wi-Fi da empresa.' : null
      ].filter(Boolean);
      if (avisos.length) {
        nota.textContent = avisos.join(' ');
        nota.style.display = 'block';
        botao.style.display = 'none';
        recarregar.style.display = '';
      } else {
        // se o banco do navegador demorar a perceber, recarrega
        setTimeout(() => ultimo?.estado === 'pendente' && location.reload(), 3500);
      }
    } catch (err) {
      botao.disabled = false;
      toast(mensagemDeErro(err), 'error', 7000);
    }
  } }, 'Assumir como dono do app');
  mount(app, [el('div', { class: 'acesso' }, [el('div', { class: 'acesso-caixa' }, [
    cabecalho(),
    el('div', { class: 'acesso-cartao' }, [
      el('h3', {}, 'O app ainda não tem dono'),
      el('p', {}, `${perfil.nome}, sua conta é a primeira e ficou aguardando liberação. Assuma como dono: você vira o administrador que ninguém rebaixa, bloqueia ou apaga, e libera as outras pessoas.`),
      nota,
      botao,
      recarregar,
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => sair() }, 'Sair')
    ])
  ])])]);
}

function aviso(titulo, texto) {
  mount(app, [el('div', { class: 'acesso' }, [el('div', { class: 'acesso-caixa' }, [
    cabecalho(),
    el('div', { class: 'acesso-cartao' }, [el('h3', {}, titulo), el('p', {}, texto), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => sair() }, 'Sair')])
  ])])]);
}

function novaSenha(perfil) {
  const s1 = el('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Pelo menos 6 caracteres' });
  const s2 = el('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Repita a senha' });
  const botao = el('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
    if (s1.value.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.', 'error');
    if (s1.value !== s2.value) return toast('As duas senhas não são iguais.', 'error');
    botao.disabled = true;
    try {
      await criarSenhaPropria(s1.value);
      toast('Senha criada.', 'ok');
    } catch (err) {
      botao.disabled = false;
      toast(mensagemDeErro(err), 'error');
    }
  } }, 'Salvar minha senha');
  mount(app, [el('div', { class: 'acesso' }, [el('div', { class: 'acesso-caixa' }, [
    cabecalho(),
    el('div', { class: 'acesso-cartao' }, [
      el('h3', {}, 'Crie a sua senha'),
      el('p', {}, `${perfil.nome}, sua senha foi redefinida pelo administrador. Crie uma senha só sua para continuar.`),
      el('div', { class: 'field', style: { width: '100%' } }, [el('label', { class: 'field-label' }, 'Senha nova'), s1]),
      el('div', { class: 'field', style: { width: '100%' } }, [el('label', { class: 'field-label' }, 'Repita'), s2]),
      botao
    ])
  ])])]);
}

/** Sem Firebase (desenvolvimento e testes): escolhe o perfil. */
function entradaDemo() {
  const calc = calcular(estadoAtual());
  const bat = contratoAtivo().bateria;
  const fornos = FORNOS.filter((f) => f.bateria === bat);
  mount(app, [el('div', { class: 'entrada' }, [el('div', { class: 'entrada-caixa' }, [
    el('div', { class: 'entrada-topo' }, [
      el('div', { class: 'marca-reframax' }, 'REFRAMAX'),
      el('div', { class: 'marca marca-lg' }, 'Primárias'),
      el('div', { class: 'entrada-bateria', 'aria-hidden': 'true' }, fornos.map((f, i) => {
        const c = cel(calc.fornos[f.id].concluidoEm ? 4 : calc.fornos[f.id].minimo);
        c.style.animation = `fade-in 380ms ${i * 8}ms both var(--ease-out)`;
        return c;
      })),
      el('p', {}, 'Modo de teste, sem banco online: os dados ficam neste navegador. Escolha como entrar.')
    ]),
    el('div', { class: 'perfis' }, PERFIS_DEMO.map((p) => el('button', { type: 'button', class: 'perfil-op', onclick: () => { visao = null; entrarDemo(p.uid); } }, [
      el('em', {}, PAPEIS[p.papel].nome),
      el('strong', {}, p.nome),
      el('span', {}, PAPEIS[p.papel].desc)
    ]))),
    el('div', { class: 'credito' }, CREDITO)
  ])])]);
}

function menuDemo() {
  const desenhar = () => [el('div', { class: 'menu-list' }, [
    el('button', { class: 'menu-item', type: 'button', onclick: () => { folha.fechar(); visao = null; sair(); } }, [el('span', { html: ic.users(20) }), el('div', {}, [el('strong', {}, 'Trocar de perfil'), el('small', {}, 'Volta para a escolha de perfil.')])]),
    el('button', { class: 'menu-item', type: 'button', onclick: () => { alternarSimulacao(!simulando()); folha.montar({ corpo: desenhar() }); } }, [el('span', { html: ic.bolt(20) }), el('div', {}, [el('strong', {}, simulando() ? 'Parar a equipe virtual' : 'Simular a equipe em campo'), el('small', {}, 'Líderes virtuais lançam etapas a cada poucos segundos.')])]),
    el('button', { class: 'menu-item danger', type: 'button', onclick: () => { if (!confirm('Apagar o que foi lançado neste navegador?')) return; restaurarDemo(); folha.fechar(); } }, [el('span', { html: ic.sync(20) }), el('div', {}, [el('strong', {}, 'Restaurar os dados'), el('small', {}, 'Volta ao estado das planilhas.')])])
  ])];
  const folha = abrirFolha({ titulo: 'Modo de teste', subtitulo: 'Sem banco online', corpo: desenhar() });
}

window.addEventListener('prim:sair', () => {
  visao = null;
  sair();
});
// quem está no app do líder e é planejador volta ao painel por aqui
window.addEventListener('prim:visao', (e) => {
  visao = e.detail;
  if (ultimo?.estado === 'ok') abrirApp(ultimo.perfil);
});
