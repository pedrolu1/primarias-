// Documentos gerados no aparelho: download de arquivos e o PDF do checklist
// de entrega no formulário FOR.CEVP.001 (2 páginas A4 por forno).
import { SLOTS_FOTO, LADOS, CHECKLIST_MODELO, ITENS_CHECKLIST, MATERIAIS_CHECKLIST } from '../data/obra.js';
import { dadosChecklist } from './calculo.js';
import { lerFotos } from './banco.js';

export function baixar(bytes, nome, tipo = 'application/octet-stream') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** "Gestão Visual.xlsx" → "Gestão Visual (app 17-11-2026).xlsx" */
export function nomeAtualizado(original, data = new Date()) {
  const carimbo = `${String(data.getDate()).padStart(2, '0')}-${String(data.getMonth() + 1).padStart(2, '0')}-${data.getFullYear()}`;
  const m = /^(.*?)(?: \(app [\d-]+\))?(\.[^.]+)$/.exec(original || 'planilha.xlsx');
  return `${m[1]} (app ${carimbo})${m[2]}`;
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const TIPO_XLSM = 'application/vnd.ms-excel.sheet.macroEnabled.12';

/** Recorta a foto no formato do quadro (preenche, como no formulário), já reduzida. */
function recortar(dataUrl, proporcao, maxLado, qualidade) {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      let sw = iw;
      let sh = iw / proporcao;
      if (sh > ih) {
        sh = ih;
        sw = ih * proporcao;
      }
      const k = Math.min(1, maxLado / sw);
      const c = document.createElement('canvas');
      c.width = Math.round(sw * k);
      c.height = Math.round(sh * k);
      c.getContext('2d').drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', qualidade));
    };
    img.onerror = () => ok(null);
    img.src = dataUrl;
  });
}

