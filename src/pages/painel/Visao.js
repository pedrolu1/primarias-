// Visão geral: indicadores, a bateria ao vivo, o feed e as curvas.
import { el } from '../../base/dom.js';
import { legendaEtapas, statusChip, faixaAndamento } from '../../components/base.js';
import { mapaBateria } from '../../components/mapa.js';
import { feed } from '../../components/feed.js';
import { graficoProducao } from '../../components/graficos.js';
import { graficoCurvaS } from '../../components/curvaS.js';
import { abrirForno } from '../../components/detalheForno.js';
import { abrirChecklistFotos } from '../../components/checklistFotos.js';
import { FORNOS, contratoAtivo } from '../../data/obra.js';
import { avancoFisico, idxsDaBateria, semanaAtual, producaoDiaria, rdoDoDia, checklists, curvaContrato, andamento, metaDoPeriodo } from '../../lib/calculo.js';
import { hoje, somarDias, rotuloBm, curta, completa } from '../../lib/datas.js';

const pct = (v, casas = 1) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;

export function paginaVisao({ calc, perfil, leitura, mudou, ir }) {
  const contrato = contratoAtivo();
  const bat = contrato.bateria;
  const fornosBat = FORNOS.filter((f) => f.bateria === bat);
  const concluidos = fornosBat.filter((f) => calc.fornos[f.id].concluidoEm).length;
  const fisico = avancoFisico(calc, idxsDaBateria(bat));
  const sem = semanaAtual(calc);
  const hj = hoje();
  const deHoje = calc.validos.filter((l) => l.data === hj);
  const pessoas = new Set(deHoje.map((l) => l.autor?.uid)).size;
  const pedidos = calc.estado.correcoes.filter((c) => c.status === 'pendente').length;
  const ckEnviados = Object.values(checklists(calc)).filter((c) => c.status === 'enviado').length;
  const curva = sem.bm;
  const rdo = rdoDoDia(calc, hj);
  const abrir = (fid) => abrirForno(fid, { quemConsidera: leitura ? null : perfil.nome, aoChecklist: (f) => abrirChecklistFotos(f, { perfil, modo: leitura ? 'leitura' : 'gestao' }) });

  const indicadores = el('div', { class: 'indicadores' }, [
    indicador('Avanço físico', pct(fisico), fisico, `pelas etapas do serviço · bateria ${bat}`),
    indicador('Fornos concluídos', [String(concluidos), el('small', {}, `de ${fornosBat.length}`)], concluidos / fornosBat.length, `${pct(concluidos / fornosBat.length, 0)} do ${contrato.nome}`),
    indicador(`BM ${rotuloBm(curva.bm)}`, [String(curva.realizado), el('small', {}, `de ${curva.meta}`)], curva.meta ? curva.realizado / curva.meta : 0, curva.faltam ? `faltam ${curva.faltam} fornos até ${curta(curva.fim)}` : 'meta do BM batida', curva.realizado >= curva.meta ? 'bom' : ''),
    indicador(`Semana ${sem.semana}`, [String(sem.fechados), el('small', {}, `de ${sem.meta}`)], sem.meta ? sem.fechados / sem.meta : 0, 'fornos revestidos na semana', sem.meta && sem.fechados >= sem.meta ? 'bom' : ''),
    indicador('Lançado hoje', [String(deHoje.reduce((s, l) => s + l.prims.length, 0)), el('small', {}, 'etapas')], null, deHoje.length ? `${deHoje.length} lançamento${deHoje.length > 1 ? 's' : ''} de ${pessoas} pessoa${pessoas > 1 ? 's' : ''}` : 'nenhum lançamento ainda'),
    indicador('Pendências', String(pedidos + ckEnviados), null, pedidos + ckEnviados ? `${pedidos} correç${pedidos === 1 ? 'ão' : 'ões'} · ${ckEnviados} checklist${ckEnviados === 1 ? '' : 's'}` : 'nada esperando você', pedidos + ckEnviados ? 'alerta' : '',
      leitura || !(pedidos + ckEnviados) ? null : () => ir(pedidos ? 'aprovacoes' : 'checklists'))
  ]);

  const cartaoMapa = el('section', { class: 'cartao' }, [
    el('div', { class: 'cartao-topo' }, [
      el('div', {}, [el('h3', {}, `Bateria ${bat}`), el('p', {}, 'Cada quadrado é uma primária; a cor é a etapa mais avançada. Clique num forno.')]),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => ir('mapa') }, 'Abrir o mapa')
    ]),
    faixaAndamento(andamento(calc, bat)),
    mapaBateria(calc, bat, { mudou, aoClicarForno: abrir }),
    legendaEtapas({ andaime: true })
  ]);
  const aoVivo = el('section', { class: 'cartao' }, [
    el('div', { class: 'cartao-topo' }, [el('h3', {}, 'Ao vivo'), el('span', { class: 'ao-vivo' }, 'tempo real')]),
    feed(calc.validos, { limite: 6, vazio: el('div', { class: 'vazio-convite' }, [el('strong', {}, 'Sem lançamentos no app ainda'), 'Assim que o campo lançar, aparece aqui na hora.']) })
  ]);
  const cartaoRdo = el('section', { class: 'cartao' }, [
    el('div', { class: 'cartao-topo' }, [
      el('div', {}, [el('h3', {}, rdo.numero ? `RDO nº ${rdo.numero}` : 'RDO de hoje'), el('p', {}, `${rdo.atividades.reduce((s, a) => s + a.prims.length, 0)} etapas registradas hoje`)]),
      statusChip(rdo.status, { rascunho: 'Em preenchimento', fechado: 'Fechado', assinado: 'Assinado', planilha: 'Emitido na planilha' }[rdo.status])
    ]),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => ir('rdo') }, 'Ver o RDO')
  ]);

  return [
    indicadores,
    cartaoMetaDoPeriodo(calc, hj, bat),
    cartaoMapa,
    el('div', { class: 'painel-grade' }, [
      el('section', { class: 'cartao' }, [
        el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Curva S'), el('p', {}, `Contrato inteiro, como na planilha · BM ${rotuloBm(curva.bm)}: ${curva.realizado} de ${curva.meta}`)]), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => ir('curva') }, 'Detalhes')]),
        graficoCurvaS(curvaContrato(calc), { compacto: true, altura: 300 })
      ]),
      el('div', { class: 'pilha', style: { gap: '18px' } }, [aoVivo, cartaoRdo])
    ]),
    el('section', { class: 'cartao' }, [
      el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Produção por dia'), el('p', {}, 'Primárias por etapa, últimas 3 semanas. Passe o mouse para ver o dia.')]), legendaEtapas({ pendente: false })]),
      graficoProducao(producaoDiaria(calc, somarDias(hj, -20), hj), { altura: 230 })
    ])
  ];
}

