// Pré-visualização do checklist na tela, no desenho do formulário
// FOR.CEVP.001-R0: as mesmas duas páginas do PDF (dados, itens e material;
// fotos, laudo e assinaturas). Classes com prefixo ck- para não pegar estilos
// do resto do app.
import { el } from '../base/dom.js';
import { abrirFolha } from './base.js';
import { ic } from '../lib/icones.js';
import { CHECKLIST_MODELO, ITENS_CHECKLIST, MATERIAIS_CHECKLIST, SLOTS_FOTO, LADOS } from '../data/obra.js';
import { dadosChecklist } from '../lib/calculo.js';
import { toast } from '../base/toast.js';

const dataBr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const caixinha = (marcado) => el('span', { class: 'ck-caixa' }, marcado ? 'X' : '');
const rotulo = (t) => el('b', {}, t);

function paginaDados(d) {
  return el('div', { class: 'ck-pagina' }, [
    el('div', { class: 'ck-cab' }, [
      el('div', { class: 'ck-sgi' }, 'SGI'),
      el('div', { class: 'ck-titulo' }, ['CHECK LIST', el('br'), 'ENTREGA DOS SERVIÇOS DAS VÁLVULAS PRIMÁRIAS']),
      el('div', { class: 'ck-logo' }, el('img', { src: 'marcas/reframax.png', alt: 'Reframax' }))
    ]),
    el('div', { class: 'ck-linha ck-elab' }, [rotulo('DATA DE ELABORAÇÃO DO FORMULÁRIO:'), el('span', {}, CHECKLIST_MODELO.elaboracao), rotulo('CÓDIGO:'), el('span', {}, CHECKLIST_MODELO.codigo)]),
    el('div', { class: 'ck-linha ck-projeto' }, [
      rotulo('CLIENTE / PROJETO:'),
      el('span', {}, CHECKLIST_MODELO.projeto),
      el('div', { class: 'ck-numero' }, [rotulo('Nº'), el('span', {}, d.numero ? String(d.numero) : '')])
    ]),
    el('div', { class: 'ck-linha ck-grade4' }, [
      rotulo('CENTRO DE CUSTO:'), el('span', {}, CHECKLIST_MODELO.centroCusto),
      rotulo('Nº P.O.:'), el('span', {}, CHECKLIST_MODELO.po),
      rotulo('Nº DESENHO TÉCNICO:'), el('span', {}, CHECKLIST_MODELO.desenho),
      rotulo('REVISÃO:'), el('span', {}, CHECKLIST_MODELO.revisao)
    ]),
    el('div', { class: 'ck-linha ck-tipo' }, [rotulo('TIPO DE SERVIÇO:'), ...CHECKLIST_MODELO.tiposServico.map((t) => el('span', {}, [caixinha(t === CHECKLIST_MODELO.tipoServico), t]))]),
    el('div', { class: 'ck-linha ck-local' }, [
      rotulo('ÁREA:'), el('span', {}, CHECKLIST_MODELO.area), rotulo('BATERIA:'), el('span', {}, d.bateria),
      rotulo('BLOCO:'), el('span', {}, d.bloco), rotulo('FORNO:'), el('span', {}, String(d.forno)), rotulo('LADO:'), el('span', {}, d.lado)
    ]),
    el('div', { class: 'ck-linha ck-datas' }, [
      rotulo('DATA DO SERVIÇO:'), rotulo('INÍCIO:'), el('span', {}, dataBr(d.inicio)), rotulo('TÉRMINO:'), el('span', {}, dataBr(d.termino)),
      rotulo('PERÍODO DE MEDIÇÃO:'), el('span', {}, d.periodo)
    ]),
    el('table', { class: 'ck-itens' }, [
      el('thead', {}, el('tr', {}, [el('th', {}, 'ITEM'), el('th', {}, 'DESCRIÇÃO DA TAREFA / ATIVIDADE'), el('th', {}, 'SITUAÇÃO')])),
      el('tbody', {}, ITENS_CHECKLIST.flatMap((g) => [
        el('tr', { class: 'ck-grupo' }, [el('td', {}, g.id), el('td', {}, g.titulo), el('td')]),
        ...g.itens.map(([n, t]) => el('tr', {}, [el('td', {}, n), el('td', {}, t), el('td', { class: d.itens[n] !== 'OK' ? 'ck-fora' : '' }, d.itens[n])]))
      ]))
    ]),
    el('div', { class: 'ck-legenda' }, [rotulo('LEGENDAS:'), el('span', {}, 'N/A - NÃO APLICÁVEL'), el('span', {}, 'NC - NÃO CONFORME'), el('span', {}, 'OK - CONFORME ESPECIFICADO')]),
    el('div', { class: 'ck-faixa' }, 'TABELA DE APLICAÇÃO DE MATERIAL'),
    el('table', { class: 'ck-material' }, [
      el('thead', {}, [
        el('tr', {}, [el('th', { rowspan: 2 }, 'DESCRIÇÃO'), el('th', { rowspan: 2 }, 'ESPECIFICAÇÃO'), el('th', { rowspan: 2 }, 'UNID. MEDIDA'), el('th', { colspan: 2 }, 'QUANTIDADE'), el('th', { rowspan: 2 }, 'DATA DE VALIDADE')]),
        el('tr', {}, [el('th', {}, 'PREV.'), el('th', {}, 'REAL.')])
      ]),
      el('tbody', {}, [...MATERIAIS_CHECKLIST, null, null].map((m) => el('tr', {}, m ? [m.desc, m.espec, m.unid, m.prev, m.real, m.validade].map((v) => el('td', {}, String(v))) : Array.from({ length: 6 }, () => el('td', {}, ' ')))))
    ]),
    el('div', { class: 'ck-pagina-n' }, 'PÁGINA 01/02')
  ]);
}

