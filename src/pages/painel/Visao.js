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
  const abrir = (fid) => abrirForno(fid, { aoChecklist: (f) => abrirChecklistFotos(f, { perfil, modo: leitura ? 'leitura' : 'gestao' }) });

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
    cartaoMetaDoPeriodo(metaDoPeriodo(calc, hj), bat),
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

/** Período (BM em andamento), meta, revestidas, atendimento e a projeção pelo ritmo recente. */
function cartaoMetaDoPeriodo(m, bat) {
  const { projecao: pj, ritmo, contrato: ct } = m;
  const temMeta = m.meta > 0;
  const prim = (n) => [String(n), el('small', {}, 'primárias')];
  const semValor = (texto) => el('span', { class: 'num-texto' }, texto);
  const batida = temMeta && m.revestidas >= m.meta;

  const numeros = el('div', { class: 'indicadores quatro' }, [
    indicador('Meta', temMeta ? prim(m.meta) : semValor('sem meta'), null, temMeta ? `${plural(m.metaFornos, 'forno', 'fornos')} na Curva S` : 'a Curva S não tem meta para este BM'),
    indicador('Revestidas', prim(m.revestidas), null, `${plural(m.fornosFechados, 'forno fechado', 'fornos fechados')}`),
    indicador('Atendimento', temMeta ? pct(m.atendimento) : semValor('sem meta'), temMeta ? m.atendimento : null, !temMeta ? 'revestidas ÷ meta' : batida ? 'meta batida' : `faltam ${plural(m.faltamMeta, 'primária', 'primárias')}`, batida ? 'bom' : ''),
    !ritmo.porDia
      ? indicador(`Projeção até ${curta(m.fim)}`, semValor('sem ritmo'), null, 'nada revestido nas últimas 3 semanas')
      : indicador(`Projeção até ${curta(m.fim)}`, prim(pj.fimDoPeriodo), temMeta ? pj.atendimento : null,
        temMeta ? `${pct(pj.atendimento, 0)} da meta no ritmo atual` : 'no ritmo atual', temMeta ? (pj.fimDoPeriodo >= m.meta ? 'bom' : 'alerta') : '')
  ]);

  const linhas = [];
  linhas.push(ritmo.porDia
    ? [el('strong', {}, 'Ritmo: '), `${plural(ritmo.revestidas, 'primária revestida', 'primárias revestidas')} nas últimas 3 semanas (${curta(ritmo.de)} a ${curta(ritmo.ate)}), cerca de ${inteiro(ritmo.porSemana)} por semana, ou ${(ritmo.porSemana / 6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} fornos.`]
    : [el('strong', {}, 'Ritmo: '), `nenhuma primária revestida nas últimas 3 semanas (${curta(ritmo.de)} a ${curta(ritmo.ate)}), então não dá para projetar datas.`]);
  if (temMeta) {
    let texto;
    if (batida) texto = `batida em ${curta(pj.dataMeta)}.`;
    else if (!m.diasRestantes) texto = `não há mais dias úteis no período e ficam faltando ${plural(m.faltamMeta, 'primária', 'primárias')}.`;
    else if (pj.dataMeta && pj.dataMeta <= m.fim) texto = `no ritmo atual, as ${m.meta} primárias saem até ${curta(pj.dataMeta)}, dentro do período.`;
    else {
      const precisa = `bater até ${curta(m.fim)} pede ${inteiro(pj.necessarioPorSemana)} primárias por semana.`;
      texto = pj.dataMeta ? `no ritmo atual, só seria batida em ${curta(pj.dataMeta)}, depois do fim do período; ${precisa}` : precisa;
    }
    linhas.push([el('strong', {}, 'Meta do período: '), texto]);
  }
  const previsto = ct.previstoFim ? ` A Curva S prevê terminar em ${completa(ct.previstoFim)}.` : '';
  linhas.push([el('strong', {}, `Bateria ${bat}: `), !ct.faltam
    ? `toda revestida, a última primária em ${completa(ct.dataFim)}.`
    : `faltam ${ct.faltam} das ${ct.total} primárias.${ct.dataFim ? ` No ritmo atual, o revestimento termina em ${completa(ct.dataFim)}.` : ''}${previsto}`]);

  return el('section', { class: 'cartao' }, [
    el('div', { class: 'cartao-topo' }, [
      el('div', {}, [
        el('h3', {}, 'Meta do período'),
        el('p', {}, `BM ${rotuloBm(m.bm)} · ${curta(m.inicio)} a ${curta(m.fim)} (${m.semanas[0]} a ${m.semanas[1]}) · ${plural(m.diasRestantes, 'dia útil', 'dias úteis')} pela frente`)
      ])
    ]),
    numeros,
    el('ul', { class: 'projecao' }, linhas.map((l) => el('li', {}, l))),
    el('p', { class: 'projecao-nota' }, 'Como na medição, a semana inteira conta no BM da sua segunda-feira. A projeção usa o ritmo das últimas 3 semanas e conta só os dias úteis daqui para frente (sem sábado, domingo e feriado); parada fora do calendário não entra.')
  ]);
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
