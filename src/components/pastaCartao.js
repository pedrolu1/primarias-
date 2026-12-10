// Cartão da pasta primarias (Documentos) e o indicador no topo do painel.
// As planilhas só mudam pelo botão "Atualizar planilhas".
import { el } from '../base/dom.js';
import { ic } from '../lib/icones.js';
import {
  estadoPasta, pastaSuportada, pastaDesligada, escolherPasta, reconectarPasta, esquecerPasta, atualizarPlanilhas, planilhaQueVoltou,
  decidirPlanilhaVoltou, escolherPastaBackup, liberarPastaBackup, esquecerPastaBackup, pendenciasDaPasta, ultimaAtualizacao
} from '../lib/pasta.js';
import { TIPOS_PASTA } from '../lib/tiposPasta.js';
import { primariaPorId } from '../data/obra.js';

const hora = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const diaHora = (t) => (t ? `${new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora(t)}` : '');
const NOME_ESPERADO = { gestao: 'Gestão Visual', curva: 'Curva S', rdo: 'PLAN-RFX-002 ou RDO', checklist: 'FOR.CEVP.001 ou Check List', resumo: 'Resumo' };

/** Como está cada planilha agora (achada, aberta no Excel) e o que o app ainda não gravou nela. */
function linhaArquivo(tipo, e, pend) {
  const t = TIPOS_PASTA[tipo];
  const a = e.achados[tipo];
  let situacao;
  let classe = 'ok';
  if (!a) {
    if (tipo === 'checklist') situacao = 'Não está na pasta: fica de fora do botão.';
    else if (t.auto) situacao = `Não encontrada em "${e.pasta?.name || 'pasta'}" nem nas subpastas. O nome do arquivo precisa ter "${NOME_ESPERADO[tipo]}".`;
    else situacao = 'Opcional: grava pelo cartão do espelho da medição, com o BM escolhido.';
    classe = t.auto && tipo !== 'checklist' ? 'erro' : '';
  } else if (!t.auto) {
    situacao = 'Grava pelo botão do cartão do espelho da medição, com o BM escolhido.';
    classe = '';
  } else if (a.iguais?.length && tipo !== 'checklist') {
    situacao = `Tem outra planilha dela no mesmo lugar: ${a.iguais.join(', ')}. Deixe só uma; com as duas, o botão não grava.`;
    classe = 'erro';
  } else if (a.aberto) {
    situacao = 'Aberta no Excel agora: feche antes de apertar o botão.';
    classe = 'alerta';
  } else if (pend[tipo]) {
    situacao = `${pend[tipo][0].toUpperCase()}${pend[tipo].slice(1)}.`;
    classe = 'alerta';
  } else situacao = 'Pronta e em dia com o app.';
  return el('div', { class: `pasta-linha ${classe}` }, [
    el('span', { class: 'pasta-ponto' }),
    el('div', {}, [
      el('strong', {}, t.nome),
      el('small', {}, a ? a.caminho : ''),
      el('p', {}, situacao),
      a?.outros?.length ? el('p', { class: 'fraco' }, `Outros arquivos parecidos ignorados: ${a.outros.join(', ')}`) : null
    ])
  ]);
}

/** O que o último aperto do botão fez, planilha por planilha. */
function caixaResultado(e) {
  if (e.rodando) {
    return el('div', { class: 'pasta-resultado' }, [el('strong', {}, 'Conferindo e atualizando as planilhas…'), el('p', {}, 'Não feche esta página até terminar.')]);
  }
  const r = e.resultado;
  if (!r) return null;
  const nome = (tipo) => (tipo ? TIPOS_PASTA[tipo].nome : 'Pasta');
  const problemas = r.problemas.map((p) => el('li', {}, [el('b', {}, `${nome(p.tipo)}: `), p.texto]));
  const feitos = Object.entries(r.tipos).flatMap(([tipo, t]) => {
    const partes = [];
    if (t.gravou) partes.push(`gravada (${t.gravou})`);
    else if (t.emDia && r.etapa === 'gravou' && !t.problema) partes.push('nada novo para gravar');
    if (t.importou) partes.push(`trouxe para o app: ${t.importou}`);
    if (t.avisos?.length) partes.push(`atenção: ${t.avisos.join('; ')}`);
    return partes.length ? [el('li', {}, [el('b', {}, `${t.nome}: `), partes.join(' · ')])] : [];
  });
  if (r.ok) {
    return el('div', { class: 'pasta-resultado ok', role: 'status' }, [
      el('strong', {}, `Planilhas atualizadas às ${hora(r.quando)}.`),
      feitos.length ? el('ul', {}, feitos) : null
    ]);
  }
  if (r.etapa === 'gravou') {
    return el('div', { class: 'pasta-resultado alerta', role: 'alert' }, [
      el('strong', {}, `Às ${hora(r.quando)} só uma parte foi gravada. Resolva e aperte de novo:`),
      el('ul', {}, problemas),
      feitos.length ? el('p', {}, 'O que deu certo:') : null,
      feitos.length ? el('ul', {}, feitos) : null
    ]);
  }
  return el('div', { class: 'pasta-resultado erro', role: 'alert' }, [
    el('strong', {}, `Às ${hora(r.quando)} nada foi gravado nas planilhas. Resolva e aperte de novo:`),
    el('ul', {}, problemas),
    r.etapa === 'leu' && feitos.length ? el('p', {}, 'O app já recebeu o que as planilhas têm:') : null,
    r.etapa === 'leu' && feitos.length ? el('ul', {}, feitos) : null
  ]);
}