const inteiro = (n) => Math.round(n).toLocaleString('pt-BR');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const fornos = (prims) => `${(prims / 6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} fornos`;

// Simulação da meta: só nesta tela, não fica salva. Vale enquanto o painel
// estiver aberto, mesmo trocando de página.
const simulacao = { aberta: false, meta: null };

/**
 * Período (BM em andamento), meta, revestidas, atendimento e a projeção pelo
 * ritmo recente. O botão "Simular meta" abre o simulador: outra meta, e a
 * comparação do ritmo atual com a média do contrato e o melhor já feito.
 */
function cartaoMetaDoPeriodo(calc, hj, bat) {
  const secao = el('section', { class: 'cartao' });
  const topo = el('div', { class: 'cartao-topo' });
  const numeros = el('div', { class: 'indicadores quatro' });
  const resultado = el('div', { class: 'simulador-resultado' });
  const linhas = el('ul', { class: 'projecao' });

  const campo = el('input', {
    class: 'input', type: 'number', min: 0, step: 6, inputMode: 'numeric', 'aria-label': 'Meta do período em primárias',
    oninput: (ev) => {
      simulacao.meta = ev.target.value === '' ? null : ev.target.value;
      desenhar(false);
    }
  });
  const fornosDoCampo = el('span', { class: 'simulador-fornos' });
  const voltar = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { simulacao.meta = null; desenhar(true); } });
  const simulador = el('div', { class: 'simulador' }, [
    el('div', { class: 'simulador-campo' }, [
      el('label', {}, [el('span', {}, 'Meta do período'), el('div', { class: 'simulador-entrada' }, [campo, el('span', {}, 'primárias'), fornosDoCampo])]),
      voltar
    ]),
    el('p', { class: 'projecao-nota' }, 'Simulação: muda só nesta tela. A meta oficial continua sendo a da Curva S.'),
    resultado
  ]);

  function desenhar(atualizarCampo) {
    const m = metaDoPeriodo(calc, hj, simulacao.meta);
    if (atualizarCampo) campo.value = String(m.meta);
    fornosDoCampo.textContent = `= ${fornos(m.meta)}`;
    voltar.textContent = `Voltar para a Curva S (${m.metaCurva})`;
    voltar.hidden = !m.simulada;
    topo.replaceChildren(
      el('div', {}, [
        el('h3', {}, m.simulada ? 'Meta do período · simulação' : 'Meta do período'),
        el('p', {}, `BM ${rotuloBm(m.bm)} · ${curta(m.inicio)} a ${curta(m.fim)} (${m.semanas[0]} a ${m.semanas[1]}) · ${plural(m.diasRestantes, 'dia útil', 'dias úteis')} pela frente`)
      ]),
      el('button', { class: `btn btn-sm ${simulacao.aberta ? 'btn-ghost' : 'btn-primary'}`, type: 'button', 'aria-expanded': String(simulacao.aberta),
        onclick: () => {
          simulacao.aberta = !simulacao.aberta;
          if (!simulacao.aberta) simulacao.meta = null;
          desenhar(true);
          if (simulacao.aberta) campo.focus();
        } }, simulacao.aberta ? 'Fechar simulação' : 'Simular meta')
    );
    numeros.replaceChildren(...indicadoresDaMeta(m));
    linhas.replaceChildren(...frasesDaMeta(m, bat).map((l) => el('li', {}, l)));
    simulador.hidden = !simulacao.aberta;
    if (simulacao.aberta) resultado.replaceChildren(...comparacaoDeRitmos(m));
  }

  desenhar(true);
  secao.append(topo, numeros, simulador, linhas,
    el('p', { class: 'projecao-nota' }, 'Como na medição, a semana inteira conta no BM da sua segunda-feira. A projeção usa o ritmo das últimas 3 semanas e conta só os dias úteis daqui para frente (sem sábado, domingo e feriado); parada fora do calendário não entra.'));
  return secao;
}