async function carregarImagem(url) {
  try {
    const blob = await (await fetch(url)).blob();
    const dataUrl = await new Promise((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = erro;
      r.readAsDataURL(blob);
    });
    const dim = await new Promise((ok) => {
      const img = new Image();
      img.onload = () => ok({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => ok({ w: 1, h: 1 });
      img.src = dataUrl;
    });
    return { dataUrl, ...dim };
  } catch {
    return null;
  }
}

const dataBr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

/**
 * PDF do checklist no formulário FOR.CEVP.001-R0, igual ao modelo da Reframax:
 * página 1 com o cabeçalho, os itens e a tabela de material; página 2 com as
 * 8 fotos (lado LM e lado LC), o laudo e as assinaturas. Um forno por par de
 * páginas. itens: [{ fid }]; calc: o cálculo atual (datas, número, itens).
 * reduzido: fotos menores (para o PDF do BM inteiro).
 */
export async function pdfChecklists(itens, { calc, reduzido = false, aoProgresso = null } = {}) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logo = await carregarImagem('marcas/reframax.png');
  const X = 8;
  const L = 194; // largura útil
  const AZUL = [47, 117, 181];
  const VERDE = [198, 224, 180];
  const CINZA = [217, 217, 217];
  let semFotos = 0;

  const caixa = (x, y, w, h, fill = null) => {
    pdf.setDrawColor(0);
    pdf.setLineWidth(0.25);
    if (fill) {
      pdf.setFillColor(...fill);
      pdf.rect(x, y, w, h, 'FD');
    } else pdf.rect(x, y, w, h);
  };
  const texto = (t, x, y, { tam = 8, negrito = false, cor = [0, 0, 0], alinha = 'left', largura = null } = {}) => {
    pdf.setFont('helvetica', negrito ? 'bold' : 'normal');
    pdf.setFontSize(tam);
    pdf.setTextColor(...cor);
    pdf.text(String(t ?? ''), x, y, { align: alinha, ...(largura ? { maxWidth: largura } : {}) });
  };
  const faixa = (t, y, h, cor, corTexto = [255, 255, 255]) => {
    caixa(X, y, L, h, cor);
    texto(t, X + L / 2, y + h / 2 + 1.2, { tam: 8, negrito: true, alinha: 'center', cor: corTexto });
  };
  const marcar = (x, y, marcado) => {
    caixa(x, y, 6, 4.5);
    if (marcado) texto('X', x + 3, y + 3.5, { tam: 9, negrito: true, alinha: 'center' });
  };

  for (let k = 0; k < itens.length; k++) {
    aoProgresso?.(k, itens.length);
    const d = dadosChecklist(calc, itens[k].fid);
    const fotos = await lerFotos(d.fid);
    if (!Object.keys(fotos).length) semFotos++;
    if (k > 0) pdf.addPage();

    // ---------------- página 1 ----------------
    let y = 8;
    caixa(X, y, 34, 18);
    texto('SGI', X + 17, y + 11.5, { tam: 14, negrito: true, alinha: 'center', cor: [70, 70, 70] });
    caixa(X + 34, y, L - 34 - 40, 18);
    texto('CHECK LIST', X + 34 + (L - 74) / 2, y + 7.5, { tam: 10, negrito: true, alinha: 'center' });
    texto('ENTREGA DOS SERVIÇOS DAS VÁLVULAS PRIMÁRIAS', X + 34 + (L - 74) / 2, y + 12.8, { tam: 10, negrito: true, alinha: 'center' });
    caixa(X + L - 40, y, 40, 18);
    if (logo) {
      const w = 34;
      const h = (w * logo.h) / logo.w;
      pdf.addImage(logo.dataUrl, 'PNG', X + L - 40 + 3, y + (18 - h) / 2, w, h);
    }
    y += 18;
    caixa(X, y, L, 5.5);
    texto('DATA DE ELABORAÇÃO DO FORMULÁRIO:', X + 112, y + 3.8, { tam: 6.5, negrito: true, alinha: 'right' });
    texto(CHECKLIST_MODELO.elaboracao, X + 128, y + 3.8, { tam: 6.5, alinha: 'center' });
    texto('CÓDIGO:', X + 160, y + 3.8, { tam: 6.5, negrito: true, alinha: 'right' });
    texto(CHECKLIST_MODELO.codigo, X + L - 2, y + 3.8, { tam: 6.5, alinha: 'right' });

    y += 8;
    caixa(X, y, L - 40, 17);
    texto('CLIENTE /', X + 3, y + 6.5, { tam: 7.5, negrito: true });
    texto('PROJETO:', X + 3, y + 10.5, { tam: 7.5, negrito: true });
    texto(CHECKLIST_MODELO.projeto, X + 26, y + 6.5, { tam: 7.5, largura: L - 40 - 30 });
    caixa(X + L - 40, y, 40, 17);
    texto('Nº', X + L - 34, y + 10.5, { tam: 10, negrito: true });
    caixa(X + L - 26, y + 3, 23, 11, VERDE);
    texto(d.numero ? String(d.numero) : '', X + L - 14.5, y + 10.6, { tam: 13, negrito: true, alinha: 'center' });

    y += 17;
    caixa(X, y, L, 11);
    texto('CENTRO DE', X + 3, y + 4.6, { tam: 7, negrito: true });
    texto('CUSTO:', X + 3, y + 8.4, { tam: 7, negrito: true });
    texto(CHECKLIST_MODELO.centroCusto, X + 30, y + 6.8, { tam: 7.5 });
    texto('Nº P.O.:', X + 42, y + 6.8, { tam: 7, negrito: true });
    texto(CHECKLIST_MODELO.po, X + 54, y + 6.8, { tam: 7.5 });
    texto('Nº DESENHO', X + 92, y + 4.6, { tam: 7, negrito: true });
    texto('TÉCNICO:', X + 92, y + 8.4, { tam: 7, negrito: true });
    texto(CHECKLIST_MODELO.desenho, X + 112, y + 6.8, { tam: 6.5, largura: 44 });
    texto('REVISÃO:', X + 158, y + 6.8, { tam: 7, negrito: true });
    texto(CHECKLIST_MODELO.revisao, X + L - 8, y + 6.8, { tam: 7.5, alinha: 'center' });

    y += 11;
    caixa(X, y, L, 9);
    texto('TIPO DE SERVIÇO:', X + 3, y + 5.8, { tam: 7, negrito: true });
    CHECKLIST_MODELO.tiposServico.forEach((t, i) => {
      const x = X + 44 + i * 52;
      marcar(x, y + 2.2, t === CHECKLIST_MODELO.tipoServico);
      texto(t, x + 9, y + 5.8, { tam: 7 });
    });

    y += 9;
    caixa(X, y, L, 8);
    [['ÁREA:', CHECKLIST_MODELO.area, 0], ['BATERIA:', d.bateria, 52], ['BLOCO:', d.bloco, 92], ['FORNO:', String(d.forno), 128], ['LADO:', d.lado, 164]].forEach(([r, v, dx]) => {
      texto(r, X + 3 + dx, y + 5.2, { tam: 7, negrito: true });
      texto(v, X + 3 + dx + (dx ? 16 : 18), y + 5.2, { tam: 7.5 });
    });

    y += 8;
    caixa(X, y, L, 10);
    texto('DATA DO', X + 3, y + 4.4, { tam: 7, negrito: true });
    texto('SERVIÇO:', X + 3, y + 8.2, { tam: 7, negrito: true });
    texto('INÍCIO:', X + 32, y + 6.4, { tam: 7, negrito: true });
    texto(dataBr(d.inicio), X + 44, y + 6.4, { tam: 7.5 });
    texto('TÉRMINO:', X + 72, y + 6.4, { tam: 7, negrito: true });
    texto(dataBr(d.termino), X + 88, y + 6.4, { tam: 7.5 });
    texto('PERÍODO DE', X + 122, y + 4.4, { tam: 7, negrito: true });
    texto('MEDIÇÃO:', X + 122, y + 8.2, { tam: 7, negrito: true });
    texto(d.periodo, X + 142, y + 6.4, { tam: 7.5 });

    // itens
    y += 11;
    const cItem = 14;
    const cSit = 26;
    caixa(X, y, cItem, 5, AZUL);
    caixa(X + cItem, y, L - cItem - cSit, 5, AZUL);
    caixa(X + L - cSit, y, cSit, 5, AZUL);
    texto('ITEM', X + cItem / 2, y + 3.6, { tam: 7, negrito: true, alinha: 'center', cor: [255, 255, 255] });
    texto('DESCRIÇÃO DA TAREFA / ATIVIDADE', X + cItem + (L - cItem - cSit) / 2, y + 3.6, { tam: 7, negrito: true, alinha: 'center', cor: [255, 255, 255] });
    texto('SITUAÇÃO', X + L - cSit / 2, y + 3.6, { tam: 7, negrito: true, alinha: 'center', cor: [255, 255, 255] });
    y += 5;
    const yTabela = y;
    const hLinha = 4.3;
    ITENS_CHECKLIST.forEach((g, gi) => {
      if (gi) y += 2.2;
      pdf.setDrawColor(0);
      pdf.line(X, y, X + L, y);
      texto(g.id, X + cItem / 2, y + 3.1, { tam: 7, negrito: true, alinha: 'center' });
      texto(g.titulo, X + cItem + 1.5, y + 3.1, { tam: 7, negrito: true });
      y += hLinha;
      for (const [n, t] of g.itens) {
        pdf.setDrawColor(150);
        pdf.setLineDashPattern([0.4, 0.4], 0);
        pdf.line(X, y + hLinha, X + L, y + hLinha);
        pdf.setLineDashPattern([], 0);
        texto(n, X + cItem / 2, y + 3.1, { tam: 7, alinha: 'center' });
        texto(t, X + cItem + 1.5, y + 3.1, { tam: 7 });
        texto(d.itens[n], X + L - cSit / 2, y + 3.1, { tam: 7, alinha: 'center', negrito: d.itens[n] !== 'OK' });
        y += hLinha;
      }
    });
    // contorno e divisões das colunas
    pdf.setDrawColor(0);
    pdf.rect(X, yTabela, L, y - yTabela);
    pdf.line(X + cItem, yTabela, X + cItem, y);
    pdf.line(X + L - cSit, yTabela, X + L - cSit, y);
    y += 3;
    texto('LEGENDAS:', X + 3, y + 3, { tam: 7, negrito: true });
    texto('N/A - NÃO APLICÁVEL', X + 50, y + 3, { tam: 7 });
    texto('NC - NÃO CONFORME', X + 95, y + 3, { tam: 7 });
    texto('OK - CONFORME ESPECIFICADO', X + 135, y + 3, { tam: 7 });

    // tabela de material
    y += 7;
    faixa('TABELA DE APLICAÇÃO DE MATERIAL', y, 5, AZUL);
    y += 5;
    const col = [[0, 58, 'DESCRIÇÃO'], [58, 52, 'ESPECIFICAÇÃO'], [110, 22, 'UNID.\nMEDIDA'], [132, 18, 'PREV.'], [150, 18, 'REAL.'], [168, 26, 'DATA DE\nVALIDADE']];
    caixa(X, y, L, 9);
    for (const [dx, w, t] of col) {
      pdf.line(X + dx, y, X + dx, y + 9);
      if (t === 'PREV.' || t === 'REAL.') texto(t, X + dx + w / 2, y + 8, { tam: 6.5, negrito: true, alinha: 'center' });
      else t.split('\n').forEach((parte, i, arr) => texto(parte, X + dx + w / 2, y + (arr.length > 1 ? 4 + i * 3.4 : 5.8), { tam: 6.8, negrito: true, alinha: 'center' }));
    }
    texto('QUANTIDADE', X + 150, y + 3.6, { tam: 6.5, negrito: true, alinha: 'center' });
    pdf.line(X + 132, y + 4.6, X + 168, y + 4.6);
    y += 9;
    for (const m of [...MATERIAIS_CHECKLIST, null, null]) {
      caixa(X, y, L, 4.4);
      for (const [dx] of col) pdf.line(X + dx, y, X + dx, y + 4.4);
      if (m) [m.desc, m.espec, m.unid, m.prev, m.real, m.validade].forEach((v, i) => texto(v, X + col[i][0] + col[i][1] / 2, y + 3.2, { tam: 6.8, alinha: 'center' }));
      y += 4.4;
    }
    texto('PÁGINA 01/02', 105, 290, { tam: 6.5, alinha: 'center' });

    // ---------------- página 2 ----------------
    pdf.addPage();
    y = 8;
    faixa('REGISTROS FOTOGRÁFICOS', y, 6, CINZA, [0, 0, 0]);
    y += 9;
    const wCol = 86;
    const xs = { LM: X + 6, LC: X + L - 6 - wCol };
    for (const lado of LADOS) {
      caixa(xs[lado.id], y, wCol, 5.5);
      texto(`LADO ${lado.id}`, xs[lado.id] + wCol / 2, y + 3.9, { tam: 7.5, negrito: true, alinha: 'center' });
    }
    y += 8;
    const hTitulo = 4.8;
    const hFoto = 44;
    for (let r = 0; r < 4; r++) {
      for (const lado of LADOS) {
        const s = SLOTS_FOTO.filter((x) => x.lado === lado.id)[r];
        const x = xs[lado.id];
        caixa(x, y, wCol, hTitulo);
        texto(s.titulo, x + wCol / 2, y + 3.4, { tam: 7, negrito: true, alinha: 'center' });
        caixa(x, y + hTitulo, wCol, hFoto);
        const f = fotos[s.id];
        if (f?.imagem) {
          const w = wCol - 1.2;
          const h = hFoto - 1.2;
          const img = await recortar(f.imagem, w / h, reduzido ? 900 : 1400, reduzido ? 0.72 : 0.85);
          if (img) pdf.addImage(img, 'JPEG', x + 0.6, y + hTitulo + 0.6, w, h, undefined, 'FAST');
        } else {
          texto(d.checklist?.origem === 'planilha' ? 'Aprovado antes do app' : 'Imagem', x + wCol / 2, y + hTitulo + hFoto / 2, { tam: 7, alinha: 'center', cor: [140, 140, 140] });
        }
      }
      y += hTitulo + hFoto;
    }
    y += 4;
    faixa('LAUDO FINAL', y, 5, CINZA, [0, 0, 0]);
    y += 5;
    caixa(X, y, L, 9);
    [['APROVADO', 10], ['APROVADO COM RESSALVAS', 70], ['REPROVADO', 140]].forEach(([t, dx]) => {
      marcar(X + dx, y + 2.2, false);
      texto(t, X + dx + 9, y + 5.8, { tam: 7 });
    });
    y += 11;
    faixa('OBSERVAÇÕES / COMENTÁRIOS DA CONTRATANTE (TERNIUM)', y, 5, CINZA, [0, 0, 0]);
    y += 5;
    caixa(X, y, L, 16);
    y += 18;
    faixa('ASSINATURAS', y, 5, CINZA, [0, 0, 0]);
    y += 5;
    caixa(X, y, L / 2, 5);
    caixa(X + L / 2, y, L / 2, 5);
    texto('CONTRATADA (REFRAMAX)', X + L / 4, y + 3.6, { tam: 7, alinha: 'center' });
    texto('CONTRATANTE (TERNIUM)', X + (3 * L) / 4, y + 3.6, { tam: 7, alinha: 'center' });
    y += 5;
    const hAss = 286 - y;
    caixa(X, y, L / 2, hAss);
    caixa(X + L / 2, y, L / 2, hAss);
    texto('CARIMBO / DATA:', X + 3, y + hAss - 2, { tam: 7 });
    texto('CARIMBO / DATA:', X + L / 2 + 3, y + hAss - 2, { tam: 7 });
    texto('PÁGINA 02/02', 105, 291, { tam: 6.5, alinha: 'center' });
  }
  aoProgresso?.(itens.length, itens.length);
  return { blob: pdf.output('blob'), semFotos };
}
