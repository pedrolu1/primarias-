// Configuração (planejador e administrador): meta do BM, numeração do RDO,
// base histórica vinda da Gestão Visual, pesos das etapas e os cadastros.
import { el } from '../../base/dom.js';
import { ETAPAS, MATERIAIS, EFETIVO_MODELO, CONTRATOS, NIVEL_NOME, RDO_ULTIMO } from '../../data/obra.js';
import { SEED_ATE } from '../../data/seed.js';
import { pesosNormalizados, rdoUltimo, datasDesfeitas, semAsDesfeitas } from '../../lib/calculo.js';
import { salvarConfig, salvarBase, substituirConfig } from '../../lib/banco.js';
import { guardarModelo } from '../../lib/modelos.js';
import { regravarDesfeitas } from '../../lib/pasta.js';
import { completa, curta } from '../../lib/datas.js';
import { toast } from '../../base/toast.js';

let importando = false;
// fornos desmarcados no cartão das datas desfeitas (começam todos marcados)
const desmarcados = new Set();
let trazendo = false;

/**
 * Datas que a Gestão Visual desfez: lançamentos cujas datas sumiram da
 * planilha depois de o app gravar. O planejador marca o que volta a contar
 * (e é regravado na planilha) e deixa de fora o que apagou de propósito.
 */
function cartaoDesfeitas(calc, pode, redesenhar) {
  const fornos = datasDesfeitas(calc);
  if (!fornos.length) return null;
  const marcados = fornos.filter((f) => !desmarcados.has(f.fid));
  const total = (lista) => lista.reduce((n, f) => n + f.itens.length, 0);
  const etapa = (id) => ETAPAS.find((e) => e.id === id)?.curto || id;
  const resumo = (itens) => {
    const grupos = new Map();
    for (const i of itens) {
      const k = `${i.etapa}|${i.data}`;
      grupos.set(k, (grupos.get(k) || 0) + 1);
    }
    return [...grupos.entries()].map(([k, n]) => {
      const [e, d] = k.split('|');
      return `${etapa(e)} ${curta(d)} (${n} ${n === 1 ? 'primária' : 'primárias'})`;
    }).join(' · ');
  };
  const quando = (itens) => {
    const t = Math.max(0, ...itens.map((i) => i.quando || 0));
    return t ? `saiu do app em ${new Date(t).toLocaleDateString('pt-BR')}` : '';
  };
  const trazer = async () => {
    const itens = marcados.flatMap((f) => f.itens);
    if (!itens.length || trazendo) return;
    if (!confirm(`Trazer de volta ${itens.length} ${itens.length === 1 ? 'data' : 'datas'} de ${marcados.length} ${marcados.length === 1 ? 'forno' : 'fornos'}?\n\nOs lançamentos voltam a contar no app e as datas são gravadas de novo na Gestão Visual, nas células vazias.`)) return;
    trazendo = true;
    redesenhar();
    try {
      const mudancas = semAsDesfeitas(calc.estado.config, itens);
      substituirConfig(mudancas);
      const pronto = (c) => !itens.some((i) => [].concat(c?.estado.config?.apagadasNaPlanilha?.[i.chave] || []).includes(i.data));
      const gravou = await regravarDesfeitas(itens.flatMap((i) => i.ids), pronto);
      toast(gravou ? 'Pronto. As datas voltaram para o app e estão sendo gravadas na Gestão Visual.' : 'As datas voltaram para o app. Elas vão para a Gestão Visual quando o painel abrir com a pasta conectada.', 'ok', 7000);
    } finally {
      trazendo = false;
      redesenhar();
    }
  };
  return el('section', { class: 'cartao' }, [
    el('div', { class: 'cartao-topo' }, [el('div', {}, [
      el('h3', {}, 'Datas que a planilha desfez'),
      el('p', {}, `São ${total(fornos)} datas de lançamentos que o app gravou na Gestão Visual e depois sumiram dela. Por isso o app parou de contar esses lançamentos. Marque o que deve voltar: o app volta a contar e grava as datas de novo na planilha. Desmarque o que você apagou de propósito.`)
    ])]),
    el('div', { class: 'desfeitas-lista' }, fornos.map((f) => el('label', { class: 'desfeita' }, [
      el('input', {
        type: 'checkbox', checked: !desmarcados.has(f.fid), disabled: !pode || trazendo,
        onchange: (ev) => {
          if (ev.target.checked) desmarcados.delete(f.fid);
          else desmarcados.add(f.fid);
          redesenhar();
        }
      }),
      el('span', {}, [
        el('strong', {}, f.fid.replace('-', ' ')),
        el('small', {}, [resumo(f.itens), quando(f.itens)].filter(Boolean).join(' · '))
      ])
    ]))),
    pode ? el('div', { class: 'toolbar' }, [
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: trazendo || !marcados.length, onclick: trazer }, trazendo ? 'Trazendo de volta…' : `Trazer de volta (${total(marcados)} ${total(marcados) === 1 ? 'data' : 'datas'})`),
      el('button', {
        class: 'btn btn-ghost btn-sm', type: 'button', disabled: trazendo,
        onclick: () => {
          if (desmarcados.size) desmarcados.clear();
          else fornos.forEach((f) => desmarcados.add(f.fid));
          redesenhar();
        }
      }, desmarcados.size ? 'Marcar todos' : 'Desmarcar todos')
    ]) : null
  ]);
}

