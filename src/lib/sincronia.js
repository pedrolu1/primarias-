// Sincronização com a pasta primarias: acha as planilhas pelo nome, traz para
// o app o que mudou nelas fora do app e grava nelas o que mudou no app. Não
// usa a tela: recebe a pasta (FileSystemDirectoryHandle ou algo com a mesma
// cara, nos testes), o cálculo atual e as ações de gravar no banco.
//   - Gestão Visual: a base do mapa vem dela; os lançamentos voltam para ela,
//     só nas células vazias. A planilha manda: data digitada nela vale sobre o
//     lançamento, e data que o app gravou e alguém apagou desfaz o lançamento
//     daquela primária. O andaime (coluna K, SIM/NÃO) também: o app só escreve
//     montagem ou desmontagem que a planilha ainda não tem, e o que está nela
//     vale sobre os lançamentos que ela já tinha. Se o arquivo volta para
//     uma versão antiga (sumiram de uma vez as datas da última gravação), o
//     app não trata isso como apagado: para de gravar nele e o planejador
//     decide no painel entre regravar ou confirmar que apagou.
//   - Curva S: o previsto vem dela; o realizado volta para ela.
//   - RDO: o último número e o acumulado de materiais vêm dele; o RDO que o
//     planejador fecha no painel vira a aba do dia, logo depois da última.
//   - Checklist de entrega: o último número vem dele; o checklist que o
//     planejador aprova vira a aba do forno (com as fotos) e a linha no Controle.
// Antes de mudar um arquivo, o app guarda uma cópia do dia: na pasta dos
// backups escolhida pelo planejador (uma pasta por dia, com o nome original
// do arquivo) ou, sem ela, em _backup_app ao lado do arquivo.
import * as P from './planilhas.js';
import { FORNOS, contratoAtivo, primariaPorId } from '../data/obra.js';
import { semanasDaPlanilha, rdoUltimo, rdoDoDia, observacoesSugeridas, checklists, datasDaPlanilha, ETAPAS_DA_PLANILHA } from './calculo.js';
import { hoje, inicioDaSemana, somarDias } from './datas.js';
import { TIPOS_PASTA } from './tiposPasta.js';

export const PASTA_BACKUP = '_backup_app';
const BACKUPS_POR_ARQUIVO = 7;
// mais datas sumidas de uma vez do que isso já não parece coisa apagada à mão
export const LIMITE_APAGADAS = 6;
// folga entre o "ATUALIZADO EM" da planilha (em minutos) e a hora da gravação
const FOLGA_CARIMBO = 2 * 60 * 1000;


const ehPlanilha = (n) => /\.(xlsx|xlsm)$/i.test(n) && !n.startsWith('~$') && !n.startsWith('.');
// pasta de backup do dia ("2026-12-09"), na pasta dos backups
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
// pastas de cópias (a da equipe e a do app): têm planilhas com o mesmo nome e
// a mesma data de modificação, e o app não pode ler nem gravar nelas
const pastaDeCopias = (n) => n === PASTA_BACKUP || RE_DIA.test(n) || /backup|bkp|c[oó]pias?\b|^old$|antig|obsolet|lixeira/i.test(n);
// arquivo temporário do Chrome ao salvar ("Planilha.xlsx.crswap"): se o
// salvamento é interrompido, ele fica na pasta com o nome da planilha
const ehTemporario = (n) => /\.(xlsx|xlsm)(\.\d+)?\.crswap$/i.test(n);
// temporário mais velho que isso já não é de um salvamento em andamento
const TEMPORARIO_VELHO = 10 * 60 * 1000;
// "Planilha - Copia.xlsx", "Planilha (2).xlsx": cópia feita no Windows ao lado da original
const nomeDeCopia = (n) => /(^|[\s_\-(])(c[oó]pia|copy)([\s_\-)\d.]|$)|\(\d+\)\.[a-z]+$/i.test(n);

/**
 * Lista as planilhas e as travas do Excel (~$) até 5 pastas abaixo. Uma
 * subpasta que não abre (do OneDrive, só na nuvem, ou sem permissão) é
 * pulada, sem derrubar a busca inteira.
 */