/** Planilha que mudou logo depois de o app gravar: alguém pode ter salvo por cima. */
function avisoMexidas(e) {
  if (!e.mexidas.length) return null;
  return el('div', { class: 'versao-antiga', role: 'alert' }, [
    el('strong', {}, `${e.mexidas.join(', ')} ${e.mexidas.length > 1 ? 'mudaram' : 'mudou'} logo depois da gravação`),
    el('p', {}, 'Se a planilha estava aberta no Excel (neste computador, em outro ou no Excel online), o Excel pode ter salvo por cima do que o app gravou. Feche a planilha em todo lugar e aperte "Atualizar planilhas" de novo: o app confere e regrava o que faltar.')
  ]);
}

let decidindo = false;

/**
 * A Gestão Visual voltou para uma versão antiga: o app não aplicou nada e
 * espera o planejador escolher entre regravar as datas ou confirmar que apagou.
 */
function avisoVersaoAntiga() {
  const v = planilhaQueVoltou();
  if (!v) return null;
  const fornos = [...new Set(v.novas.map((a) => primariaPorId[a.pid]?.fornoId).filter(Boolean))].sort().map((f) => f.replace('-', ' '));
  const lista = fornos.length > 8 ? `${fornos.slice(0, 8).join(', ')} e mais ${fornos.length - 8}` : fornos.join(', ');
  const decidir = async (escolha) => {
    if (decidindo) return;
    if (escolha === 'apaguei' && !confirm(`Confirmar que você apagou essas ${v.n} datas de propósito?\n\nOs lançamentos delas deixam de contar no app. Se mudar de ideia, dá para trazer de volta na Configuração.`)) return;
    decidindo = true;
    try {
      await decidirPlanilhaVoltou(escolha);
    } finally {
      decidindo = false;
    }
  };
  return el('div', { class: 'versao-antiga', role: 'alert' }, [
    el('strong', {}, 'A Gestão Visual parece ter voltado para uma versão antiga'),
    el('p', {}, `Sumiram de uma vez ${v.n} datas que o app já tinha gravado nela (${lista}). Isso costuma acontecer quando o OneDrive traz de volta uma versão antiga ou quando uma cópia antiga é salva por cima. O app não tirou nada dos números e não gravou em nenhuma planilha. Escolha o que fazer; em seguida ele atualiza as planilhas.`),
    el('div', { class: 'toolbar' }, [
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: decidindo, onclick: () => decidir('regravar') }, 'Regravar as datas na planilha'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: decidindo, onclick: () => decidir('apaguei') }, 'Fui eu que apaguei')
    ])
  ]);
}

/** Onde ficam as cópias de segurança: na pasta escolhida ou em _backup_app. */
function linhaBackups(e) {
  const botao = (rotulo, fn, classe = 'btn-ghost') => el('button', { class: `btn ${classe} btn-sm`, type: 'button', onclick: fn }, rotulo);
  let classe = 'ok';
  let texto;
  let acoes;
  if (!e.pastaBackup) {
    texto = 'Ficam em _backup_app, ao lado de cada planilha. Escolha uma pasta sua para elas ficarem fora da pasta das planilhas.';
    acoes = [botao('Escolher a pasta dos backups', escolherPastaBackup, 'btn-outline')];
  } else if (e.permissaoBackup !== 'granted') {
    classe = 'alerta';
    texto = `A pasta "${e.pastaBackup.name}" precisa ser liberada de novo. Sem ela o botão não grava, porque o app só muda uma planilha depois de guardar a cópia lá. O próprio botão "Atualizar planilhas" também pede essa permissão.`;
    acoes = [botao('Liberar a pasta dos backups', liberarPastaBackup, 'btn-primary'), botao('Trocar', escolherPastaBackup)];
  } else {
    texto = `Na pasta "${e.pastaBackup.name}": uma pasta por dia, com o nome original de cada planilha. Ficam as 7 cópias mais recentes de cada uma.`;
    acoes = [botao('Trocar', escolherPastaBackup), botao('Voltar para _backup_app', () => confirm('Voltar a guardar as cópias em _backup_app, ao lado de cada planilha?') && esquecerPastaBackup())];
  }
  return el('div', { class: `pasta-linha pasta-backups ${classe}` }, [
    el('span', { class: 'pasta-ponto' }),
    el('div', {}, [
      el('strong', {}, 'Cópias de segurança'),
      el('p', {}, texto),
      e.erroBackup ? el('p', { class: 'fraco' }, e.erroBackup) : null,
      el('div', { class: 'toolbar' }, acoes)
    ])
  ]);
}