function indicadoresDaMeta(m) {
  const { projecao: pj, ritmo } = m;
  const temMeta = m.meta > 0;
  const prim = (n) => [String(n), el('small', {}, 'primárias')];
  const semValor = (texto) => el('span', { class: 'num-texto' }, texto);
  const batida = temMeta && m.revestidas >= m.meta;
  return [
    indicador(m.simulada ? 'Meta simulada' : 'Meta', temMeta ? prim(m.meta) : semValor('sem meta'), null,
      m.simulada ? `a Curva S tem ${m.metaCurva}` : temMeta ? `${plural(m.metaFornos, 'forno', 'fornos')} na Curva S` : 'a Curva S não tem meta para este BM'),
    indicador('Revestidas', prim(m.revestidas), null, plural(m.fornosFechados, 'forno fechado', 'fornos fechados')),
    indicador('Atendimento', temMeta ? pct(m.atendimento) : semValor('sem meta'), temMeta ? m.atendimento : null, !temMeta ? 'revestidas ÷ meta' : batida ? 'meta batida' : `faltam ${plural(m.faltamMeta, 'primária', 'primárias')}`, batida ? 'bom' : ''),
    !ritmo.porDia
      ? indicador(`Projeção até ${curta(m.fim)}`, semValor('sem ritmo'), null, 'nada revestido nas últimas 3 semanas')
      : indicador(`Projeção até ${curta(m.fim)}`, prim(pj.fimDoPeriodo), temMeta ? pj.atendimento : null,
        temMeta ? `${pct(pj.atendimento, 0)} da meta no ritmo atual` : 'no ritmo atual', temMeta ? (pj.fimDoPeriodo >= m.meta ? 'bom' : 'alerta') : '')
  ];
}