export async function varrerPasta(dir, caminho = '', nivel = 0, saida = { arquivos: [], travas: [], puladas: [], temporarios: [] }) {
  try {
    for await (const [nome, h] of dir.entries()) {
      if (h.kind === 'directory') {
        if (nivel < 5 && !pastaDeCopias(nome) && !nome.startsWith('.')) await varrerPasta(h, `${caminho}${nome}/`, nivel + 1, saida);
      } else if (nome.startsWith('~$')) {
        saida.travas.push({ nome, dir });
      } else if (ehTemporario(nome)) {
        saida.temporarios.push({ nome, caminho: `${caminho}${nome}`, handle: h, dir });
      } else if (ehPlanilha(nome)) {
        saida.arquivos.push({ nome, caminho: `${caminho}${nome}`, handle: h, dir, nivel });
      }
    }
  } catch (err) {
    // a pasta escolhida em si precisa abrir; as de dentro podem ficar de fora
    if (!nivel) throw err;
    saida.puladas.push(caminho.replace(/\/$/, ''));
  }
  return saida;
}

/**
 * Para cada tipo, o arquivo certo: o que não é cópia ("- Copia"), o mais
 * perto da pasta escolhida (as planilhas de trabalho ficam na raiz; cópias
 * costumam estar em subpastas) e, no mesmo nível, o modificado por último. Arquivo que não abre (só na
 * nuvem do OneDrive, por exemplo) fica de fora, com o motivo.
 */
export async function acharPlanilhas(dir) {
  const { arquivos, travas, puladas, temporarios } = await varrerPasta(dir);
  const achados = {};
  const ilegiveis = [];
  const semTipo = [];
  for (const a of arquivos) {
    // o Windows e o OneDrive às vezes guardam o acento separado da letra
    const tipo = Object.keys(TIPOS_PASTA).find((t) => TIPOS_PASTA[t].teste(a.nome.normalize('NFC')));
    if (!tipo) {
      semTipo.push(a.caminho);
      continue;
    }
    let file;
    try {
      file = await a.handle.getFile();
    } catch {
      ilegiveis.push(a.caminho);
      continue;
    }
    const item = { ...a, tipo, modificado: file.lastModified, tamanho: file.size, outros: [], copia: nomeDeCopia(a.nome) };
    // o Excel cria "~$" + o nome (sem as 2 primeiras letras, se for comprido)
    item.aberto = travas.some((t) => t.dir === a.dir && (t.nome.slice(2) === a.nome || t.nome.slice(2) === a.nome.slice(2)));
    const atual = achados[tipo];
    // a original ganha da cópia; depois, a mais perto da pasta; depois, a mais recente
    const melhor = !atual || (item.copia !== atual.copia ? !item.copia : item.nivel < atual.nivel || (item.nivel === atual.nivel && item.modificado > atual.modificado));
    if (!atual) achados[tipo] = item;
    else if (melhor) {
      item.outros = [...atual.outros, atual.caminho];
      achados[tipo] = item;
    } else atual.outros.push(item.caminho);
  }
  Object.defineProperty(achados, 'avisos', { value: { ilegiveis, puladas, semTipo, total: arquivos.length }, enumerable: false });
  Object.defineProperty(achados, 'temporarios', { value: temporarios, enumerable: false });
  return achados;
}

/**
 * RDOs que o app escreve na planilha: só os que o planejador fechou no
 * painel, da última semana, depois do último RDO emitido pela equipe. Cada
 * um é gravado uma vez (de novo só se for reaberto e fechado outra vez). O
 * RDO em preenchimento não vai para o Excel, para não mexer no que a equipe
 * estiver fazendo na planilha.
 */
export function rdosParaGravar(calc) {
  const hj = hoje();
  const ultimo = rdoUltimo(calc);
  const doApp = calc.estado.config?.rdoDoApp || {};
  const dias = [];
  for (let d = somarDias(hj, -7); d <= hj; d = somarDias(d, 1)) {
    if (d <= ultimo.data) continue;
    const r = rdoDoDia(calc, d);
    if (!r.numero || !['fechado', 'assinado'].includes(r.status)) continue;
    const ja = doApp[r.numero];
    if (ja?.data === d && ['fechado', 'assinado'].includes(ja.status) && ja.status === r.status) continue;
    dias.push(r);
  }
  return dias;
}