/**
 * O que a busca viu: arquivos que não abriram (OneDrive só na nuvem) e, se
 * faltar alguma planilha, as planilhas da pasta com nome fora do padrão.
 */
function avisosDaBusca(e) {
  const av = e.achados?.avisos;
  if (!av) return null;
  const falta = Object.keys(TIPOS_PASTA).some((t) => TIPOS_PASTA[t].auto && t !== 'checklist' && !e.achados[t]);
  const linhas = [];
  if (!av.total) linhas.push(`Não achei nenhuma planilha do Excel (.xlsx ou .xlsm) em "${e.pasta?.name}" nem nas subpastas. Confira se a pasta escolhida é a "3º Contrato", onde ficam a Gestão Visual, a Curva S e o RDO.`);
  else if (falta && av.semTipo.length) linhas.push(`Planilhas que o app viu em "${e.pasta?.name}" e não reconheceu pelo nome: ${av.semTipo.slice(0, 10).join(', ')}${av.semTipo.length > 10 ? ` e mais ${av.semTipo.length - 10}` : ''}.`);
  const naoAbriram = [...av.ilegiveis, ...av.puladas.map((p) => `${p}/`)];
  if (naoAbriram.length) linhas.push(`Não consegui abrir: ${naoAbriram.join(', ')}. Se estiverem só na nuvem do OneDrive, clique com o botão direito e escolha "Sempre manter neste dispositivo".`);
  return linhas.length ? el('div', { class: 'pilha', style: { gap: '6px' } }, linhas.map((t) => el('p', { class: 'fraco', style: { fontSize: '12.5px' } }, t))) : null;
}