function paginaFotos(d, fotos) {
  const celula = (s) => el('div', { class: 'ck-foto' }, [
    el('div', { class: 'ck-foto-titulo' }, s.titulo),
    el('div', { class: 'ck-foto-img' }, fotos[s.id]?.imagem ? el('img', { src: fotos[s.id].imagem, alt: s.titulo }) : el('span', {}, d.checklist?.origem === 'planilha' ? 'Aprovado antes do app' : 'Sem foto'))
  ]);
  return el('div', { class: 'ck-pagina' }, [
    el('div', { class: 'ck-faixa ck-cinza' }, 'REGISTROS FOTOGRÁFICOS'),
    el('div', { class: 'ck-fotos' }, LADOS.map((lado) => el('div', { class: 'ck-fotos-lado' }, [
      el('div', { class: 'ck-lado' }, `LADO ${lado.id}`),
      ...SLOTS_FOTO.filter((s) => s.lado === lado.id).map(celula)
    ]))),
    el('div', { class: 'ck-faixa ck-cinza' }, 'LAUDO FINAL'),
    el('div', { class: 'ck-linha ck-laudo' }, ['APROVADO', 'APROVADO COM RESSALVAS', 'REPROVADO'].map((t) => el('span', {}, [caixinha(false), t]))),
    el('div', { class: 'ck-faixa ck-cinza' }, 'OBSERVAÇÕES / COMENTÁRIOS DA CONTRATANTE (TERNIUM)'),
    el('div', { class: 'ck-obs' }),
    el('div', { class: 'ck-faixa ck-cinza' }, 'ASSINATURAS'),
    el('div', { class: 'ck-assinaturas' }, ['CONTRATADA (REFRAMAX)', 'CONTRATANTE (TERNIUM)'].map((t) => el('div', {}, [el('div', { class: 'ck-ass-cab' }, t), el('div', { class: 'ck-ass-corpo' }, 'CARIMBO / DATA:')]))),
    el('div', { class: 'ck-pagina-n' }, 'PÁGINA 02/02')
  ]);
}

/** As duas páginas do formulário de um forno, prontas para a tela. */
export function folhaChecklist(calc, fid, fotos = {}) {
  const d = dadosChecklist(calc, fid);
  // no celular a página encolhe para caber: um toque amplia (rola para os lados), outro volta
  const folha = el('div', { class: 'ck-folha', title: 'Toque para ampliar ou reduzir', onclick: () => folha.classList.toggle('ampliada') }, [paginaDados(d), paginaFotos(d, fotos)]);
  // as páginas têm a largura de uma A4; encolhem para caber na tela
  const ro = new ResizeObserver(([e]) => {
    if (!folha.isConnected) return ro.disconnect();
    const w = e.contentRect.width;
    if (w) folha.style.setProperty('--ck-zoom', String(Math.min(1, w / 794)));
  });
  ro.observe(folha);
  return folha;
}

/** Abre a pré-visualização, com o botão de baixar o PDF. */
export function abrirPreviaChecklist(calc, fid, fotos) {
  const botao = el('button', {
    type: 'button', class: 'btn btn-primary', style: { flex: 1 },
    onclick: async () => {
      botao.disabled = true;
      try {
        const { pdfChecklists, baixar } = await import('../lib/documentos.js');
        const d = dadosChecklist(calc, fid);
        const r = await pdfChecklists([{ fid }], { calc });
        baixar(r.blob, `Checklist ${fid}${d.numero ? ` n${d.numero}` : ''}.pdf`, 'application/pdf');
      } catch {
        toast('Não consegui gerar o PDF agora. Tente de novo.', 'error');
      } finally {
        botao.disabled = false;
      }
    }
  }, [el('span', { html: ic.download(18) }), 'Baixar PDF']);
  abrirFolha({
    titulo: 'Pré-visualização do checklist',
    subtitulo: innerWidth < 760 ? 'Toque na página para ampliar' : 'Como fica o formulário FOR.CEVP.001 deste forno',
    classe: 'folha-previa',
    corpo: [folhaChecklist(calc, fid, fotos)],
    pe: [botao]
  });
}