/**
 * Checklists aprovados no app que ainda não foram para a planilha. Os de
 * fornos fechados antes do app ("aprovado antes do app") já estão nela.
 */
export function checklistsParaGravar(calc) {
  const feitos = calc.estado.config?.checklistDoApp || {};
  return Object.entries(checklists(calc))
    .filter(([fid, ck]) => ck.status === 'aprovado' && ck.origem !== 'planilha' && ck.numero && feitos[fid]?.numero !== ck.numero)
    .map(([fid, ck]) => ({ fid, numero: ck.numero }))
    .sort((a, b) => a.numero - b.numero);
}

/** Marca do que o app tem para cada planilha: se mudar, a planilha precisa ser gravada. */
export function assinatura(tipo, calc) {
  const e = calc.estado;
  let texto = '';
  if (tipo === 'gestao') {
    texto = e.lancamentos.filter((l) => l.status === 'valido').map((l) => `${l.id}:${l.data}`).sort().join('|');
    // trazer de volta uma data desfeita pela planilha também pede gravação
    const apagadas = e.config?.apagadasNaPlanilha || {};
    texto += `#${Object.keys(apagadas).sort().map((k) => `${k}:${[].concat(apagadas[k]).sort().join(',')}`).join('|')}`;
  } else if (tipo === 'curva') {
    const bat = contratoAtivo().bateria;
    texto = `${inicioDaSemana(hoje())}|${FORNOS.filter((f) => f.bateria === bat && calc.fornos[f.id].concluidoEm).map((f) => `${f.id}:${calc.fornos[f.id].concluidoEm}`).join('|')}`;
  } else if (tipo === 'rdo') {
    const fechados = Object.entries(e.rdos || {})
      .filter(([, r]) => ['fechado', 'assinado'].includes(r?.status))
      .map(([d, r]) => `${d}:${r.numero}:${r.status}:${r.fechadoEm || ''}`)
      .sort();
    const dias = rdosParaGravar(calc).map((r) => JSON.stringify([r.data, r.numero, r.status, r.colunas, r.materiais, r.salvo || null, observacoesSugeridas(r)]));
    texto = [...fechados, ...dias].join('|');
  } else if (tipo === 'checklist') {
    texto = checklistsParaGravar(calc).map((c) => `${c.fid}:${c.numero}`).join('|');
  }
  let h = 5381;
  for (let i = 0; i < texto.length; i++) h = ((h << 5) + h + texto.charCodeAt(i)) | 0;
  return `${texto.length}-${(h >>> 0).toString(36)}`;
}

const mesmo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lançamentos que já estavam na última gravação da Gestão Visual. Antes desta
 * versão o app não guardava a lista: valem os lançados antes daquela gravação.
 */
export function lancamentosJaGravados(calc, m = {}) {
  if (Array.isArray(m.gravados)) return new Set(m.gravados);
  if (!m.gravadoEm) return new Set();
  return new Set(calc.validos.filter((l) => (l.criadoEmLocal || 0) < m.gravadoEm).map((l) => l.id));
}

/**
 * Datas que o app gravou na Gestão Visual e alguém apagou à mão: o lançamento
 * daquela primária e etapa deixa de contar. Devolve o mapa completo para o
 * banco, quantas são novas e quais (novas: { pid, etapa, data, id }).
 */
export function apagadasNaPlanilha(calc, nova, presentes, gravados) {
  const naPlanilha = datasDaPlanilha(nova);
  const bat = contratoAtivo().bateria;
  const mapa = Object.fromEntries(Object.entries(calc.estado.config?.apagadasNaPlanilha || {}).map(([k, v]) => [k, [].concat(v)]));
  const novas = [];
  for (const l of calc.validos) {
    if (!gravados.has(l.id) || !ETAPAS_DA_PLANILHA.includes(l.etapa)) continue;
    for (const pid of l.prims) {
      if (primariaPorId[pid]?.bateria !== bat || !presentes?.has(pid) || naPlanilha(pid, l.etapa)) continue;
      const chave = `${pid}|${l.etapa}`;
      if ((mapa[chave] ||= []).includes(l.data)) continue;
      mapa[chave].push(l.data);
      novas.push({ pid, etapa: l.etapa, data: l.data, id: l.id });
    }
  }
  return { mapa, n: novas.length, novas };
}