export function cartaoPasta() {
  const e = estadoPasta();
  const topo = (texto, acoes = []) => [
    el('div', { class: 'cartao-topo' }, [
      el('div', { class: 'linha', style: { alignItems: 'flex-start' } }, [
        el('span', { class: 'doc-icone', html: ic.pasta(22) }),
        el('div', {}, [el('h3', {}, 'Pasta primarias'), el('p', {}, texto)])
      ])
    ]),
    acoes.length ? el('div', { class: 'toolbar' }, acoes) : null
  ];
  const botao = (rotulo, fn, classe = 'btn-outline', icone = null) => el('button', { class: `btn ${classe} btn-sm`, type: 'button', onclick: fn }, [icone ? el('span', { html: icone, style: { display: 'inline-flex' } }) : null, rotulo]);

  if (pastaDesligada) {
    return el('section', { class: 'cartao doc-cartao pasta-cartao' }, topo('Versão de teste: a ligação com a pasta fica desligada, para os dados de exemplo não irem para as planilhas de verdade. Na versão oficial ela funciona normalmente.'));
  }
  if (!pastaSuportada()) {
    return el('section', { class: 'cartao doc-cartao pasta-cartao' }, topo('A ligação com a pasta funciona no Chrome ou no Edge do computador. Neste navegador, use "Baixar preenchida" em cada planilha e salve por cima do arquivo da pasta.'));
  }
  const erro = e.erro ? el('div', { class: 'bloqueado-nota aviso' }, [el('span', { html: ic.alert(15) }), e.erro]) : null;
  if (!e.pasta) {
    return el('section', { class: 'cartao doc-cartao pasta-cartao' }, [
      ...topo(
        'Escolha uma vez a pasta onde ficam as planilhas (no seu caso, "3º Contrato", dentro de # CONTRATO DE PRIMÁRIAS). O app só mexe nas planilhas quando você aperta "Atualizar planilhas": aí ele traz o que mudou no Excel, confere todas e grava o que foi lançado no app (Mapa Visual, Curva S, RDO fechado e checklist aprovado). Antes de mudar um arquivo, ele guarda uma cópia do dia (em _backup_app ou na pasta dos backups que você escolher).',
        [botao('Escolher a pasta', escolherPasta, 'btn-primary', ic.pasta(15))]
      ),
      erro
    ]);
  }
  if (e.permissao !== 'granted') {
    return el('section', { class: 'cartao doc-cartao pasta-cartao' }, [
      ...topo(
        `O navegador pede a sua confirmação para voltar a usar a pasta "${e.pasta.name}". É um clique, sempre que o painel for aberto de novo. Se aparecer "Permitir em todas as visitas", escolha essa opção.`,
        [botao('Reconectar a pasta', reconectarPasta, 'btn-primary'), botao('Escolher outra', escolherPasta, 'btn-ghost')]
      ),
      erro
    ]);
  }
  const pend = pendenciasDaPasta();
  const ultima = ultimaAtualizacao();
  const principal = el('div', { class: 'pasta-botao' }, [
    el('button', { class: 'btn btn-primary', type: 'button', disabled: e.rodando, onclick: () => atualizarPlanilhas() }, [
      el('span', { html: e.rodando ? '' : ic.planilha(17), class: e.rodando ? 'spinner' : '', style: { display: 'inline-flex' } }),
      e.rodando ? 'Atualizando…' : 'Atualizar planilhas'
    ]),
    el('div', {}, [
      el('p', {}, 'Antes, feche as planilhas no Excel (neste computador, nos outros e no Excel online). O app confere todas; se uma não estiver ok, não grava em nenhuma e mostra o motivo aqui.'),
      el('small', { class: 'fraco' }, ultima ? `Última atualização: ${diaHora(ultima)}.` : 'Ainda não houve atualização por este botão neste computador.')
    ])
  ]);
  return el('section', { class: 'cartao doc-cartao pasta-cartao' }, [
    ...topo(`Pasta "${e.pasta.name}" conectada. O app não mexe nas planilhas sozinho: lê e grava só quando você aperta o botão.`),
    principal,
    erro,
    caixaResultado(e),
    avisoVersaoAntiga(),
    avisoMexidas(e),
    linhaBackups(e),
    el('div', { class: 'pasta-lista' }, Object.keys(TIPOS_PASTA).map((t) => linhaArquivo(t, e, pend))),
    avisosDaBusca(e),
    el('div', { class: 'toolbar' }, [
      botao('Trocar pasta', escolherPasta, 'btn-ghost'),
      botao('Desconectar', () => confirm('Desconectar a pasta? Os arquivos ficam como estão.') && esquecerPasta(), 'btn-ghost')
    ])
  ]);
}

/** Indicador no topo: só aparece depois que a pasta foi escolhida. */
export function chipPasta(ir) {
  const no = el('button', { class: 'sinc-chip pasta-chip', type: 'button', style: { display: 'none' }, onclick: () => ir('documentos') });
  const atualizar = () => {
    const e = estadoPasta();
    if (!e.pasta) {
      no.style.display = 'none';
      return;
    }
    no.style.display = '';
    const aviso = e.erro || planilhaQueVoltou() || e.mexidas.length || (e.resultado && !e.resultado.ok) || (e.pastaBackup && e.permissaoBackup !== 'granted');
    const pendente = Object.keys(pendenciasDaPasta()).length;
    const ultima = ultimaAtualizacao();
    const [classe, texto, titulo] = e.permissao !== 'granted'
      ? ['offline', 'Pasta: reconectar', 'Clique para reconectar a pasta primarias.']
      : e.rodando
        ? ['enviando', 'Planilhas…', 'Atualizando as planilhas da pasta primarias.']
        : aviso
          ? ['offline', 'Planilhas: ver aviso', 'A última atualização das planilhas não terminou ou precisa de atenção. Veja em Documentos.']
          : pendente
            ? ['enviando', 'Planilhas: atualizar', 'Tem coisa lançada no app que ainda não foi para as planilhas. Aperte "Atualizar planilhas" em Documentos.']
            : ['ok', ultima ? `Planilhas ${hora(ultima)}` : 'Planilhas', 'Planilhas em dia com o app.'];
    no.className = `sinc-chip pasta-chip ${classe}`;
    no.title = titulo;
    no.setAttribute('aria-label', texto);
    no.replaceChildren(el('span', { html: ic.pasta(15), style: { display: 'inline-flex' } }), el('span', { class: 'chip-texto' }, texto));
  };
  return { no, atualizar };
}
