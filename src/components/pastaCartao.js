// Cartão da pasta primarias (Documentos) e o indicador no topo do painel.
import { el } from '../base/dom.js';
import { ic } from '../lib/icones.js';
import { estadoPasta, pastaSuportada, pastaDesligada, escolherPasta, reconectarPasta, esquecerPasta, sincronizar, planilhaQueVoltou, decidirPlanilhaVoltou, escolherPastaBackup, liberarPastaBackup, esquecerPastaBackup } from '../lib/pasta.js';
import { TIPOS_PASTA } from '../lib/tiposPasta.js';
import { primariaPorId } from '../data/obra.js';

const hora = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

function linhaArquivo(tipo, e) {
  const t = TIPOS_PASTA[tipo];
  const a = e.achados[tipo];
  const r = e.relatorio[tipo] || {};
  let situacao;
  let classe = '';
  if (!a) {
    situacao = t.auto ? `Não encontrada em "${e.pasta?.name || 'pasta'}" nem nas subpastas. O nome do arquivo precisa ter "${{ gestao: 'Gestão Visual', curva: 'Curva S', rdo: 'PLAN-RFX-002 ou RDO', checklist: 'FOR.CEVP.001 ou Check List', resumo: 'Resumo' }[tipo]}".` : 'Opcional: grava pela página Documentos.';
    classe = t.auto ? 'alerta' : '';
  } else if (r.erro) {
    situacao = r.erro;
    classe = 'erro';
  } else {
    const partes = [];
    if (r.importou) partes.push(`trouxe para o app: ${r.importou}`);
    if (r.gravou) partes.push(`gravado: ${r.gravou}`);
    if (r.aviso) partes.push(r.aviso);
    else if (a.aberto) partes.push('aberto no Excel: grava quando fechar');
    if (!partes.length) partes.push(t.auto ? 'em dia' : 'grava pelo botão do cartão');
    situacao = `${partes.join(' · ')}${r.quando ? ` (${hora(r.quando)})` : ''}`;
    classe = a.aberto || r.aviso ? 'alerta' : 'ok';
  }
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

/**
 * O que a busca viu: arquivos que não abriram (OneDrive só na nuvem) e, se
 * faltar alguma planilha, as planilhas da pasta com nome fora do padrão.
 */
function avisosDaBusca(e) {
  const av = e.achados?.avisos;
  if (!av) return null;
  const falta = Object.keys(TIPOS_PASTA).some((t) => TIPOS_PASTA[t].auto && !e.achados[t]);
  const linhas = [];
  if (!av.total) linhas.push(`Não achei nenhuma planilha do Excel (.xlsx ou .xlsm) em "${e.pasta?.name}" nem nas subpastas. Confira se a pasta escolhida é a "3º Contrato", onde ficam a Gestão Visual, a Curva S e o RDO.`);
  else if (falta && av.semTipo.length) linhas.push(`Planilhas que o app viu em "${e.pasta?.name}" e não reconheceu pelo nome: ${av.semTipo.slice(0, 10).join(', ')}${av.semTipo.length > 10 ? ` e mais ${av.semTipo.length - 10}` : ''}.`);
  const naoAbriram = [...av.ilegiveis, ...av.puladas.map((p) => `${p}/`)];
  if (naoAbriram.length) linhas.push(`Não consegui abrir: ${naoAbriram.join(', ')}. Se estiverem só na nuvem do OneDrive, clique com o botão direito e escolha "Sempre manter neste dispositivo".`);
  return linhas.length ? el('div', { class: 'pilha', style: { gap: '6px' } }, linhas.map((t) => el('p', { class: 'fraco', style: { fontSize: '12.5px' } }, t))) : null;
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
    el('p', {}, `Sumiram de uma vez ${v.n} datas que o app já tinha gravado nela (${lista}). Isso costuma acontecer quando o OneDrive traz de volta uma versão antiga ou quando uma cópia antiga é salva por cima. O app não tirou nada dos números e parou de gravar nesse arquivo até você decidir.`),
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
    texto = `A pasta "${e.pastaBackup.name}" precisa ser liberada de novo. Enquanto isso o app lê as planilhas, mas só grava nelas depois de guardar a cópia lá.`;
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
        'Escolha uma vez a pasta onde ficam as planilhas (no seu caso, "3º Contrato", dentro de # CONTRATO DE PRIMÁRIAS). Com o painel aberto neste computador, o app lê e grava as planilhas de lá: o que mudar no Excel aparece no app, e o que for lançado no app vai para o Excel (Gestão Visual e Curva S; o RDO, quando o planejador fecha no painel). Antes de mudar um arquivo, ele guarda uma cópia do dia (em _backup_app ou na pasta dos backups que você escolher). Pastas de backup e cópias ficam de fora.',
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
  const texto = `Pasta "${e.pasta.name}" conectada. ${e.rodando ? 'Sincronizando agora…' : e.ultima ? `Última verificação às ${hora(e.ultima)}. Olha de novo a cada minuto enquanto o painel estiver aberto.` : 'Verificando…'}`;
  return el('section', { class: 'cartao doc-cartao pasta-cartao' }, [
    ...topo(texto, [
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: e.rodando, onclick: () => sincronizar({ forcar: true }) }, [el('span', { html: e.rodando ? '' : ic.nuvem(15), class: e.rodando ? 'spinner' : '', style: { display: 'inline-flex' } }), e.rodando ? 'Sincronizando…' : 'Sincronizar agora']),
      botao('Trocar pasta', escolherPasta, 'btn-ghost'),
      botao('Desconectar', () => confirm('Desconectar a pasta? Os arquivos ficam como estão.') && esquecerPasta(), 'btn-ghost')
    ]),
    erro,
    avisoVersaoAntiga(),
    linhaBackups(e),
    el('div', { class: 'pasta-lista' }, Object.keys(TIPOS_PASTA).map((t) => linhaArquivo(t, e))),
    avisosDaBusca(e)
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
    const erro = e.erro || Object.values(e.relatorio).some((r) => r.erro) || planilhaQueVoltou() || (e.pastaBackup && e.permissaoBackup !== 'granted');
    const [classe, texto, titulo] = e.permissao !== 'granted'
      ? ['offline', 'Pasta: reconectar', 'Clique para reconectar a pasta primarias.']
      : e.rodando
        ? ['enviando', 'Pasta…', 'Sincronizando com a pasta primarias.']
        : erro
          ? ['offline', 'Pasta: ver aviso', 'Alguma planilha não foi lida ou gravada. Veja em Documentos.']
          : ['ok', `Pasta ${hora(e.ultima)}`, 'Planilhas da pasta primarias em dia.'];
    no.className = `sinc-chip pasta-chip ${classe}`;
    no.title = titulo;
    no.replaceChildren(el('span', { html: ic.pasta(15), style: { display: 'inline-flex' } }), texto);
  };
  return { no, atualizar };
}