/** Junta datas desfeitas ao que o banco já tem, com o momento em que saíram. */
export function juntarApagadas(config = {}, novas = [], agora = Date.now()) {
  const mapa = Object.fromEntries(Object.entries(config.apagadasNaPlanilha || {}).map(([k, v]) => [k, [].concat(v)]));
  const quando = { ...(config.apagadasQuando || {}) };
  for (const a of novas) {
    const chave = `${a.pid}|${a.etapa}`;
    if (!(mapa[chave] ||= []).includes(a.data)) mapa[chave].push(a.data);
    quando[`${chave}|${a.data}`] ||= agora;
  }
  return { apagadasNaPlanilha: mapa, apagadasQuando: quando };
}

/**
 * A Gestão Visual voltou para uma versão de antes da última gravação do app?
 * Sinais: o "ATUALIZADO EM" do mapa (que só o app escreve) é de antes dessa
 * gravação, ou sumiram de uma vez mais datas do que alguém apaga à mão.
 */
export function planilhaVoltou(apagadas, atualizadaEm, m = {}) {
  if (!apagadas.n) return false;
  if (atualizadaEm && m.gravadoEm && atualizadaEm < m.gravadoEm - FOLGA_CARIMBO) return true;
  return apagadas.n > LIMITE_APAGADAS;
}

/**
 * O que o arquivo antigo de fato tem: sai da lista do que foi gravado o que
 * sumiu e tudo o que foi lançado depois disso (foi gravado depois e se perdeu
 * junto, inclusive o andaime, que não tem data na planilha).
 */
export function gravadosDaVersaoAntiga(calc, gravados, novas) {
  const ids = new Set(novas.map((a) => a.id));
  const tempos = calc.validos.filter((l) => ids.has(l.id) && l.criadoEmLocal).map((l) => l.criadoEmLocal);
  const desde = tempos.length ? Math.min(...tempos) : Infinity;
  const porId = new Map(calc.validos.map((l) => [l.id, l]));
  return [...gravados].filter((id) => !ids.has(id) && !((porId.get(id)?.criadoEmLocal || 0) >= desde)).sort();
}

/** Traz para o app o que a planilha tem. Devolve um texto do que mudou, ou null. */
async function importar(tipo, bytes, calc, acoes, arquivo, m = {}) {
  if (tipo === 'gestao') {
    const { presentes, atualizadaEm, ...nova } = P.lerBaseDaGestaoVisual(bytes);
    const textos = [];
    let gravados = lancamentosJaGravados(calc, m);
    const apagadas = apagadasNaPlanilha(calc, nova, presentes, gravados);
    // a leitura nova substitui a anterior: se o arquivo foi consertado, o aviso some
    delete m.voltou;
    if (planilhaVoltou(apagadas, atualizadaEm, m)) {
      // versão antiga: nada vira "apagado"; o app para de gravar nela até o
      // planejador decidir (regravar ou confirmar que apagou)
      gravados = new Set(gravadosDaVersaoAntiga(calc, gravados, apagadas.novas));
      m.voltou = { n: apagadas.n, novas: apagadas.novas, gravados: [...gravados], atualizadaEm: atualizadaEm || null, em: Date.now() };
      textos.push(`o arquivo parece uma versão antiga: ${apagadas.n} datas que o app tinha gravado sumiram`);
    } else if (apagadas.n) {
      await acoes.salvarConfig(juntarApagadas(calc.estado.config, apagadas.novas));
      textos.push(`${apagadas.n} ${apagadas.n === 1 ? 'data apagada' : 'datas apagadas'} na planilha também ${apagadas.n === 1 ? 'saiu' : 'saíram'} do app`);
    }
    // montagens e desmontagens de andaime que a planilha já tem: sobre elas
    // vale a coluna K (as mais novas ainda não estão nela e valem por cima)
    const naPlanilha = calc.validos.filter((l) => gravados.has(l.id) && (l.etapa === 'andaime' || l.etapa === 'desmontagem')).map((l) => l.id).sort();
    const atual = calc.estado.base;
    const mudouBase = !(atual && mesmo(atual.baterias, nova.baterias));
    if (mudouBase || (atual.formato || 0) < nova.formato || !mesmo(atual.naPlanilha || [], naPlanilha)) {
      await acoes.salvarBase({ ...nova, naPlanilha, fonte: arquivo, importadoEm: Date.now() });
      if (mudouBase) textos.unshift('base do mapa atualizada');
    }
    return textos.join('; ') || null;
  }
  if (tipo === 'curva') {
    const semanas = P.lerCurvaS(bytes);
    // o realizado é do app: se o arquivo não tem o que o app gravaria (uma
    // versão antiga de volta, por exemplo), ele grava de novo
    if (P.atualizarCurvaS(bytes, calc).resumo.diferentes) delete m.assinatura;
    if (calc.estado.config?.curva && mesmo(semanasDaPlanilha(calc), semanas)) return null;
    await acoes.salvarConfig({ curva: { semanas, arquivo, importadoEm: Date.now() } });
    return 'previsto da Curva S atualizado';
  }
  if (tipo === 'rdo') {
    const u = P.lerRdoPlanilha(bytes, { doApp: calc.estado.config?.rdoDoApp || {} });
    const atual = rdoUltimo(calc);
    if (!u.data || (u.numero === Number(atual.numero) && u.data === atual.data && mesmo(u.materiais, atual.materiais))) return null;
    await acoes.salvarConfig({ rdoUltimo: { numero: u.numero, data: u.data, materiais: u.materiais, arquivo, importadoEm: Date.now() } });
    return `último RDO da planilha: nº ${u.numero}`;
  }
  if (tipo === 'checklist') {
    const u = P.lerChecklistPlanilha(bytes);
    if (calc.estado.config?.checklistPlanilha?.numero === u.numero) return null;
    await acoes.salvarConfig({ checklistPlanilha: { numero: u.numero, arquivo, importadoEm: Date.now() } });
    return `último checklist da planilha: nº ${u.numero}`;
  }
  return null;
}