function frasesDaMeta(m, bat) {
  const { projecao: pj, ritmo, contrato: ct } = m;
  const linhas = [];
  linhas.push(ritmo.porDia
    ? [el('strong', {}, 'Ritmo: '), `${plural(ritmo.revestidas, 'primária revestida', 'primárias revestidas')} nas últimas 3 semanas (${curta(ritmo.de)} a ${curta(ritmo.ate)}), cerca de ${inteiro(ritmo.porSemana)} por semana, ou ${fornos(ritmo.porSemana)}.`]
    : [el('strong', {}, 'Ritmo: '), `nenhuma primária revestida nas últimas 3 semanas (${curta(ritmo.de)} a ${curta(ritmo.ate)}), então não dá para projetar datas.`]);
  if (m.meta > 0) {
    let texto;
    if (m.revestidas >= m.meta) texto = `batida em ${curta(pj.dataMeta)}.`;
    else if (m.meta > m.maximoNoPeriodo) texto = `passa do que resta na bateria; o máximo no período é ${m.maximoNoPeriodo} primárias.`;
    else if (!m.diasRestantes) texto = `não há mais dias úteis no período e ficam faltando ${plural(m.faltamMeta, 'primária', 'primárias')}.`;
    else if (pj.dataMeta && pj.dataMeta <= m.fim) texto = `no ritmo atual, as ${m.meta} primárias saem até ${curta(pj.dataMeta)}, dentro do período.`;
    else {
      const precisa = `bater até ${curta(m.fim)} pede ${inteiro(pj.necessarioPorSemana)} primárias por semana.`;
      texto = pj.dataMeta ? `no ritmo atual, só seria batida em ${curta(pj.dataMeta)}, depois do fim do período; ${precisa}` : precisa;
    }
    linhas.push([el('strong', {}, m.simulada ? 'Meta simulada: ' : 'Meta do período: '), texto]);
  }
  const previsto = ct.previstoFim ? ` A Curva S prevê terminar em ${completa(ct.previstoFim)}.` : '';
  linhas.push([el('strong', {}, `Bateria ${bat}: `), !ct.faltam
    ? `toda revestida, a última primária em ${completa(ct.dataFim)}.`
    : `faltam ${ct.faltam} das ${ct.total} primárias.${ct.dataFim ? ` No ritmo atual, o revestimento termina em ${completa(ct.dataFim)}.` : ''}${previsto}`]);
  return linhas;
}

/** Simulador: o que sai em cada ritmo e se a meta cabe no que a equipe já mostrou que consegue. */
function comparacaoDeRitmos(m) {
  const { ritmos: r, cenarios: c } = m;
  const temMeta = m.meta > 0;
  const data = (d) => (d ? curta(d) : 'sem data');
  const colunas = ['Ritmo', 'Por semana', `Até ${curta(m.fim)}`, 'Da meta', 'Bate a meta em', 'Bateria termina em'];
  // no celular cada linha vira um bloco, com o nome da coluna em cima do valor
  const celula = (i, conteudo) => el('td', i ? { 'data-rotulo': colunas[i] } : { class: 'strong' }, conteudo);
  const linha = (nome, quando, ritmo, cen, classe = '') => el('tr', { class: classe }, [
    celula(0, [nome, quando ? el('small', {}, quando) : null]),
    celula(1, ritmo ? [`${inteiro(ritmo.porSemana)}`, el('small', {}, fornos(ritmo.porSemana))] : ''),
    celula(2, cen ? String(cen.fimDoPeriodo) : ''),
    celula(3, cen && temMeta ? pct(cen.atendimento, 0) : ''),
    celula(4, cen && temMeta ? data(cen.dataMeta) : ''),
    celula(5, cen ? (cen.dataFimBateria ? completa(cen.dataFimBateria) : 'sem data') : '')
  ]);
  const corpo = [
    linha('Ritmo atual', `últimas 3 semanas, ${curta(r.recente.de)} a ${curta(r.recente.ate)}`, r.recente, c.recente),
    r.media ? linha('Média do contrato', `desde ${curta(r.media.de)}`, r.media, c.media) : null,
    r.melhor ? linha('Melhor já feito', `3 semanas, ${curta(r.melhor.de)} a ${curta(r.melhor.ate)}`, r.melhor, c.melhor) : null,
    m.necessario ? linha('Necessário', `para bater até ${curta(m.fim)}`, m.necessario, c.necessario, 'linha-necessaria') : null
  ];
  const tabela = el('div', { class: 'table-wrap' }, el('table', { class: 'data-table tabela-compacta tabela-ritmos' }, [
    el('thead', {}, el('tr', {}, colunas.map((t) => el('th', {}, t)))),
    el('tbody', {}, corpo)
  ]));
  const { classe, texto } = avaliar(m);
  // frente: o revestimento só anda onde a instalação já terminou
  const frente = [el('strong', {}, 'Frente liberada: '), `${plural(m.frente, 'primária instalada', 'primárias instaladas')} esperando revestimento (${fornos(m.frente)}).`];
  if (m.faltamMeta > m.frente && m.meta <= m.maximoNoPeriodo) frente.push(` A meta pede mais ${m.faltamMeta}, então a instalação precisa liberar pelo menos ${m.faltamMeta - m.frente} até lá.`);
  return [el('p', { class: `avaliacao ${classe}`, role: 'status' }, texto), el('p', { class: 'frente-livre' }, frente), tabela];
}

