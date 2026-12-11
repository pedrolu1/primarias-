// Preenche as planilhas de controle a partir do app, direto no XML do .xlsx:
// só as células de dados mudam; fórmulas, formatação, gráficos, tabelas
// dinâmicas e macros ficam como estavam. Ao abrir, o Excel recalcula tudo e
// atualiza as tabelas dinâmicas.
//   - Gestão Visual: datas de demolição, instalação e revestimento, andaime
//     de cada primária e o "atualizado em" do mapa (a medição fica com a equipe).
//   - Curva S: realizado de cada semana (e, se pedir, a meta do app no previsto).
//   - Resumo da medição (espelho): uma aba nova para o BM, com a relação dos
//     fornos, o número do checklist e o status.
//   - RDO (PLAN-RFX-002): uma aba nova por dia, cópia da última.
//   - Checklist de entrega (FOR.CEVP.001): uma aba nova por forno aprovado,
//     com as fotos dentro das células, e a linha dele na aba "Controle ".
// Funciona no navegador e no Node (testes), sem DOM.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { PRIMARIAS, FORNOS, primariaPorId, contratoAtivo, localMedicao, MATERIAIS, EFETIVO_MODELO, SLOTS_FOTO } from '../data/obra.js';
import { INDICE_ETAPA as IDX, relacaoDoBm, rdoDoDia, observacoesSugeridas, dadosChecklist } from './calculo.js';
import { iso, hoje, inicioDaSemana, somarDias, periodoBm, referenciaBm, completa } from './datas.js';

// ---------------------------------------------------------------------------
// Pacote .xlsx
// ---------------------------------------------------------------------------
export function abrirPacote(bytes) {
  const arquivos = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const textos = new Map();
  return {
    arquivos,
    existe: (p) => p in arquivos || textos.has(p),
    ler(p) {
      if (!textos.has(p)) {
        if (!(p in arquivos)) throw new Error(`parte ausente: ${p}`);
        textos.set(p, strFromU8(arquivos[p]));
      }
      return textos.get(p);
    },
    gravar(p, texto) {
      textos.set(p, texto);
      if (!(p in arquivos)) arquivos[p] = new Uint8Array(0);
    },
    copiar(de, para) {
      arquivos[para] = arquivos[de].slice();
      if (textos.has(de)) textos.set(para, textos.get(de));
    },
    remover(p) {
      delete arquivos[p];
      textos.delete(p);
    },
    gravarBytes(p, bytes) {
      arquivos[p] = bytes;
      textos.delete(p);
    },
    salvar() {
      const saida = {};
      // fotos e imagens já são comprimidas: vão guardadas como estão, sem
      // gastar tempo tentando compactar de novo (as planilhas com fotos são grandes)
      for (const p of Object.keys(arquivos)) saida[p] = textos.has(p) ? strToU8(textos.get(p)) : /\.(jpe?g|png|gif)$/i.test(p) ? [arquivos[p], { level: 0 }] : arquivos[p];
      return zipSync(saida, { level: 6 });
    }
  };
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const desesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const attr = (tag, nome) => {
  const m = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag);
  return m ? desesc(m[1]) : null;
};

export const colNum = (letras) => [...letras].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
export function colLetra(n) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Data ISO → número de série do Excel (dias desde 30/12/1899). */
export const serialDe = (d) => Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
export const dataDoSerial = (n) => iso(new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(n)) * 86400000 + 12 * 3600000));