/** Preenche a planilha com o que o app tem. Devolve { bytes, texto } ou null se não há o que gravar. */
export function preencher(tipo, bytes, calc, opcoes = {}) {
  if (tipo === 'gestao') {
    const r = P.atualizarGestaoVisual(bytes, calc, { jaNaPlanilha: opcoes.jaNaPlanilha || null });
    return { bytes: r.bytes, texto: r.resumo.celulas ? `${r.resumo.primarias} primárias atualizadas` : 'data de atualização' };
  }
  if (tipo === 'curva') {
    const r = P.atualizarCurvaS(bytes, calc);
    return { bytes: r.bytes, texto: `realizado: ${r.resumo.realizado} fornos` };
  }
  if (tipo === 'rdo') {
    const r = P.gravarRdos(bytes, calc, { datas: opcoes.datas || [] });
    const conflitos = r.resumo.conflitos.map((c) => `${c.data}: ${c.motivo}`);
    if (!r.resumo.gravadas.length) return conflitos.length ? { bytes: null, texto: '', conflitos } : null;
    return { bytes: r.bytes, texto: `RDO ${r.resumo.gravadas.map((g) => g.numero).join(', ')}`, conflitos, gravadas: r.resumo.gravadas };
  }
  if (tipo === 'checklist') {
    const r = P.gravarChecklists(bytes, calc, opcoes.checklists || []);
    const s = r.resumo;
    const conflitos = s.conflitos.map((c) => `${c.aba}: ${c.motivo}`);
    if (s.jaExistiam.length) conflitos.push(`${s.jaExistiam.map((c) => c.aba).join(', ')} já ${s.jaExistiam.length > 1 ? 'estavam' : 'estava'} na planilha (não mexi)`);
    if (s.semFotos) conflitos.push('as fotos ficaram de fora: a planilha não aceita imagem dentro da célula');
    // o que já está na planilha (gravado agora ou antes) não volta para a fila
    const registrar = [...s.gravadas, ...s.jaExistiam];
    if (!s.gravadas.length) return { bytes: null, texto: '', conflitos, registrar };
    return { bytes: r.bytes, texto: s.gravadas.map((g) => `nº ${g.numero} (aba ${g.aba}, ${g.fotos} fotos)`).join(', '), conflitos, registrar };
  }
  if (tipo === 'resumo') {
    const r = P.gerarEspelho(bytes, calc, opcoes.bm);
    return { bytes: r.bytes, texto: `aba "${r.resumo.aba}"` };
  }
  return null;
}