/** Cabe ou não cabe: necessário contra o ritmo atual e contra o melhor já feito (capacidade comprovada). */
function avaliar(m) {
  const { ritmos: r, cenarios: c } = m;
  if (!(m.meta > 0)) return { classe: '', texto: 'Digite uma meta para comparar com o ritmo da equipe.' };
  if (m.revestidas >= m.meta) return { classe: 'ok', texto: `A meta de ${m.meta} primárias já foi batida, em ${curta(c.recente.dataMeta)}.` };
  if (m.meta > m.maximoNoPeriodo) return { classe: 'ruim', texto: `A meta passa do que resta na bateria: faltam ${plural(m.contrato.faltam, 'primária', 'primárias')} para revestir, então o máximo no período é ${m.maximoNoPeriodo}.` };
  if (!m.diasRestantes) return { classe: 'ruim', texto: `Não há mais dias úteis no período; ficam faltando ${plural(m.faltamMeta, 'primária', 'primárias')}.` };
  const nec = m.necessario.porSemana;
  const atual = r.recente.porSemana;
  const cap = r.melhor?.porSemana || 0;
  const precisa = `Para bater ${m.meta} até ${curta(m.fim)} a equipe precisa de ${inteiro(nec)} primárias por semana (${fornos(nec)})`;
  if (nec <= atual) return { classe: 'ok', texto: `${precisa}, e está fazendo ${inteiro(atual)}. O ritmo atual dá conta.` };
  if (r.melhor && nec <= cap) {
    const mais = atual ? ` (${Math.round((nec / atual - 1) * 100)}% a mais)` : '';
    return { classe: 'alerta', texto: `${precisa}, e está fazendo ${inteiro(atual)}: tem que acelerar${mais}. Está dentro da capacidade, porque a equipe já fez ${inteiro(cap)} por semana entre ${curta(r.melhor.de)} e ${curta(r.melhor.ate)}.` };
  }
  if (!r.melhor) return { classe: 'ruim', texto: `${precisa}. Ainda não há revestimento no contrato para medir a capacidade.` };
  return {
    classe: 'ruim',
    texto: `${precisa}, acima do melhor que a equipe já fez (${inteiro(cap)} por semana, entre ${curta(r.melhor.de)} e ${curta(r.melhor.ate)}). Mesmo nesse ritmo sairiam ${c.melhor.fimDoPeriodo} primárias até ${curta(m.fim)}, ${pct(c.melhor.atendimento, 0)} da meta.`
  };
}

function indicador(rotulo, valor, fracao, texto, classe = '', aoClicar = null) {
  const conteudo = [
    el('span', {}, rotulo),
    el('div', { class: 'num' }, valor),
    fracao != null ? el('div', { class: 'barra' }, el('i', { style: { width: `${Math.min(100, fracao * 100)}%` } })) : null,
    el('p', {}, aoClicar ? [texto, ' ›'] : texto)
  ];
  return aoClicar
    ? el('button', { type: 'button', class: `indicador clicavel ${classe}`, onclick: aoClicar }, conteudo)
    : el('div', { class: `indicador ${classe}` }, conteudo);
}
