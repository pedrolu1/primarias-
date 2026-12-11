// Detalhe de um forno para o painel: as etapas em linha do tempo, quem lançou,
// o cancelamento de um lançamento (planejador), o "Considerar feito" de uma
// etapa com pendência (planejador) e as fotos do checklist.
import { el } from '../base/dom.js';
import { abrirFolha, seis, statusChip } from './base.js';
import { ic, iconeEtapa } from '../lib/icones.js';
import { ETAPAS, etapaPorId, fornoPorId, primariaPorId, noMeio } from '../data/obra.js';
import { calcular, checklists, idxsDoForno, avancoFisico, situacaoAlvo, reaisDe, etapasConsideraveis, comConsiderada } from '../lib/calculo.js';
import { assinar, substituirConfig } from '../lib/banco.js';
import { toast } from '../base/toast.js';
import { NOME_STATUS } from './checklistFotos.js';
import { completa, curta, haQuanto, hoje } from '../lib/datas.js';

/**
 * quemConsidera: nome de quem pode usar o "Considerar feito" (planejador); null
 * só mostra as etapas já consideradas.
 */
export function abrirForno(fid, { aoLancar = null, aoCancelar = null, aoChecklist = null, quemConsidera = null } = {}) {
  const f = fornoPorId[fid];
  const nomeForno = fid.replace('-', ' · ');
  const folha = abrirFolha({ titulo: nomeForno, corpo: [], aoFechar: () => parar() });
  // formulário aberto do "Considerar feito": fica entre um desenho e outro
  let form = null;
  let calcAtual = null;
  const parar = assinar((estado) => desenhar(calcAtual = calcular(estado)));

  function confirmarConsiderada() {
    const { etapa, data, motivo } = form;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '') || data > hoje()) {
      toast('Escolha uma data até hoje.', 'error');
      return;
    }
    const marca = { data, por: quemConsidera, em: Date.now(), motivo: (motivo || '').trim() };
    // fecha o formulário antes: o banco pode redesenhar na mesma hora
    form = null;
    substituirConfig({ consideradas: comConsiderada(calcAtual.estado.config, fid, etapa, marca) });
    desenhar(calcAtual);
    toast(`${etapaPorId[etapa].curto} do ${nomeForno} considerada feita em ${completa(data)}. Conta na Curva S e na medição; vai para a Curva S do Excel no próximo "Atualizar planilhas".`, 'ok', 8000);
  }

  function desfazerConsiderada(x) {
    if (!confirm(`Desfazer o "considerado feito" de ${etapaPorId[x.etapa].nome} no ${nomeForno}?\n\nAs primárias que faltam voltam a contar como pendentes na Curva S e na medição.`)) return;
    substituirConfig({ consideradas: comConsiderada(calcAtual.estado.config, fid, x.etapa, null) });
    toast('Pronto: a etapa voltou a contar só o que foi feito.', 'ok');
  }

  /** Etapas consideradas feitas e, para o planejador, o botão e o formulário. */
  function secaoConsiderar(calc) {
    const etapas = etapasConsideraveis(calc, fid);
    const marcadas = etapas.filter((x) => x.marca);
    const pendentes = etapas.filter((x) => x.pendente);
    if (!marcadas.length && !(quemConsidera && pendentes.length)) return null;
    const itens = marcadas.map((x) => el('div', { class: 'considerada' }, [
      el('span', { class: 'considerada-marca', html: ic.check(14) }),
      el('div', {}, [
        el('strong', {}, `${etapaPorId[x.etapa].nome}: considerada feita em ${completa(x.marca.data)}`),
        el('small', {}, [
          x.consideradas ? `${x.consideradas} de 6 primárias contam por esta marca` : 'as 6 primárias já foram feitas de verdade',
          x.marca.por ? ` · por ${x.marca.por}` : '',
          x.marca.motivo ? ` · ${x.marca.motivo}` : ''
        ].join(''))
      ]),
      quemConsidera ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => desfazerConsiderada(x) }, 'Desfazer') : null
    ]));
    let acao = null;
    if (quemConsidera && pendentes.length && !form) {
      acao = el('button', {
        class: 'btn btn-outline btn-sm', type: 'button',
        onclick: () => {
          form = { etapa: pendentes[pendentes.length - 1].etapa, data: hoje(), motivo: '' };
          desenhar(calcAtual);
        }
      }, [el('span', { html: ic.check(15), style: { display: 'inline-flex' } }), 'Considerar feito']);
    } else if (quemConsidera && pendentes.length) {
      if (!pendentes.some((x) => x.etapa === form.etapa)) form.etapa = pendentes[pendentes.length - 1].etapa;
      acao = el('div', { class: 'considerar-form' }, [
        el('div', { class: 'field' }, [
          el('label', { class: 'field-label', for: 'cons-etapa' }, 'Etapa com pendência'),
          el('select', { id: 'cons-etapa', class: 'select', onchange: (ev) => { form.etapa = ev.target.value; } },
            pendentes.map((x) => el('option', { value: x.etapa, selected: x.etapa === form.etapa }, `${etapaPorId[x.etapa].nome} (${x.reais} de 6 feitas)`)))
        ]),
        el('div', { class: 'field' }, [
          el('label', { class: 'field-label', for: 'cons-data' }, 'Contar como feita em'),
          el('input', { id: 'cons-data', class: 'input', type: 'date', value: form.data, max: hoje(), onchange: (ev) => { form.data = ev.target.value; } })
        ]),
        el('div', { class: 'field' }, [
          el('label', { class: 'field-label', for: 'cons-motivo' }, 'Motivo (fica registrado)'),
          el('input', { id: 'cons-motivo', class: 'input', type: 'text', maxlength: 200, value: form.motivo, placeholder: 'Ex.: cliente aceitou pagar com a pendência', oninput: (ev) => { form.motivo = ev.target.value; } })
        ]),
        el('p', { class: 'fraco' }, 'As primárias que faltam nessa etapa passam a contar como feitas nessa data, na Curva S (do app e do Excel), na medição e nos indicadores. O mapa, o RDO e o Mapa Visual do Excel continuam mostrando a pendência. Se o serviço for feito depois, o lançamento do campo vale no lugar da marca.'),
        el('div', { class: 'toolbar' }, [
          el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: confirmarConsiderada }, 'Confirmar'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { form = null; desenhar(calcAtual); } }, 'Cancelar')
        ])
      ]);
    }
    return el('div', { class: 'pilha considerar' }, [
      el('div', { class: 'titulo-secao' }, ['Considerado feito', marcadas.length ? el('small', {}, `${marcadas.length}`) : null]),
      itens.length ? el('div', { class: 'pilha', style: { gap: '8px' } }, itens) : null,
      acao
    ]);
  }

  function desenhar(calc) {
    const fc = calc.fornos[fid];
    const idxs = idxsDoForno(fid);
    const av = avancoFisico(calc, idxs);
    const ck = checklists(calc)[fid];
    const proxima = ETAPAS.find((e) => f.prims.some((pid) => situacaoAlvo(calc, e.id, pid).ok));
    const lancs = calc.validos.filter((l) => l.prims.some((pid) => primariaPorId[pid].fornoId === fid)).reverse();
    folha.montar({
      titulo: nomeForno,
      subtitulo: fc.concluidoEm ? `Concluído em ${completa(fc.concluidoEm)}${calc.estado.config?.consideradas?.[`${fid}|massa1200`] ? ' (com etapa considerada feita)' : ''}` : `${Math.round(av * 100)}% do avanço físico do forno`,
      corpo: [
        el('div', { class: 'entre' }, [seis(calc, fid), ck ? statusChip(ck.status, ck.status === 'aprovado' ? `Checklist nº ${ck.numero}` : `Checklist: ${NOME_STATUS[ck.status].toLowerCase()}`) : null]),
        el('div', { class: 'linha-tempo' }, ETAPAS.map((e, k) => {
          // feitas de verdade; as consideradas feitas aparecem à parte
          const datas = idxs.map((i) => reaisDe(calc)[i][k]).filter(Boolean).sort();
          const feitas = datas.length;
          const consideradas = idxs.filter((i) => calc.considerada?.[i]?.[k]).length;
          const classe = feitas + consideradas === 6 ? 'feita' : feitas ? 'parcial' : '';
          const nCons = consideradas ? `${consideradas} considerada${consideradas > 1 ? 's' : ''} feita${consideradas > 1 ? 's' : ''}` : '';
          const texto = feitas === 6 ? 'As 6 primárias' : feitas ? [`${feitas} de 6 primárias`, nCons].filter(Boolean).join(' · ') : nCons || 'Ainda não';
          return el('div', { class: `lt-item cor-${e.id} ${classe}` }, [
            el('span', { class: 'lt-marca', html: feitas + consideradas === 6 ? ic.check(16) : iconeEtapa(e.id, 15) }),
            el('div', {}, [el('strong', {}, e.nome), el('span', {}, texto)]),
            el('span', { class: 'data' }, feitas ? (datas[0] === datas[datas.length - 1] ? curta(datas[0]) : `${curta(datas[0])} a ${curta(datas[datas.length - 1])}`) : '')
          ]);
        })),
        lancs.length
          ? el('div', { class: 'pilha' }, [
              el('div', { class: 'titulo-secao' }, ['Lançamentos', el('small', {}, `${lancs.length}`)]),
              el('div', { class: 'feed' }, lancs.slice(0, 12).map((l) => {
                const e = ETAPAS.find((x) => x.id === l.etapa);
                return el('div', { class: `feed-item cor-${e.id}` }, [
                  el('span', { class: 'feed-icone', html: iconeEtapa(e.id, 18) }),
                  el('div', { class: 'feed-texto' }, [el('strong', {}, `${e.curto} · ${l.prims.filter((p) => primariaPorId[p].fornoId === fid).length} primária(s)`), el('span', {}, `${l.autor?.nome || ''} · dia ${curta(l.data)}${l.obs ? ` · ${l.obs}` : ''}`)]),
                  aoCancelar ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => aoCancelar(l) }, 'Cancelar') : el('span', { class: 'feed-quando' }, haQuanto(l.criadoEmLocal))
                ]);
              }))
            ])
          : el('p', { class: 'fraco', style: { fontSize: '13.5px' } }, fc.concluidoEm || fc.minimo >= 0 ? 'Etapas vindas da planilha de controle (antes do app).' : 'Nenhuma etapa lançada neste forno ainda.'),
        secaoConsiderar(calc)
      ],
      pe: [
        aoChecklist && ck ? el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { folha.fechar(); aoChecklist(fid); } }, [el('span', { html: ic.camera(18) }), `Fotos do checklist (${ck.origem === 'planilha' ? 'planilha' : `${ck.nFotos}/8`})`]) : null,
        aoLancar && proxima ? el('button', { class: `btn btn-brasa`, style: { flex: 1 }, type: 'button', onclick: () => { folha.fechar(); aoLancar(proxima.id, fid); } }, [el('span', { html: iconeEtapa(proxima.id, 20) }), `Lançar ${noMeio(proxima)}`]) : null
      ].filter(Boolean)
    });
  }
  return folha;
}