const doisD = (n) => String(n).padStart(2, '0');

/**
 * Uma cópia por dia de cada arquivo, antes da primeira mudança do app. Com a
 * pasta dos backups (destino), a cópia vai para a pasta do dia, com o nome
 * original do arquivo; sem ela, para _backup_app, com a data no nome.
 */
export async function guardarBackup(arq, bytes, agora, destino = null) {
  const dia = `${agora.getFullYear()}-${doisD(agora.getMonth() + 1)}-${doisD(agora.getDate())}`;
  if (destino) {
    const pastaDoDia = await destino.getDirectoryHandle(dia, { create: true });
    try {
      await pastaDoDia.getFileHandle(arq.nome);
      return null; // já tem a de hoje
    } catch {
      /* ainda não tem */
    }
    await escrever(await pastaDoDia.getFileHandle(arq.nome, { create: true }), bytes);
    await limparBackups(destino, arq.nome);
    return `${dia}/${arq.nome}`;
  }
  const pasta = await arq.dir.getDirectoryHandle(PASTA_BACKUP, { create: true });
  const ponto = arq.nome.lastIndexOf('.');
  const base = arq.nome.slice(0, ponto);
  const ext = arq.nome.slice(ponto);
  const nome = `${base} (${dia})${ext}`;
  try {
    await pasta.getFileHandle(nome);
    return null; // já tem a de hoje
  } catch {
    /* ainda não tem */
  }
  await escrever(await pasta.getFileHandle(nome, { create: true }), bytes);
  // fica só com as mais recentes deste arquivo
  const antigas = [];
  for await (const [n, h] of pasta.entries()) if (h.kind === 'file' && n.startsWith(`${base} (`) && n.endsWith(ext)) antigas.push(n);
  antigas.sort();
  for (const n of antigas.slice(0, Math.max(0, antigas.length - BACKUPS_POR_ARQUIVO))) await pasta.removeEntry(n).catch(() => {});
  return nome;
}

/**
 * Na pasta dos backups, fica só com as cópias mais recentes de cada arquivo;
 * a pasta do dia que esvazia sai junto. Não mexe em nada que não seja pasta
 * de dia criada pelo app.
 */
async function limparBackups(destino, nome) {
  const dias = [];
  for await (const [n, h] of destino.entries()) if (h.kind === 'directory' && RE_DIA.test(n)) dias.push([n, h]);
  dias.sort((a, b) => b[0].localeCompare(a[0]));
  let achadas = 0;
  for (const [n, h] of dias) {
    try {
      await h.getFileHandle(nome);
    } catch {
      continue;
    }
    if (++achadas <= BACKUPS_POR_ARQUIVO) continue;
    await h.removeEntry(nome).catch(() => {});
    let vazia = true;
    for await (const _ of h.entries()) {
      vazia = false;
      break;
    }
    if (vazia) await destino.removeEntry(n).catch(() => {});
  }
}

/** Apaga os temporários do Chrome que sobraram de salvamentos interrompidos. */
export async function limparTemporarios(temporarios = [], agora = Date.now()) {
  const apagados = [];
  for (const t of temporarios) {
    try {
      const f = await t.handle.getFile();
      if (agora - f.lastModified < TEMPORARIO_VELHO) continue;
      await t.dir.removeEntry(t.nome);
      apagados.push(t.caminho);
    } catch {
      /* em uso ou sem permissão: fica para a próxima */
    }
  }
  return apagados;
}

async function escrever(handle, bytes) {
  const w = await handle.createWritable();
  try {
    await w.write(bytes);
    await w.close();
  } catch (err) {
    await w.abort?.().catch(() => {});
    throw err;
  }
}

/**
 * Grava um tipo agora (pedido pela tela): backup, preenche e escreve.
 * backup: { dir, pronto } da pasta dos backups; sem ela liberada, não grava.
 */