/** Textos compartilhados (sharedStrings.xml). */
export function lerStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => (m[1] ? desesc([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')) : ''));
}

/** Abas do livro: nome → caminho da parte. */
export function abasDoLivro(pacote) {
  const wb = pacote.ler('xl/workbook.xml');
  const rels = pacote.ler('xl/_rels/workbook.xml.rels');
  const alvo = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  return [...wb.matchAll(/<sheet\b[^>]*\/>/g)].map((m) => {
    const t = alvo[attr(m[0], 'r:id')];
    return { nome: attr(m[0], 'name'), sheetId: Number(attr(m[0], 'sheetId')), rid: attr(m[0], 'r:id'), caminho: t.startsWith('/') ? t.slice(1) : `xl/${t}` };
  });
}

// ---------------------------------------------------------------------------
// Aba: leitura e escrita de células no XML, preservando o resto.
// ---------------------------------------------------------------------------
const RE_LINHA = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
const RE_CEL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

export class Aba {
  constructor(xml, strings = []) {
    this.strings = strings;
    this.indiceStrings = null;
    const ini = xml.indexOf('<sheetData');
    const fimAbre = xml.indexOf('>', ini) + 1;
    let brutas = [];
    if (xml[fimAbre - 2] === '/') {
      this.antes = `${xml.slice(0, ini)}<sheetData>`;
      this.depois = `</sheetData>${xml.slice(fimAbre)}`;
    } else {
      const fim = xml.indexOf('</sheetData>');
      this.antes = xml.slice(0, fimAbre);
      this.depois = xml.slice(fim);
      brutas = xml.slice(fimAbre, fim).match(RE_LINHA) || [];
    }
    // cada linha guarda o número e o XML original; só as alteradas são refeitas
    this.partes = brutas.map((x) => ({ r: Number(attr(x.slice(0, x.indexOf('>') + 1), 'r')), xml: x }));
    this.pos = new Map(this.partes.map((p, i) => [p.r, i]));
    this.abertas = new Map();
  }

  /** Linha decodificada (abre, células por coluna). */
  linha(r) {
    if (this.abertas.has(r)) return this.abertas.get(r);
    const i = this.pos.get(r);
    if (i === undefined) return null;
    const p = this.partes[i].xml;
    const fimAbre = p.indexOf('>') + 1;
    const fechada = p[fimAbre - 2] === '/';
    const abre = fechada ? `${p.slice(0, fimAbre - 2)}>` : p.slice(0, fimAbre);
    const corpo = fechada ? '' : p.slice(fimAbre, p.length - '</row>'.length);
    const celulas = new Map();
    for (const m of corpo.matchAll(RE_CEL)) {
      const ref = attr(` ${m[1]}`, 'r');
      celulas.set(colNum(ref.replace(/\d+/g, '')), { atributos: m[1], interno: m[2] ?? null, xml: m[0] });
    }
    const l = { r, abre, celulas, mudou: false };
    this.abertas.set(r, l);
    return l;
  }

  linhas() {
    return this.partes.map((p) => p.r);
  }

  /** Valor da célula: número, texto, booleano ou null. */
  valor(ref) {
    const { col, r } = separar(ref);
    const c = this.linha(r)?.celulas.get(col);
    if (!c || c.interno == null) return null;
    const t = attr(` ${c.atributos}`, 't');
    if (t === 'inlineStr') return desesc([...c.interno.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
    const v = /<v>([\s\S]*?)<\/v>/.exec(c.interno);
    if (!v) return null;
    if (t === 's') return this.strings[Number(v[1])] ?? null;
    if (t === 'str' || t === 'e') return desesc(v[1]);
    if (t === 'b') return v[1] === '1';
    return v[1] === '' ? null : Number(v[1]);
  }

  temFormula(ref) {
    const { col, r } = separar(ref);
    const c = this.linha(r)?.celulas.get(col);
    return Boolean(c?.interno && /<f[\s>/]/.test(c.interno));
  }

  /**
   * Grava um valor mantendo o estilo da célula. valor: número, texto, null
   * (limpa) ou { data: 'aaaa-mm-dd' }. Nunca sobrescreve fórmula.
   */
  definir(ref, valor, { estilo = null } = {}) {
    const { col, r } = separar(ref);
    let l = this.linha(r);
    if (!l) l = this.criarLinha(r);
    const atual = l.celulas.get(col);
    if (atual?.interno && /<f[\s>/]/.test(atual.interno)) throw new Error(`a célula ${ref} tem fórmula`);
    const s = atual ? attr(` ${atual.atributos}`, 's') : estilo;
    const base = `r="${colLetra(col)}${r}"${s != null ? ` s="${s}"` : ''}`;
    let xml;
    if (valor == null || valor === '') xml = `<c ${base}/>`;
    else if (typeof valor === 'object' && valor.data) xml = `<c ${base}><v>${serialDe(valor.data)}</v></c>`;
    else if (typeof valor === 'number') xml = `<c ${base}><v>${Number.isFinite(valor) ? valor : 0}</v></c>`;
    else {
      const k = this.indiceDoTexto(String(valor));
      xml = k >= 0 ? `<c ${base} t="s"><v>${k}</v></c>` : `<c ${base} t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`;
    }
    if (atual?.xml === xml) return false;
    l.celulas.set(col, { atributos: xml.slice(2, xml.indexOf('>')).replace(/\/$/, ''), interno: xml.endsWith('/>') ? null : xml.slice(xml.indexOf('>') + 1, -4), xml });
    l.mudou = true;
    return true;
  }

  /** Imagem dentro da célula (vm: posição em valueMetadata, contando de 1). */
  definirImagem(ref, vm) {
    const { col, r } = separar(ref);
    const l = this.linha(r) || this.criarLinha(r);
    const atual = l.celulas.get(col);
    const s = atual ? attr(` ${atual.atributos}`, 's') : null;
    const atributos = `r="${colLetra(col)}${r}"${s != null ? ` s="${s}"` : ''} t="e" vm="${vm}"`;
    l.celulas.set(col, { atributos, interno: '<v>#VALUE!</v>', xml: `<c ${atributos}><v>#VALUE!</v></c>` });
    l.mudou = true;
  }

  /** Colunas com célula na linha, em ordem. */
  colunas(r) {
    const l = this.linha(r);
    return l ? [...l.celulas.keys()].sort((a, b) => a - b) : [];
  }

  /** Estilo (índice s) da célula, ou null. */
  estilo(ref) {
    const { col, r } = separar(ref);
    const c = this.linha(r)?.celulas.get(col);
    return c ? attr(` ${c.atributos}`, 's') : null;
  }

  /** Troca só o valor guardado de uma célula com fórmula (o Excel recalcula ao abrir). */
  definirCache(ref, numero) {
    const { col, r } = separar(ref);
    const l = this.linha(r);
    const c = l?.celulas.get(col);
    if (!c?.interno || !/<f[\s>/]/.test(c.interno)) return false;
    const interno = /<v>[\s\S]*?<\/v>/.test(c.interno) ? c.interno.replace(/<v>[\s\S]*?<\/v>/, `<v>${numero}</v>`) : `${c.interno}<v>${numero}</v>`;
    const atributos = c.atributos.replace(/\st="[^"]*"/, '');
    l.celulas.set(col, { atributos, interno, xml: `<c ${atributos.trim()}>${interno}</c>` });
    l.mudou = true;
    return true;
  }

  indiceDoTexto(t) {
    if (!this.indiceStrings) {
      this.indiceStrings = new Map();
      this.strings.forEach((s, i) => !this.indiceStrings.has(s) && this.indiceStrings.set(s, i));
    }
    return this.indiceStrings.get(t) ?? -1;
  }

  criarLinha(r) {
    const nova = { r, abre: `<row r="${r}">`, celulas: new Map(), mudou: true };
    let i = this.partes.findIndex((p) => p.r > r);
    if (i < 0) i = this.partes.length;
    this.partes.splice(i, 0, { r, xml: '' });
    this.pos = new Map(this.partes.map((p, k) => [p.r, k]));
    this.abertas.set(r, nova);
    return nova;
  }

  /** Troca o texto de um atributo da raiz (ex.: tirar tabSelected). */
  ajustarCabecalho(fn) {
    this.antes = fn(this.antes);
  }

  toString() {
    const partes = this.partes.map((p) => {
      const l = this.abertas.get(p.r);
      if (!l || !l.mudou) return p.xml;
      const cels = [...l.celulas.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c.xml).join('');
      return cels ? `${l.abre}${cels}</row>` : `${l.abre.slice(0, -1)}/>`;
    });
    return this.antes + partes.join('') + this.depois;
  }
}

function separar(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`referência inválida: ${ref}`);
  return { col: colNum(m[1]), r: Number(m[2]) };
}

function abrirAba(pacote, nome) {
  const abas = abasDoLivro(pacote);
  const a = abas.find((x) => x.nome.trim().toLowerCase() === nome.trim().toLowerCase());
  if (!a) return null;
  const strings = pacote.existe('xl/sharedStrings.xml') ? lerStrings(pacote.ler('xl/sharedStrings.xml')) : [];
  return { ...a, aba: new Aba(pacote.ler(a.caminho), strings) };
}

/** Recalcula tudo ao abrir e atualiza as tabelas dinâmicas. */
function marcarParaRecalcular(pacote) {
  let wb = pacote.ler('xl/workbook.xml');
  if (/<calcPr\b[^>]*\/>/.test(wb)) {
    wb = wb.replace(/<calcPr\b([^>]*)\/>/, (_, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`);
  } else if (/<calcPr\b[^>]*>/.test(wb)) {
    wb = wb.replace(/<calcPr\b([^>]*)>/, (_, a) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1">`);
  } else {
    wb = wb.replace(/(<\/definedNames>|<\/sheets>)(?![\s\S]*(<\/definedNames>))/, (m) => `${m}<calcPr fullCalcOnLoad="1"/>`);
  }
  pacote.gravar('xl/workbook.xml', wb);
  for (const p of Object.keys(pacote.arquivos)) {
    if (!/^xl\/pivotCache\/pivotCacheDefinition\d+\.xml$/.test(p)) continue;
    pacote.gravar(p, pacote.ler(p).replace(/<pivotCacheDefinition\b([^>]*)>/, (_, a) => `<pivotCacheDefinition${a.replace(/\srefreshOnLoad="[^"]*"/, '')} refreshOnLoad="1">`));
  }
}

const doisDigitos = (n) => String(n).padStart(2, '0');
const carimbo = (agora) => `${doisDigitos(agora.getDate())}/${doisDigitos(agora.getMonth() + 1)}/${agora.getFullYear()} - ${doisDigitos(agora.getHours())}:${doisDigitos(agora.getMinutes())}`;
// ---------------------------------------------------------------------------
// Gestão Visual: aba "Banco de Dados" (linha 32 em diante)
// C item · E bloco · F lado · G forno · H primária · K andaime (SIM/NÃO)
// L/M demolição início/fim · O/P instalação início/fim · R/S revestimento
// início/fim. A coluna W (medição) não é tocada.
// ---------------------------------------------------------------------------
/**
 * jaNaPlanilha: lançamentos que já estavam na última gravação. O andaime
 * (coluna K) só é escrito para montagem ou desmontagem mais nova que ela, para
 * não desfazer o SIM/NÃO que alguém mudou à mão. Sem a lista, escreve todos.
 */
export function atualizarGestaoVisual(bytes, calc, { agora = new Date(), baterias = [contratoAtivo().bateria], jaNaPlanilha = null } = {}) {
  const pacote = abrirPacote(bytes);
  const bd = abrirAba(pacote, 'Banco de Dados');
  if (!bd) throw new Error('Não achei a aba "Banco de Dados". Confira se é a planilha de Gestão Visual.');
  const { aba } = bd;
  const resumo = { primarias: 0, celulas: 0, linhas: 0, semLinha: [] };
  const vistas = new Set();
  // célula nova (sem formato) ganha o formato de data da mesma coluna, para
  // não aparecer como número no Excel
  const formatoData = {};
  const formatoDaColuna = (col) => {
    if (!(col in formatoData)) {
      formatoData[col] = null;
      for (const r of aba.linhas()) {
        if (r < 32) continue;
        const v = aba.valor(`${col}${r}`);
        const e = aba.estilo(`${col}${r}`);
        if (typeof v === 'number' && v > 40000 && e != null) {
          formatoData[col] = e;
          break;
        }
      }
    }
    return formatoData[col];
  };
  const ajustar = (ref, valor) => {
    if (aba.temFormula(ref)) return;
    const estilo = typeof valor === 'object' && valor?.data ? formatoDaColuna(ref.replace(/\d+$/, '')) : null;
    if (aba.definir(ref, valor, { estilo })) resumo.celulas++;
  };
  // a planilha manda: o app só preenche célula vazia, nunca escreve por cima
  // do que já está lá (data digitada à mão, gravada antes ou um texto)
  const vazia = (ref) => {
    const v = aba.valor(ref);
    return v === null || v === undefined || String(v).trim() === '';
  };
  const par = (r, colIni, colFim, d) => {
    if (!d || !vazia(`${colFim}${r}`)) return;
    ajustar(`${colFim}${r}`, { data: d });
    if (vazia(`${colIni}${r}`)) ajustar(`${colIni}${r}`, { data: d });
  };
  for (const r of aba.linhas()) {
    if (r < 32) continue;
    const bloco = aba.valor(`E${r}`);
    if (typeof bloco !== 'string' || !baterias.includes(bloco.trim()[0])) continue;
    const id = `${bloco.trim()}-${String(aba.valor(`G${r}`)).trim()}-${String(aba.valor(`F${r}`)).trim()}-${String(aba.valor(`H${r}`)).trim()}`;
    const p = primariaPorId[id];
    if (!p) continue;
    resumo.linhas++;
    vistas.add(id);
    // só o feito de verdade: etapa "considerada feita" no app não vira data na planilha
    const f = (calc.reais || calc.feitas)[p.idx];
    const antes = resumo.celulas;
    par(r, 'L', 'M', f[IDX.demolicao]);
    par(r, 'O', 'P', f[IDX.assentamento]);
    // revestimento: começa no Injetbar e termina na massa 1200
    par(r, 'R', 'S', f[IDX.massa1200]);
    const iniRev = f[IDX.injetbar] || f[IDX.massa1200];
    if (iniRev && vazia(`R${r}`)) ajustar(`R${r}`, { data: iniRev });
    // andaime: o último lançamento de montagem ou desmontagem, se a planilha
    // ainda não o tem (a planilha sabe o resto)
    const u = calc.ultimoAndaime?.[p.idx];
    if (u && !jaNaPlanilha?.has(u.id)) ajustar(`K${r}`, u.etapa === 'desmontagem' ? 'NÃO' : 'SIM');
    // a medição (coluna W) fica com a equipe: só entra quando o forno é medido
    if (resumo.celulas > antes) resumo.primarias++;
  }
  resumo.semLinha = PRIMARIAS.filter((p) => baterias.includes(p.bateria) && !vistas.has(p.id)).map((p) => p.id);
  pacote.gravar(bd.caminho, aba.toString());

  // "ATUALIZADO EM" do mapa da bateria: data em W27 e hora em Y27
  for (const bat of baterias) {
    const vis = abrirAba(pacote, `Visual - Bat. ${bat}`);
    if (!vis) continue;
    const rotulo = vis.aba.valor('W26');
    if (typeof rotulo === 'string' && /ATUALIZADO/i.test(rotulo)) {
      vis.aba.definir('W27', { data: iso(agora) });
      if (!vis.aba.temFormula('Y27')) vis.aba.definir('Y27', Number(((agora.getHours() * 60 + agora.getMinutes()) / 1440).toFixed(10)));
      pacote.gravar(vis.caminho, vis.aba.toString());
    }
  }
  marcarParaRecalcular(pacote);
  return { bytes: pacote.salvar(), resumo };
}

// ---------------------------------------------------------------------------
// Curva S: aba "BD - REV" (linha 2 em diante)
// A BM · E início da semana ("dd/mm/aaaa - ddd") · H semana · I previsto · U realizado
// ---------------------------------------------------------------------------
export function atualizarCurvaS(bytes, calc, { agora = new Date(), dataHoje = hoje() } = {}) {
  const pacote = abrirPacote(bytes);
  const bd = abrirAba(pacote, 'BD - REV');
  if (!bd) throw new Error('Não achei a aba "BD - REV". Confira se é a planilha da Curva S.');
  const { aba } = bd;
  const bat = contratoAtivo().bateria;
  const fechados = FORNOS.filter((f) => f.bateria === bat && calc.fornos[f.id].concluidoEm).map((f) => calc.fornos[f.id].concluidoEm);
  // diferentes: células do realizado com outro valor (não só outro formato do Excel)
  const resumo = { semanas: 0, realizado: 0, celulas: 0, diferentes: 0 };
  const usadas = new Set();
  const vazio = (v) => v === null || v === undefined || v === '';
  for (const r of aba.linhas()) {
    if (r < 2) continue;
    const texto = aba.valor(`E${r}`);
    const m = typeof texto === 'string' ? /(\d{2})\/(\d{2})\/(\d{4})/.exec(texto) : null;
    let ini = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    if (!ini && typeof texto === 'number') ini = dataDoSerial(texto);
    if (!ini) continue;
    const seg = inicioDaSemana(ini);
    const dom = somarDias(seg, 6);
    resumo.semanas++;
    let valor = null;
    if (seg <= dataHoje) {
      // a mesma semana partida em duas linhas conta uma vez só
      valor = usadas.has(seg) ? 0 : fechados.filter((d) => d >= seg && d <= dom).length;
      usadas.add(seg);
      resumo.realizado += valor;
    }
    if (aba.temFormula(`U${r}`)) continue;
    const antes = aba.valor(`U${r}`);
    if (vazio(antes) ? valor != null : Number(antes) !== valor) resumo.diferentes++;
    if (aba.definir(`U${r}`, valor)) resumo.celulas++;
  }
  pacote.gravar(bd.caminho, aba.toString());
  const at = abrirAba(pacote, 'Atualização');
  if (at && typeof at.aba.valor('B2') === 'string' && !at.aba.temFormula('B2')) {
    at.aba.definir('B2', `ATUALIZADO EM: ${carimbo(agora)}`);
    pacote.gravar(at.caminho, at.aba.toString());
  }
  marcarParaRecalcular(pacote);
  return { bytes: pacote.salvar(), resumo };
}

/**
 * Lê a aba "BD - REV" da Curva S: por semana, BM, rótulo do BM, início e fim,
 * dias úteis, previsto e replanejado (o realizado sai dos lançamentos do app).
 */
export function lerCurvaS(bytes) {
  const pacote = abrirPacote(bytes);
  const bd = abrirAba(pacote, 'BD - REV');
  if (!bd) throw new Error('Não achei a aba "BD - REV". Confira se é a planilha da Curva S.');
  const { aba } = bd;
  const data = (v) => {
    if (typeof v === 'number') return dataDoSerial(v);
    const m = typeof v === 'string' ? /(\d{2})\/(\d{2})\/(\d{4})/.exec(v) : null;
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  };
  const num = (v) => (v === null || v === '' || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const semanas = [];
  for (const r of aba.linhas()) {
    if (r < 2) continue;
    const bm = aba.valor(`A${r}`);
    const ini = data(aba.valor(`E${r}`));
    if (typeof bm !== 'string' || !/^\d{4}_\d{2}$/.test(bm.trim()) || !ini) continue;
    semanas.push({
      bm: bm.trim(),
      bmRotulo: String(aba.valor(`B${r}`) || '').trim(),
      semana: String(aba.valor(`H${r}`) || '').trim(),
      ini,
      fim: data(aba.valor(`F${r}`)) || ini,
      dias: num(aba.valor(`G${r}`)),
      previsto: num(aba.valor(`I${r}`)) || 0,
      replanejado: num(aba.valor(`O${r}`))
    });
  }
  if (!semanas.length) throw new Error('A aba "BD - REV" não tem semanas.');
  return semanas;
}

// ---------------------------------------------------------------------------
// Resumo da medição (espelho): uma aba por BM. Copia a última aba e preenche
// período (E8), mês de referência (E9) e a relação: itens 1 a 25 em C:F
// (linhas 14 a 38) e 26 a 50 em H:K; subtotais em F40/K40 e total em K42.
// ---------------------------------------------------------------------------
const MESES_MAIUSC = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const POR_COLUNA = 25;

export function nomeAbaEspelho(bmId, blocos) {
  const [a, m] = bmId.split('_').map(Number);
  const ini = MESES_MAIUSC[(m + 10) % 12];
  const fim = MESES_MAIUSC[m - 1];
  const lista = blocos.length > 1 ? `${blocos.slice(0, -1).join(', ')} E ${blocos[blocos.length - 1]}` : blocos[0] || '';
  return `BM ${ini} - ${fim}${lista ? ` - ${lista}` : ''}`.slice(0, 31).replace(/[[\]:*?/\\]/g, '-') || `BM ${a}`;
}

export function gerarEspelho(bytes, calc, bmId) {
  const pacote = abrirPacote(bytes);
  const itens = relacaoDoBm(calc, bmId);
  const blocos = [...new Set(itens.map((i) => i.bloco))];
  const nome = nomeAbaEspelho(bmId, blocos);
  const abas = abasDoLivro(pacote);
  if (!abas.length) throw new Error('A planilha não tem abas.');
  const mesmaRef = abas.find((a) => a.nome.trim() === nome.trim());
  let alvo;
  if (mesmaRef) alvo = mesmaRef;
  else alvo = clonarAba(pacote, abas[abas.length - 1], nome);

  const strings = pacote.existe('xl/sharedStrings.xml') ? lerStrings(pacote.ler('xl/sharedStrings.xml')) : [];
  const aba = new Aba(pacote.ler(alvo.caminho), strings);
  const { inicio, fim } = periodoBm(bmId);
  aba.definir('E8', `${completa(inicio)} a ${completa(fim)}`);
  aba.definir('E9', referenciaBm(bmId));
  for (let k = 0; k < POR_COLUNA; k++) {
    const r = 14 + k;
    for (const c of ['C', 'D', 'E', 'F', 'H', 'I', 'J', 'K']) if (!aba.temFormula(`${c}${r}`)) aba.definir(`${c}${r}`, null);
  }
  const lim = Math.min(itens.length, POR_COLUNA * 2);
  for (let i = 0; i < lim; i++) {
    const it = itens[i];
    const r = 14 + (i % POR_COLUNA);
    const [ci, cn, cl, cs] = i < POR_COLUNA ? ['C', 'D', 'E', 'F'] : ['H', 'I', 'J', 'K'];
    aba.definir(`${ci}${r}`, i + 1);
    aba.definir(`${cn}${r}`, it.checklist?.numero ?? null);
    aba.definir(`${cl}${r}`, localMedicao(it.fid));
    aba.definir(`${cs}${r}`, it.checklist?.status === 'aprovado' ? 'APROVADO' : 'PENDENTE');
  }
  const ajustarSe = (ref, v) => !aba.temFormula(ref) && aba.definir(ref, v);
  ajustarSe('F40', Math.min(lim, POR_COLUNA));
  ajustarSe('K40', lim > POR_COLUNA ? lim - POR_COLUNA : null);
  ajustarSe('K42', lim);
  // esta aba fica selecionada ao abrir
  pacote.gravar(alvo.caminho, aba.toString());
  selecionarAba(pacote, alvo.nome);
  marcarParaRecalcular(pacote);
  return { bytes: pacote.salvar(), resumo: { aba: alvo.nome, nova: !mesmaRef, fornos: itens.length, aprovados: itens.filter((i) => i.checklist?.status === 'aprovado').length, foraDoLimite: Math.max(0, itens.length - lim) } };
}

function proximoNumero(pacote, prefixo, sufixo) {
  let n = 1;
  while (pacote.existe(`${prefixo}${n}${sufixo}`)) n++;
  return n;
}
const guid = () => '{xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx}'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0;
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16).toUpperCase();
});

/**
 * Copia uma aba (com desenho e configuração de impressão) para uma aba nova,
 * no fim do livro ou, com logoDepois, logo depois da origem.
 */
function clonarAba(pacote, origem, nome, { logoDepois = false } = {}) {
  const n = proximoNumero(pacote, 'xl/worksheets/sheet', '.xml');
  const caminho = `xl/worksheets/sheet${n}.xml`;
  let xml = pacote.ler(origem.caminho).replace(/\sxr:uid="\{[^}]*\}"/, ` xr:uid="${guid()}"`);
  pacote.gravar(caminho, xml);
  const tipos = [`<Override PartName="/${caminho}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`];

  // relações da aba: desenho e impressão ganham cópias próprias
  const relsOrigem = origem.caminho.replace('worksheets/', 'worksheets/_rels/') + '.rels';
  if (pacote.existe(relsOrigem)) {
    let rels = pacote.ler(relsOrigem);
    rels = rels.replace(/<Relationship\b[^>]*>/g, (tag) => {
      const alvo = attr(tag, 'Target');
      const tipo = attr(tag, 'Type') || '';
      if (/\/drawing$/.test(tipo)) {
        const d = proximoNumero(pacote, 'xl/drawings/drawing', '.xml');
        const de = `xl/drawings/${alvo.split('/').pop()}`;
        pacote.copiar(de, `xl/drawings/drawing${d}.xml`);
        const relsDe = `xl/drawings/_rels/${alvo.split('/').pop()}.rels`;
        if (pacote.existe(relsDe)) pacote.copiar(relsDe, `xl/drawings/_rels/drawing${d}.xml.rels`);
        tipos.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
        return tag.replace(/Target="[^"]*"/, `Target="../drawings/drawing${d}.xml"`);
      }
      if (/\/printerSettings$/.test(tipo)) {
        const k = proximoNumero(pacote, 'xl/printerSettings/printerSettings', '.bin');
        pacote.copiar(`xl/printerSettings/${alvo.split('/').pop()}`, `xl/printerSettings/printerSettings${k}.bin`);
        return tag.replace(/Target="[^"]*"/, `Target="../printerSettings/printerSettings${k}.bin"`);
      }
      return tag;
    });
    pacote.gravar(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels);
  }
  let ct = pacote.ler('[Content_Types].xml');
  pacote.gravar('[Content_Types].xml', ct.replace('</Types>', `${tipos.join('')}</Types>`));

  // livro: a aba nova, o vínculo e os nomes de impressão/filtro da origem
  let wbRels = pacote.ler('xl/_rels/workbook.xml.rels');
  let id = 1;
  while (wbRels.includes(`Id="rId${id}"`)) id++;
  wbRels = wbRels.replace('</Relationships>', `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`);
  pacote.gravar('xl/_rels/workbook.xml.rels', wbRels);
  let wb = pacote.ler('xl/workbook.xml');
  const abas = abasDoLivro(pacote);
  const sheetId = Math.max(...abas.map((a) => a.sheetId)) + 1;
  const idxOrigem = abas.findIndex((a) => a.nome === origem.nome);
  const idxNova = logoDepois ? idxOrigem + 1 : abas.length;
  const tagNova = `<sheet name="${esc(nome)}" sheetId="${sheetId}" r:id="rId${id}"/>`;
  if (idxNova < abas.length) {
    // as abas depois da nova andam uma posição: nomes locais e aba ativa
    let k = -1;
    wb = wb.replace(/<sheet\b[^>]*\/>/g, (tag) => (++k === idxNova ? `${tagNova}${tag}` : tag));
    wb = wb.replace(/(<definedName\b[^>]*localSheetId=")(\d+)(")/g, (_, a, n, b) => `${a}${Number(n) >= idxNova ? Number(n) + 1 : n}${b}`);
  } else {
    wb = wb.replace('</sheets>', `${tagNova}</sheets>`);
  }
  const citar = (t) => `'${t.replace(/'/g, "''")}'`;
  const nomes = [...wb.matchAll(/<definedName\b[^>]*localSheetId="(\d+)"[^>]*>([\s\S]*?)<\/definedName>/g)].filter((m) => Number(m[1]) === idxOrigem);
  const novos = nomes.map((m) => {
    const ref = desesc(m[2]).replace(/^(?:'(?:[^']|'')+'|[^!]+)!/, `${citar(nome)}!`);
    return m[0].replace(/localSheetId="\d+"/, `localSheetId="${idxNova}"`).replace(/>[\s\S]*<\/definedName>$/, `>${esc(ref)}</definedName>`);
  });
  if (novos.length) wb = wb.replace('</definedNames>', `${novos.join('')}</definedNames>`);
  pacote.gravar('xl/workbook.xml', wb);

  // a cadeia de cálculo é refeita pelo Excel
  if (pacote.existe('xl/calcChain.xml')) {
    pacote.remover('xl/calcChain.xml');
    pacote.gravar('xl/_rels/workbook.xml.rels', pacote.ler('xl/_rels/workbook.xml.rels').replace(/<Relationship\b[^>]*Target="calcChain\.xml"[^>]*\/>/, ''));
    pacote.gravar('[Content_Types].xml', pacote.ler('[Content_Types].xml').replace(/<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/, ''));
  }
  return { nome, sheetId, rid: `rId${id}`, caminho };
}

/** Deixa só a aba indicada selecionada e ativa. */
function selecionarAba(pacote, nome) {
  const abas = abasDoLivro(pacote);
  const k = abas.findIndex((a) => a.nome === nome);
  for (const a of abas) {
    const xml = pacote.ler(a.caminho);
    const novo = xml.replace(/<sheetView\b([^>]*?)(\/?)>/, (_, at, fecha) => {
      const sem = at.replace(/\stabSelected="[^"]*"/, '');
      return `<sheetView${a.nome === nome ? `${sem} tabSelected="1"` : sem}${fecha}>`;
    });
    if (novo !== xml) pacote.gravar(a.caminho, novo);
  }
  let wb = pacote.ler('xl/workbook.xml');
  wb = wb.replace(/<workbookView\b([^>]*?)\/>/, (_, at) => {
    const sem = at.replace(/\sactiveTab="[^"]*"/, '').replace(/\sfirstSheet="[^"]*"/, '');
    return `<workbookView${sem}${k > 0 ? ` activeTab="${k}"` : ''}/>`;
  });
  pacote.gravar('xl/workbook.xml', wb);
}

// ---------------------------------------------------------------------------
// RDO (PLAN-RFX-002): uma aba por dia, com o número no nome ("254"). A aba
// nova é cópia da anterior e entra logo depois dela. Células usadas:
// C1 nº · C2 data · B8, D8, F8, H8 e I8 os títulos e, da linha 9 à 39, os
// itens · C40 observações · L efetivo realizado (pela função da coluna J) ·
// F48/F49 clima do turno diurno · L, M e N os materiais (pela descrição da
// coluna J) · A70 observações da contratante. Fórmulas não são tocadas.
// ---------------------------------------------------------------------------
const COLUNAS_ATIVIDADE = ['B', 'D', 'F', 'H', 'I'];
const LIMPAR_ATIVIDADES = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

function abasDoRdo(pacote) {
  return abasDoLivro(pacote)
    .filter((a) => /^\d+$/.test(a.nome.trim()))
    .map((a) => ({ ...a, numero: Number(a.nome.trim()) }))
    .sort((a, b) => a.numero - b.numero);
}
const stringsDe = (pacote) => (pacote.existe('xl/sharedStrings.xml') ? lerStrings(pacote.ler('xl/sharedStrings.xml')) : []);
const materialDaLinha = (aba, r) => {
  const desc = aba.valor(`J${r}`);
  return typeof desc === 'string' ? MATERIAIS.find((m) => desc.toUpperCase().includes(m.chave)) || null : null;
};

/** Última aba do RDO: número, data e acumulado de cada material. */
/**
 * Último RDO emitido pela equipe. `doApp` ({ número: { data } }) são as abas
 * que o próprio app escreveu (o RDO do dia, em preenchimento): elas não contam
 * como emitidas, senão o app pararia de atualizar o dia.
 */
export function lerRdoPlanilha(bytes, { doApp = {} } = {}) {
  const pacote = abrirPacote(bytes);
  const abas = abasDoRdo(pacote);
  if (!abas.length) throw new Error('Não achei as abas numeradas do RDO. Confira se é a planilha PLAN-RFX-002.');
  const strings = stringsDe(pacote);
  let ultima = abas[abas.length - 1];
  let aba = new Aba(pacote.ler(ultima.caminho), strings);
  for (let i = abas.length - 1; i > 0; i--) {
    const c = aba.valor('C2');
    if (!(typeof c === 'number' && doApp[abas[i].numero]?.data === dataDoSerial(c))) break;
    ultima = abas[i - 1];
    aba = new Aba(pacote.ler(ultima.caminho), strings);
  }
  const c2 = aba.valor('C2');
  const materiais = {};
  for (let r = 44; r <= 60; r++) {
    const m = materialDaLinha(aba, r);
    if (!m) continue;
    const n = aba.valor(`N${r}`);
    const l = aba.valor(`L${r}`);
    const ap = aba.valor(`M${r}`);
    materiais[m.id] = typeof n === 'number' ? n : (Number(l) || 0) + (Number(ap) || 0);
  }
  return { numero: ultima.numero, data: typeof c2 === 'number' ? dataDoSerial(c2) : null, materiais, abas: abas.length };
}

/**
 * Grava no livro do RDO os dias pedidos e todos os RDOs fechados no app que
 * ainda não estão nele (número maior que o da última aba). Aba que já existe
 * com o mesmo número e a mesma data é atualizada; com outra data, fica como
 * está e volta em "conflitos".
 */
export function gravarRdos(bytes, calc, { datas = [] } = {}) {
  const pacote = abrirPacote(bytes);
  if (!abasDoRdo(pacote).length) throw new Error('Não achei as abas numeradas do RDO. Confira se é a planilha PLAN-RFX-002.');
  const strings = stringsDe(pacote);
  const ultimaDaPlanilha = abasDoRdo(pacote).pop().numero;
  const fechados = Object.entries(calc.estado.rdos || {})
    .filter(([, r]) => ['fechado', 'assinado'].includes(r?.status) && Number(r.numero) > ultimaDaPlanilha)
    .map(([d]) => d);
  const resumo = { gravadas: [], novas: 0, conflitos: [] };
  let ultimaGravada = null;
  for (const data of [...new Set([...fechados, ...datas])].sort()) {
    const rdo = rdoDoDia(calc, data);
    if (!rdo.numero) {
      resumo.conflitos.push({ data, motivo: 'dia sem número de RDO' });
      continue;
    }
    const abas = abasDoRdo(pacote);
    let alvo = abas.find((a) => a.numero === rdo.numero);
    let nova = false;
    if (alvo) {
      const c2 = new Aba(pacote.ler(alvo.caminho), strings).valor('C2');
      if (typeof c2 === 'number' && dataDoSerial(c2) !== data) {
        resumo.conflitos.push({ data, numero: rdo.numero, motivo: `a aba ${rdo.numero} da planilha é de ${completa(dataDoSerial(c2))}` });
        continue;
      }
    } else {
      const origem = [...abas].reverse().find((a) => a.numero < rdo.numero) || abas[abas.length - 1];
      alvo = clonarAba(pacote, origem, String(rdo.numero), { logoDepois: true });
      nova = true;
      resumo.novas++;
    }
    const aba = new Aba(pacote.ler(alvo.caminho), strings);
    preencherAbaRdo(aba, rdo);
    pacote.gravar(alvo.caminho, aba.toString());
    resumo.gravadas.push({ numero: rdo.numero, data, status: rdo.status, nova });
    ultimaGravada = alvo.nome;
  }
  if (ultimaGravada) selecionarAba(pacote, ultimaGravada);
  marcarParaRecalcular(pacote);
  return { bytes: pacote.salvar(), resumo };
}

function preencherAbaRdo(aba, rdo) {
  const s = rdo.salvo || {};
  const def = (ref, v, estilo = null) => !aba.temFormula(ref) && aba.definir(ref, v, { estilo });
  const limpar = (ref) => aba.valor(ref) !== null && def(ref, null);
  def('C1', rdo.numero);
  def('C2', { data: rdo.data });
  aba.definirCache('C3', serialDe(rdo.data));

  // registro das atividades
  const estTitulo = aba.estilo('B8');
  const estItem = aba.estilo('B9');
  for (let r = 8; r <= 39; r++) for (const c of LIMPAR_ATIVIDADES) limpar(`${c}${r}`);
  rdo.colunas.slice(0, COLUNAS_ATIVIDADE.length).forEach((col, k) => {
    const c = COLUNAS_ATIVIDADE[k];
    def(`${c}8`, col.titulo, estTitulo);
    col.linhas.forEach((l, i) => l.texto && def(`${c}${9 + i}`, l.texto, estItem));
  });
  const obs = s.obs ?? observacoesSugeridas(rdo);
  def('C40', obs || null);

  // efetivo realizado, pela função escrita na coluna J
  const efetivo = s.efetivo || {};
  const funcoes = new Map([...EFETIVO_MODELO.moi, ...EFETIVO_MODELO.mod, ...EFETIVO_MODELO.equipamentos].map(([f, prev]) => [normal(f), [f, prev]]));
  for (let r = 9; r <= 44; r++) {
    const f = funcoes.get(normal(aba.valor(`J${r}`)));
    if (f) def(`L${r}`, Number(efetivo[f[0]] ?? f[1]));
  }
  const soma = (de, ate) => {
    let t = 0;
    for (let r = de; r <= ate; r++) t += Number(aba.valor(`L${r}`)) || 0;
    return t;
  };
  const moi = soma(9, 17);
  const mod = soma(22, 34);
  aba.definirCache('L18', moi);
  aba.definirCache('L35', mod);
  aba.definirCache('L36', moi + mod);

  // clima do turno diurno
  const clima = s.clima?.diurno || 'estavel';
  def('F48', clima === 'estavel' ? 'X' : null);
  def('F49', clima === 'chuvoso' ? 'X' : null);

  // controle de produção
  for (let r = 44; r <= 60; r++) {
    const m = materialDaLinha(aba, r);
    const v = m && rdo.materiais.find((x) => x.id === m.id);
    if (!v) continue;
    def(`L${r}`, v.anterior);
    def(`M${r}`, v.aplicado);
    if (aba.temFormula(`N${r}`)) aba.definirCache(`N${r}`, v.acumulado);
    else def(`N${r}`, v.acumulado);
  }
  if (s.obsContratante) def('A70', s.obsContratante);
}

// ---------------------------------------------------------------------------
// Base do app a partir da Gestão Visual (tela Configuração): por primária,
// fim da demolição, fim da instalação, início e fim do revestimento e andaime.
// ---------------------------------------------------------------------------
export function lerBaseDaGestaoVisual(bytes, { epoch = '2025-09-01' } = {}) {
  const pacote = abrirPacote(bytes);
  const bd = abrirAba(pacote, 'Banco de Dados');
  if (!bd) throw new Error('Não achei a aba "Banco de Dados". Confira se é a planilha de Gestão Visual.');
  const { aba } = bd;
  const e0 = serialDe(epoch);
  const dias = (ref) => {
    const v = aba.valor(ref);
    return typeof v === 'number' && v > 0 ? Math.floor(v) - e0 : -1;
  };
  const porId = new Map();
  let ultima = epoch;
  for (const r of aba.linhas()) {
    if (r < 32) continue;
    const bloco = aba.valor(`E${r}`);
    if (typeof bloco !== 'string') continue;
    const id = `${bloco.trim()}-${String(aba.valor(`G${r}`)).trim()}-${String(aba.valor(`F${r}`)).trim()}-${String(aba.valor(`H${r}`)).trim()}`;
    if (!primariaPorId[id]) continue;
    const v = [dias(`M${r}`), dias(`P${r}`), dias(`R${r}`), dias(`S${r}`)];
    for (const n of v) if (n >= 0) ultima = somarDias(epoch, n) > ultima ? somarDias(epoch, n) : ultima;
    // andaime (coluna K): 1 = SIM, 0 = NÃO, -1 = vazio (a planilha não diz)
    const k = normal(String(aba.valor(`K${r}`) ?? ''));
    porId.set(id, [...v, k === 'sim' ? 1 : k === 'nao' ? 0 : -1]);
  }
  const baterias = {};
  let faltando = 0;
  for (const p of PRIMARIAS) {
    const v = porId.get(p.id);
    if (!v) faltando++;
    (baterias[p.bateria] ||= []).push(...(v || [-1, -1, -1, -1, -1]));
  }
  if (porId.size < PRIMARIAS.length / 2) throw new Error('A aba "Banco de Dados" não tem as primárias esperadas.');
  // presentes: primárias com linha na aba (para saber o que foi apagado) e
  // atualizadaEm: o "ATUALIZADO EM" do mapa; os dois não vão para o banco.
  // formato 2: coluna K vazia vem como -1 (antes vinha igual ao NÃO)
  return { epoch, valores: 5, formato: 2, baterias, ate: ultima, faltando, presentes: new Set(porId.keys()), atualizadaEm: atualizadaEm(pacote, contratoAtivo().bateria) };
}

/**
 * Quando o app gravou a Gestão Visual pela última vez: o "ATUALIZADO EM" do
 * mapa da bateria (data em W27, hora em Y27), que só o app escreve. Um valor
 * de antes da última gravação quer dizer que o arquivo voltou para uma versão
 * antiga. Sem a hora, vale o fim do dia. null se a planilha não diz.
 */
function atualizadaEm(pacote, bat) {
  const vis = abrirAba(pacote, `Visual - Bat. ${bat}`);
  if (!vis) return null;
  const { aba } = vis;
  const rotulo = aba.valor('W26');
  const dia = aba.valor('W27');
  if (typeof rotulo !== 'string' || !/ATUALIZADO/i.test(rotulo) || typeof dia !== 'number' || dia < 40000 || aba.temFormula('W27')) return null;
  const [a, m, d] = dataDoSerial(dia).split('-').map(Number);
  const h = aba.valor('Y27');
  const minutos = typeof h === 'number' && h >= 0 && h < 1 && !aba.temFormula('Y27') ? Math.round(h * 1440) : 1439;
  return new Date(a, m - 1, d, 0, minutos).getTime();
}

// ---------------------------------------------------------------------------
// Checklist de entrega (FOR.CEVP.001): uma aba por forno ("B6-F17"), cópia da
// última aba de forno (ou da "Modelo"), logo depois dela. Recebe o número, o
// local, as datas, o período, a situação dos itens e as 8 fotos, que ficam
// dentro das células (como o Excel faz em "Colocar na Célula"). A tabela de
// material fica como está na aba copiada. Na aba "Controle " o número ganha
// a linha dele. Aba de forno que já existe não é tocada.
// ---------------------------------------------------------------------------
const RE_ABA_FORNO = /^\s*([A-Z])\s*(\d+)\s*-\s*F\s*0*(\d{1,2})\s*$/i;

function abasDeForno(pacote) {
  return abasDoLivro(pacote)
    .map((a, i) => {
      const m = RE_ABA_FORNO.exec(a.nome);
      return m ? { ...a, i, bloco: `${m[1].toUpperCase()}${m[2]}`, forno: Number(m[3]) } : null;
    })
    .filter(Boolean);
}

/** Primeira célula cujo texto passa no teste, entre as linhas de e ate. */
function acharTexto(aba, teste, { de = 1, ate = 400 } = {}) {
  for (const r of aba.linhas()) {
    if (r < de || r > ate) continue;
    for (const col of aba.colunas(r)) {
      const v = aba.valor(`${colLetra(col)}${r}`);
      if (typeof v === 'string' && teste(normal(v))) return { r, col };
    }
  }
  return null;
}

const ehRotuloNumero = (t) => /^n\s?[º°o]\.?:?$/.test(t);

/** Célula do valor de um rótulo do formulário: a primeira preenchida à direita dele. */
function campoDoRotulo(aba, rotulo, padrao, ate = 20) {
  const teste = typeof rotulo === 'function' ? rotulo : (t) => t.replace(/:$/, '').trim() === rotulo;
  const pos = acharTexto(aba, teste, { ate });
  if (!pos) return padrao;
  const col = aba.colunas(pos.r).find((c) => c > pos.col && aba.valor(`${colLetra(c)}${pos.r}`) !== null);
  return col ? `${colLetra(col)}${pos.r}` : padrao;
}

const numeroDaAba = (aba) => {
  const v = aba.valor(campoDoRotulo(aba, ehRotuloNumero, 'X7', 10));
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

const RE_ABA_CONTROLE = /^controle/;

/** Último número de checklist que a planilha já tem (abas de forno e aba Controle). */
export function lerChecklistPlanilha(bytes) {
  const pacote = abrirPacote(bytes);
  const strings = stringsDe(pacote);
  const fornos = abasDeForno(pacote);
  const controle = abasDoLivro(pacote).find((a) => RE_ABA_CONTROLE.test(normal(a.nome)));
  if (!fornos.length && !controle && !abasDoLivro(pacote).some((a) => /modelo/.test(normal(a.nome)))) {
    throw new Error('Não achei as abas do checklist (Modelo, Controle ou abas como "B6-F17"). Confira se é a planilha FOR.CEVP.001.');
  }
  let numero = 0;
  for (const a of fornos) numero = Math.max(numero, numeroDaAba(new Aba(pacote.ler(a.caminho), strings)) || 0);
  if (controle) {
    const aba = new Aba(pacote.ler(controle.caminho), strings);
    const cab = acharTexto(aba, ehRotuloNumero, { ate: 40 });
    if (cab) {
      for (const r of aba.linhas()) {
        if (r <= cab.r) continue;
        const n = Number(aba.valor(`${colLetra(cab.col)}${r}`));
        if (Number.isInteger(n) && n > numero) numero = n;
      }
    }
  }
  return { numero, abas: fornos.length };
}

// Imagens dentro de células: cada foto é um arquivo em xl/media, ligado por
// richData (richValueRel → rdrichvalue) e metadata.xml (futureMetadata →
// valueMetadata). A célula aponta para a posição em valueMetadata (vm).
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const URI_RVB = '{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}';
const PARTES_RICH = {
  'xl/metadata.xml': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml', `${NS_REL}/sheetMetadata`, 'metadata.xml'],
  'xl/richData/richValueRel.xml': ['application/vnd.ms-excel.richvaluerel+xml', 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', 'richData/richValueRel.xml'],
  'xl/richData/rdrichvalue.xml': ['application/vnd.ms-excel.rdrichvalue+xml', 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', 'richData/rdrichvalue.xml'],
  'xl/richData/rdrichvaluestructure.xml': ['application/vnd.ms-excel.rdrichvaluestructure+xml', 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', 'richData/rdrichvaluestructure.xml'],
  'xl/richData/rdRichValueTypes.xml': ['application/vnd.ms-excel.rdrichvaluetypes+xml', 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueTypes', 'richData/rdRichValueTypes.xml']
};
const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NOVAS_PARTES_RICH = {
  'xl/metadata.xml': `${XML_DECL}<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1"/></metadataTypes><futureMetadata name="XLRICHVALUE" count="0"></futureMetadata><valueMetadata count="0"></valueMetadata></metadata>`,
  'xl/richData/richValueRel.xml': `${XML_DECL}<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${NS_REL}"></richValueRels>`,
  'xl/richData/rdrichvalue.xml': `${XML_DECL}<rvData xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="0"></rvData>`,
  'xl/richData/rdrichvaluestructure.xml': `${XML_DECL}<rvStructures xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="0"></rvStructures>`,
  'xl/richData/rdRichValueTypes.xml': `${XML_DECL}<rvTypesInfo xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata2" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><global><keyFlags><key name="_Self"><flag name="ExcludeFromFile" value="1"/><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_DisplayString"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Flags"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Format"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_SubLabel"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Attribution"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Icon"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Display"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_CanonicalPropertyNames"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_ClassificationId"><flag name="ExcludeFromCalcComparison" value="1"/></key></keyFlags></global></rvTypesInfo>`
};
const RELS_RICH = 'xl/richData/_rels/richValueRel.xml.rels';

/**
 * Prepara o livro para receber imagens dentro de células. Devolve false se
 * o livro tem só parte do que precisa (aí as fotos ficam de fora).
 */
function prepararImagensNaCelula(pacote) {
  const partes = Object.keys(PARTES_RICH);
  const tem = partes.filter((p) => pacote.existe(p));
  if (tem.length && tem.length < partes.length) return false;
  if (pacote.existe('xl/metadata.xml') && !/<futureMetadata\b[^>]*name="XLRICHVALUE"[\s\S]*?<\/futureMetadata>/.test(pacote.ler('xl/metadata.xml'))) return false;
  if (pacote.existe('xl/metadata.xml') && !/<valueMetadata\b/.test(pacote.ler('xl/metadata.xml'))) return false;
  if (!tem.length) {
    let ct = pacote.ler('[Content_Types].xml');
    let rels = pacote.ler('xl/_rels/workbook.xml.rels');
    for (const p of partes) {
      const [tipo, rel, alvo] = PARTES_RICH[p];
      pacote.gravar(p, NOVAS_PARTES_RICH[p]);
      ct = ct.replace('</Types>', `<Override PartName="/${p}" ContentType="${tipo}"/></Types>`);
      let id = 1;
      while (rels.includes(`Id="rId${id}"`)) id++;
      rels = rels.replace('</Relationships>', `<Relationship Id="rId${id}" Type="${rel}" Target="${alvo}"/></Relationships>`);
    }
    pacote.gravar('[Content_Types].xml', ct);
    pacote.gravar('xl/_rels/workbook.xml.rels', rels);
  }
  if (!pacote.existe(RELS_RICH)) pacote.gravar(RELS_RICH, `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`);
  // a estrutura "_localImage" (imagem do próprio arquivo)
  const est = pacote.ler('xl/richData/rdrichvaluestructure.xml');
  const estruturas = [...est.matchAll(/<s\b[^>]*>[\s\S]*?<\/s>/g)].map((m) => m[0]);
  let s = estruturas.findIndex((x) => /t="_localImage"/.test(x) && /n="_rvRel:LocalImageIdentifier"/.test(x) && /n="CalcOrigin"/.test(x) && (x.match(/<k\b/g) || []).length === 2);
  if (s < 0) {
    s = estruturas.length;
    pacote.gravar('xl/richData/rdrichvaluestructure.xml', contar(est.replace('</rvStructures>', '<s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>'), 'rvStructures', estruturas.length + 1));
  }
  const ordemChaves = /n="_rvRel:LocalImageIdentifier"[\s\S]*n="CalcOrigin"/.test(estruturas[s] || '<k n="_rvRel:LocalImageIdentifier"/><k n="CalcOrigin"/>');
  const meta = pacote.ler('xl/metadata.xml');
  const tipos = [...meta.matchAll(/<metadataType\b[^>]*>/g)].map((m) => attr(m[0], 'name'));
  let ct = pacote.ler('[Content_Types].xml');
  for (const [ext, tipo] of [['jpeg', 'image/jpeg'], ['png', 'image/png']]) {
    if (!new RegExp(`<Default Extension="${ext}"`, 'i').test(ct)) ct = ct.replace('<Default ', `<Default Extension="${ext}" ContentType="${tipo}"/><Default `);
  }
  pacote.gravar('[Content_Types].xml', ct);
  return { estrutura: s, ordemChaves, tipo: tipos.indexOf('XLRICHVALUE') + 1 };
}

/** Troca o atributo count da tag raiz indicada. */
function contar(xml, tag, n) {
  return xml.replace(new RegExp(`<${tag}\\b([^>]*?)\\scount="\\d+"`), `<${tag}$1 count="${n}"`);
}

/** Acrescenta uma imagem ao livro e devolve o vm para a célula. */
function imagemNaCelula(pacote, rich, bytes) {
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  const ext = png ? 'png' : 'jpeg';
  const usados = new Set(Object.keys(pacote.arquivos).map((p) => /^xl\/media\/image(\d+)\./.exec(p)?.[1]).filter(Boolean).map(Number));
  let n = 1;
  while (usados.has(n)) n++;
  pacote.gravarBytes(`xl/media/image${n}.${ext}`, bytes);
  // vínculo da imagem
  let rels = pacote.ler(RELS_RICH);
  let id = 1;
  while (rels.includes(`Id="rId${id}"`)) id++;
  pacote.gravar(RELS_RICH, rels.replace('</Relationships>', `<Relationship Id="rId${id}" Type="${NS_REL}/image" Target="../media/image${n}.${ext}"/></Relationships>`));
  const rvRel = pacote.ler('xl/richData/richValueRel.xml');
  const posRel = (rvRel.match(/<rel\b/g) || []).length;
  pacote.gravar('xl/richData/richValueRel.xml', rvRel.replace('</richValueRels>', `<rel r:id="rId${id}"/></richValueRels>`));
  // valor rico: [posição do vínculo, origem 5 = imagem posta na célula]
  const rv = pacote.ler('xl/richData/rdrichvalue.xml');
  const posRv = (rv.match(/<rv\b/g) || []).length;
  const valores = rich.ordemChaves ? `<v>${posRel}</v><v>5</v>` : `<v>5</v><v>${posRel}</v>`;
  pacote.gravar('xl/richData/rdrichvalue.xml', contar(rv.replace('</rvData>', `<rv s="${rich.estrutura}">${valores}</rv></rvData>`), 'rvData', posRv + 1));
  // metadados: futureMetadata aponta o valor rico; valueMetadata aponta o futureMetadata
  let meta = pacote.ler('xl/metadata.xml');
  let posFut = 0;
  meta = meta.replace(/(<futureMetadata\b[^>]*name="XLRICHVALUE"[^>]*>)([\s\S]*?)(<\/futureMetadata>)/, (_, abre, corpo, fecha) => {
    posFut = (corpo.match(/<bk\b/g) || []).length;
    const novo = `<bk><extLst><ext uri="${URI_RVB}"><xlrd:rvb i="${posRv}"/></ext></extLst></bk>`;
    return `${abre.replace(/\scount="\d+"/, ` count="${posFut + 1}"`)}${corpo}${novo}${fecha}`;
  });
  let vm = 0;
  meta = meta.replace(/(<valueMetadata\b[^>]*?)(\/>|>([\s\S]*?)<\/valueMetadata>)/, (_, abre, resto, corpo = '') => {
    vm = (corpo.match(/<bk\b/g) || []).length + 1;
    return `${abre.replace(/\scount="\d+"/, ` count="${vm}"`)}>${corpo}<bk><rc t="${rich.tipo}" v="${posFut}"/></bk></valueMetadata>`;
  });
  if (!/xmlns:xlrd=/.test(meta)) meta = meta.replace('<metadata ', '<metadata xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" ');
  pacote.gravar('xl/metadata.xml', meta);
  return vm;
}

const nomeAbaForno = (d) => `${d.bloco}-F${String(d.forno).padStart(2, '0')}`;

function preencherAbaChecklist(aba, d, { vmPorSlot, primeiroNome }) {
  const def = (ref, v) => ref && !aba.temFormula(ref) && aba.definir(ref, v);
  const campo = (rotulo, padrao) => campoDoRotulo(aba, rotulo, padrao);
  def(campoDoRotulo(aba, ehRotuloNumero, 'X7', 10), d.numero);
  def(campo('bateria', 'L14'), d.bateria);
  def(campo('bloco', 'Q14'), d.bloco);
  const refForno = campo('forno', 'V14');
  // a equipe escreve o forno como número (17) ou texto ("01"): segue a aba copiada
  def(refForno, typeof aba.valor(refForno) === 'string' ? String(d.forno).padStart(2, '0') : d.forno);
  def(campo('lado', 'Z14'), d.lado);
  if (d.inicio) def(campo('inicio', 'I16'), { data: d.inicio });
  if (d.termino) def(campo('termino', 'O16'), { data: d.termino });
  def(campo('periodo de medicao', 'V16'), d.periodo);
  // situação de cada item: coluna do título "SITUAÇÃO", item pelo número na coluna B
  const cab = acharTexto(aba, (t) => t === 'situacao', { ate: 40 });
  const colSit = cab ? colLetra(cab.col) : 'X';
  for (const r of aba.linhas()) {
    if (r <= (cab?.r || 18) || r > 60) continue;
    const v = aba.valor(`B${r}`);
    const item = typeof v === 'number' ? String(v) : String(v ?? '').trim();
    if (d.itens[item]) def(`${colSit}${r}`, d.itens[item]);
  }
  // fotos: a célula logo abaixo do título de cada uma
  let fotos = 0;
  for (const s of SLOTS_FOTO) {
    const pos = acharTexto(aba, (t) => t === normal(s.titulo), { de: 55, ate: 110 });
    if (!pos) continue;
    const ref = `${colLetra(pos.col)}${pos.r + 1}`;
    if (vmPorSlot[s.id]) {
      aba.definirImagem(ref, vmPorSlot[s.id]);
      fotos++;
    } else def(ref, null);
  }
  return fotos;
}

/** Linha do número na aba "Controle " (a linha do nº N é a 14 + N, como a equipe faz). */
function preencherControle(aba, d, primeiroNome) {
  const cab = acharTexto(aba, ehRotuloNumero, { ate: 40 });
  if (!cab) return null;
  const col = {};
  for (const c of aba.colunas(cab.r)) {
    const t = normal(aba.valor(`${colLetra(c)}${cab.r}`));
    if (t) col[ehRotuloNumero(t) ? 'nº' : t] = colLetra(c);
  }
  const colN = colLetra(cab.col);
  const preenchidas = aba.linhas().filter((r) => r > cab.r && aba.valor(`${colN}${r}`) !== null);
  let linha = preenchidas.find((r) => Number(aba.valor(`${colN}${r}`)) === d.numero);
  if (!linha) {
    const sugerida = cab.r + d.numero;
    const livre = (r) => aba.valor(`${colN}${r}`) === null && aba.estilo(`${colN}${r}`) !== null;
    if (livre(sugerida)) linha = sugerida;
    else linha = aba.linhas().find((r) => r > Math.max(cab.r, ...preenchidas) && livre(r));
  }
  if (!linha) return null;
  const ultima = preenchidas.filter((r) => r !== linha).pop();
  const def = (titulo, v) => col[titulo] && !aba.temFormula(`${col[titulo]}${linha}`) && aba.definir(`${col[titulo]}${linha}`, v);
  def('nº', d.numero);
  def('bateria', d.bateria);
  def('bloco', d.bloco);
  def('forno', d.forno);
  def('lado', (ultima && col.lado && aba.valor(`${col.lado}${ultima}`)) || d.lado);
  if (d.inicio) def('inicio', { data: d.inicio });
  if (d.termino) def('termino', { data: d.termino });
  def('medicao', d.periodo);
  def('status da elaboracao do check list', 'CONCLUÍDO');
  if (primeiroNome) def('responsavel pela elaboracao', primeiroNome);
  return linha;
}

/**
 * Grava os checklists aprovados. lista: [{ fid, fotos: { [slot]: Uint8Array } }].
 * Devolve { bytes, resumo: { gravadas, jaExistiam, conflitos, semFotos } }.
 */
export function gravarChecklists(bytes, calc, lista = []) {
  const pacote = abrirPacote(bytes);
  const strings = stringsDe(pacote);
  const todas = abasDoLivro(pacote);
  const modelo = todas.find((a) => /modelo/.test(normal(a.nome)));
  if (!abasDeForno(pacote).length && !modelo) throw new Error('Não achei a aba Modelo nem abas de forno (como "B6-F17"). Confira se é a planilha FOR.CEVP.001.');
  const resumo = { gravadas: [], jaExistiam: [], conflitos: [], semFotos: false };
  const itens = lista.map((c) => ({ ...c, d: dadosChecklist(calc, c.fid) })).filter((c) => c.d.numero).sort((a, b) => a.d.numero - b.d.numero);
  let rich = null;
  let ultimaGravada = null;
  for (const { fid, fotos = {}, d } of itens) {
    const fornos = abasDeForno(pacote);
    const nome = nomeAbaForno(d);
    const existente = fornos.find((a) => a.bloco === d.bloco && a.forno === d.forno);
    if (existente) {
      resumo.jaExistiam.push({ fid, numero: d.numero, aba: existente.nome });
      continue;
    }
    const outro = fornos.find((a) => numeroDaAba(new Aba(pacote.ler(a.caminho), strings)) === d.numero);
    if (outro) {
      resumo.conflitos.push({ fid, numero: d.numero, aba: nome, motivo: `o nº ${d.numero} já está na aba ${outro.nome}` });
      continue;
    }
    const slots = Object.keys(fotos).filter((k) => fotos[k]?.length);
    if (slots.length && rich === null) rich = prepararImagensNaCelula(pacote);
    if (slots.length && !rich) resumo.semFotos = true;
    const vmPorSlot = {};
    if (rich) for (const k of slots) vmPorSlot[k] = imagemNaCelula(pacote, rich, fotos[k]);
    const origem = fornos[fornos.length - 1] || modelo;
    const alvo = clonarAba(pacote, origem, nome, { logoDepois: true });
    const aba = new Aba(pacote.ler(alvo.caminho), strings);
    // a aba nova abre do começo, não onde a copiada estava rolada
    aba.ajustarCabecalho((x) => x.replace(/(<sheetView\b[^>]*?)\stopLeftCell="[^"]*"/, '$1'));
    const primeiroNome = String(d.checklist?.aprovadoPor || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
    const nFotos = preencherAbaChecklist(aba, d, { vmPorSlot, primeiroNome });
    pacote.gravar(alvo.caminho, aba.toString());
    const controle = abasDoLivro(pacote).find((a) => RE_ABA_CONTROLE.test(normal(a.nome)));
    let linhaControle = null;
    if (controle) {
      const abaC = new Aba(pacote.ler(controle.caminho), strings);
      linhaControle = preencherControle(abaC, d, primeiroNome);
      pacote.gravar(controle.caminho, abaC.toString());
    }
    resumo.gravadas.push({ fid, numero: d.numero, aba: nome, fotos: nFotos, linhaControle });
    ultimaGravada = nome;
  }
  if (!ultimaGravada) return { bytes: null, resumo };
  selecionarAba(pacote, ultimaGravada);
  marcarParaRecalcular(pacote);
  return { bytes: pacote.salvar(), resumo };
}