export function paginaConfig(ctx) {
  const { calc, leitura } = ctx;
  const cfg = calc.estado.config || {};
  const base = calc.estado.base;
  const norm = pesosNormalizados(cfg);
  const pode = !leitura;
  const ultimo = rdoUltimo(calc);
  const redesenhar = () => location.hash.slice(2) === 'config' && ctx.redesenhar();

  const importar = () => {
    const entrada = el('input', {
      type: 'file', accept: '.xlsx,.xlsm', style: { display: 'none' },
      onchange: async (ev) => {
        const arq = ev.target.files[0];
        entrada.remove();
        if (!arq) return;
        importando = true;
        redesenhar();
        try {
          const { lerBaseDaGestaoVisual } = await import('../../lib/planilhas.js');
          const nova = lerBaseDaGestaoVisual(new Uint8Array(await arq.arrayBuffer()));
          // só servem para a sincronização da pasta
          delete nova.presentes;
          delete nova.atualizadaEm;
          if (!confirm(`Atualizar a base com "${arq.name}"?\n\nDados até ${completa(nova.ate)}${nova.faltando ? `; ${nova.faltando} primárias não estão na planilha e ficam pendentes` : ''}. As datas da planilha valem; os lançamentos do app preenchem o que ela não tem.`)) return;
          await salvarBase({ ...nova, fonte: arq.name, importadoEm: Date.now() });
          await guardarModelo('gestao-visual', arq);
          toast('Base atualizada. O mapa e a curva já usam os dados novos.', 'ok', 6000);
        } catch (err) {
          toast(err?.message?.startsWith('Não achei') || err?.message?.startsWith('A aba') ? err.message : 'Não consegui ler a planilha. Confira se é a Gestão Visual.', 'error', 7000);
        } finally {
          importando = false;
          redesenhar();
        }
      }
    });
    document.body.appendChild(entrada);
    entrada.click();
  };

  const numero = (rotulo, valor, aoMudar, extra = {}) => el('label', { class: 'field' }, [
    el('span', { class: 'field-label' }, rotulo),
    el('input', { class: 'input', type: 'number', value: valor, disabled: !pode, onchange: (ev) => aoMudar(ev.target.value), ...extra })
  ]);

  return [
    cartaoDesfeitas(calc, pode, redesenhar),
    el('div', { class: 'painel-grade' }, [
      el('section', { class: 'cartao' }, [
        el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Previsto e numeração'), el('p', {}, 'O previsto de cada semana vem da planilha da Curva S (sincronizada pela pasta). A numeração do RDO continua a da planilha; ajuste aqui só se precisar.')])]),
        el('div', { class: 'rdo-edicao' }, [
          numero('Último RDO emitido fora do app (nº)', ultimo.numero, (v) => salvarConfig({ rdoUltimo: { ...ultimo, numero: Math.max(0, Math.round(Number(v) || RDO_ULTIMO.numero)), manual: true } }), { min: 0 }),
          el('label', { class: 'field' }, [
            el('span', { class: 'field-label' }, 'Data desse último RDO'),
            el('input', { class: 'input', type: 'date', value: ultimo.data, disabled: !pode, onchange: (ev) => ev.target.value && salvarConfig({ rdoUltimo: { ...ultimo, data: ev.target.value, manual: true } }) })
          ])
        ])
      ]),
      el('section', { class: 'cartao' }, [
        el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Base da planilha de Gestão Visual'), el('p', {}, 'O histórico antes do app: datas de demolição, instalação e revestimento e o andaime de cada primária. As datas da planilha valem; os lançamentos do app preenchem o que ela não tem.')])]),
        el('p', { style: { fontSize: '14px' } }, base?.baterias
          ? `Importada de "${base.fonte || 'planilha'}"${base.importadoEm ? ` em ${new Date(base.importadoEm).toLocaleDateString('pt-BR')}` : ''}, com dados até ${completa(base.ate)}.`
          : `A que veio com o app, com dados até ${completa(SEED_ATE)}.`),
        pode ? el('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: importando, style: { alignSelf: 'flex-start' }, onclick: importar }, importando ? 'Lendo a planilha…' : 'Atualizar pela Gestão Visual') : null
      ])
    ]),
    el('div', { class: 'painel-grade' }, [
      el('section', { class: 'cartao' }, [
        el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Peso de cada etapa'), el('p', {}, 'Define o avanço físico: quanto cada etapa vale do serviço de uma primária. Pode usar horas, custo ou percentual; o app converte. Sem peso, as etapas valem igual e a desmontagem não conta.')])]),
        el('div', { class: 'pesos' }, ETAPAS.map((e, i) => el('div', { class: `peso-linha cor-${e.id}` }, [
          el('span', { class: 'ponto', style: { width: '14px', height: '14px' } }),
          el('span', {}, [e.nome, el('small', { class: 'fraco', style: { display: 'block', fontSize: '12px' } }, NIVEL_NOME[e.nivel])]),
          el('input', {
            class: 'input', type: 'number', min: 0, step: 'any', value: cfg.pesos?.[e.id] ?? '', placeholder: e.extra ? '0' : '1', disabled: !pode, 'aria-label': `Peso ${e.curto}`,
            onchange: (ev) => {
              const pesos = { ...(cfg.pesos || {}) };
              if (ev.target.value === '') delete pesos[e.id];
              else pesos[e.id] = Math.max(0, Number(ev.target.value) || 0);
              salvarConfig({ pesos });
              toast('Peso salvo. O avanço físico já foi recalculado.', 'ok');
            }
          }),
          el('output', {}, `${(norm[i] * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`)
        ])))
      ]),
      el('section', { class: 'cartao' }, [
        el('div', { class: 'cartao-topo' }, [el('div', {}, [el('h3', {}, 'Materiais por primária'), el('p', {}, 'Da memória de cálculo do RDO. O consumo entra no dia em que a etapa é lançada.')])]),
        el('div', { class: 'table-wrap' }, el('table', { class: 'data-table tabela-compacta' }, [
          el('thead', {}, el('tr', {}, ['Material', 'Un.', 'Por primária', 'Etapa'].map((t, i) => el('th', { class: i === 2 ? 'n' : '' }, t)))),
          el('tbody', {}, MATERIAIS.map((m) => el('tr', {}, [el('td', {}, m.nome), el('td', {}, m.unidade), el('td', { class: 'n' }, String(m.porPrimaria)), el('td', {}, ETAPAS.find((e) => e.id === m.etapa).curto)])))
        ])),
        el('div', { class: 'table-wrap' }, el('table', { class: 'data-table tabela-compacta tabela-estreita' }, [
          el('thead', {}, el('tr', {}, [el('th', {}, 'Efetivo previsto'), el('th', { class: 'n' }, 'Diurno')])),
          el('tbody', {}, [...EFETIVO_MODELO.mod, ...EFETIVO_MODELO.moi, ...EFETIVO_MODELO.equipamentos].map(([f, n]) => el('tr', {}, [el('td', {}, f), el('td', { class: 'n' }, String(n))])))
        ])),
        el('div', { class: 'pilha', style: { gap: '6px', fontSize: '14px' } }, CONTRATOS.map((c) => el('div', { class: 'entre' }, [el('span', {}, `${c.nome} · bateria ${c.bateria}`), el('span', { class: `status-chip ${c.ativo ? 'enviado' : 'aprovado'}` }, c.ativo ? 'em andamento' : 'encerrado')])))
      ])
    ])
  ];
}