export async function gravarTipo(arq, calc, opcoes = {}, agora = new Date(), backup = null) {
  if (arq.aberto) throw new Error(`"${arq.nome}" está aberto no Excel. Feche o arquivo e tente de novo.`);
  if (backup && !backup.pronto) throw new Error('Libere a pasta dos backups no cartão da pasta (página Documentos) antes de gravar.');
  const original = new Uint8Array(await (await arq.handle.getFile()).arrayBuffer());
  const r = preencher(arq.tipo, original, calc, opcoes);
  if (!r?.bytes) return r;
  await guardarBackup(arq, original, agora, backup?.dir || null);
  try {
    await escrever(arq.handle, r.bytes);
  } catch (err) {
    throw new Error(motivoDoErro(err, arq.nome));
  }
  r.modificado = (await arq.handle.getFile()).lastModified;
  // o que estava na Gestão Visual nesta gravação: depois, célula vazia de um
  // destes lançamentos quer dizer que alguém apagou à mão
  if (arq.tipo === 'gestao') r.gravados = calc.validos.map((l) => l.id);
  return r;
}

/**
 * O que gravar de cada tipo: os dias do RDO e, no checklist, os aprovados com
 * as fotos (acoes.fotosDoChecklist). null quando não há nada a gravar.
 */
export async function opcoesDeGravacao(tipo, calc, acoes = {}) {
  if (tipo === 'rdo') return { datas: rdosParaGravar(calc).map((x) => x.data) };
  if (tipo === 'checklist') {
    const lista = checklistsParaGravar(calc);
    if (!lista.length) return null;
    const saida = [];
    for (const c of lista) saida.push({ ...c, fotos: acoes.fotosDoChecklist ? await acoes.fotosDoChecklist(c.fid) : {} });
    return { checklists: saida };
  }
  return {};
}

/** Depois de gravar: guarda no app o que foi para a planilha. */
export async function registrarGravacao(g, calc, acoes) {
  if (g?.gravadas) await registrarRdosDoApp(calc, acoes, g.gravadas);
  if (g?.registrar?.length) await registrarChecklistsDoApp(calc, acoes, g.registrar);
}

/** Guarda quais checklists já estão na planilha (não são gravados de novo). */
export async function registrarChecklistsDoApp(calc, acoes, lista) {
  const doApp = { ...(calc.estado.config?.checklistDoApp || {}) };
  for (const g of lista) doApp[g.fid] = { numero: g.numero, aba: g.aba, em: Date.now() };
  await acoes.salvarConfig({ checklistDoApp: doApp });
}

/** Guarda quais abas do RDO o app escreveu (a importação não as conta como emitidas). */
export async function registrarRdosDoApp(calc, acoes, gravadas) {
  const doApp = { ...(calc.estado.config?.rdoDoApp || {}) };
  for (const g of gravadas) doApp[g.numero] = { data: g.data, status: g.status };
  await acoes.salvarConfig({ rdoDoApp: doApp });
}

export function motivoDoErro(err, nome) {
  const n = err?.name || '';
  if (n === 'NoModificationAllowedError' || n === 'InvalidModificationError' || n === 'InvalidStateError') return `Não consegui gravar "${nome}": ele parece aberto em outro programa. Feche e tente de novo.`;
  if (n === 'NotAllowedError') return 'O navegador tirou a permissão da pasta. Clique em "Reconectar a pasta".';
  if (n === 'SecurityError' || n === 'AbortError') return `O navegador bloqueou a gravação de "${nome}". Use "Baixar preenchida" e substitua o arquivo na pasta.`;
  if (n === 'QuotaExceededError') return 'Sem espaço no disco para gravar a planilha.';
  return err?.message || `Não consegui gravar "${nome}".`;
}

/**
 * Uma rodada: para cada planilha automática, importa se mudou fora do app e
 * grava se o app mudou (respeitando o intervalo mínimo entre gravações).
 * meta: { [caminho]: { lido, escrito, assinatura, gravadoEm } }, guardado
 * pelo chamador. Devolve { achados, meta, relatorio }.
 */
export async function sincronizarPasta(dir, obterCalc, acoes, meta = {}, { forcar = false, intervaloMin = 60 * 1000, agora = new Date(), esperar = () => new Promise((ok) => setTimeout(ok, 400)), backup = null } = {}) {
  const achados = await acharPlanilhas(dir);
  await limparTemporarios(achados.temporarios, agora.getTime());
  const relatorio = {};
  const novaMeta = { ...meta };
  let importou = false;
  for (const [tipo, arq] of Object.entries(achados)) {
    if (!TIPOS_PASTA[tipo].auto) continue;
    const m = { ...(novaMeta[arq.caminho] || {}) };
    const r = (relatorio[tipo] = { arquivo: arq.nome, caminho: arq.caminho, aberto: arq.aberto, outros: arq.outros });
    // 1) mudou fora do app desde a última vez que o app leu ou gravou? (a
    // Gestão Visual é relida uma vez quando o app ainda não sabe o que gravou
    // nela, para achar as datas apagadas à mão)
    const conferirApagadas = tipo === 'gestao' && !Array.isArray(m.gravados);
    // e uma vez quando a base guardada é de antes da coluna K valer sobre os lançamentos
    const conferirAndaime = tipo === 'gestao' && (obterCalc().estado.base?.formato || 0) < 2;
    if ((arq.modificado !== m.lido && arq.modificado !== m.escrito) || conferirApagadas || conferirAndaime) {
      try {
        const bytes = new Uint8Array(await (await arq.handle.getFile()).arrayBuffer());
        const calcAntes = obterCalc();
        const texto = await importar(tipo, bytes, calcAntes, acoes, arq.nome, m);
        if (texto) {
          r.importou = texto;
          importou = true;
        }
        if (conferirApagadas) m.gravados = [...lancamentosJaGravados(calcAntes, m)];
        m.lido = arq.modificado;
      } catch (err) {
        r.erro = err?.message?.startsWith('Não achei') || err?.message?.startsWith('A aba') ? err.message : `Não consegui ler "${arq.nome}".`;
      }
    }
    novaMeta[arq.caminho] = m;
  }
  // o banco leva um instante para devolver o que acabou de ser importado
  if (importou) await esperar();
  const calc = obterCalc();
  for (const [tipo, arq] of Object.entries(achados)) {
    if (!TIPOS_PASTA[tipo].auto || relatorio[tipo].erro) continue;
    const m = novaMeta[arq.caminho];
    const r = relatorio[tipo];
    if (tipo === 'gestao' && m.voltou) {
      r.aviso = 'parei de gravar: o arquivo parece uma versão antiga e espera a sua decisão';
      continue;
    }
    const sig = assinatura(tipo, calc);
    if (sig === m.assinatura && !forcar) continue;
    // checklist sem aprovado novo: nada a gravar, nem espera o intervalo
    if (tipo === 'checklist' && !checklistsParaGravar(calc).length) {
      m.assinatura = sig;
      continue;
    }
    if (!forcar && m.gravadoEm && agora.getTime() - m.gravadoEm < intervaloMin) {
      r.aguardando = true;
      continue;
    }
    if (arq.aberto) {
      r.aguardando = true;
      r.aviso = 'aberto no Excel: grava quando fechar';
      continue;
    }
    try {
      const opcoes = await opcoesDeGravacao(tipo, calc, acoes);
      // andaime: a coluna K só recebe o que a planilha ainda não tem
      if (opcoes && tipo === 'gestao') opcoes.jaNaPlanilha = lancamentosJaGravados(calc, m);
      if (!opcoes) {
        // nada novo para esta planilha: nem abre o arquivo
        m.assinatura = sig;
        continue;
      }
      // sem guardar o backup, não grava: espera a pasta dos backups ser liberada
      if (backup && !backup.pronto) {
        r.aguardando = true;
        r.aviso = 'esperando a pasta dos backups ser liberada';
        continue;
      }
      const g = await gravarTipo(arq, calc, opcoes, agora, backup);
      if (g?.conflitos?.length) r.aviso = tipo === 'checklist' ? g.conflitos.join('; ') : `não gravei ${g.conflitos.join('; ')}`;
      if (g?.bytes) {
        r.gravou = g.texto;
        m.escrito = g.modificado;
        m.gravadoEm = agora.getTime();
        if (g.gravados) m.gravados = g.gravados;
      }
      await registrarGravacao(g, calc, acoes);
      m.assinatura = sig;
    } catch (err) {
      r.erro = err.message;
    }
  }
  return { achados, meta: novaMeta, relatorio };
}
