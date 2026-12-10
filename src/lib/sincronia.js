// Pasta primarias: acha as planilhas pelo nome, traz para o app o que está
// nelas e grava nelas o que o app tem. Nada acontece sozinho: tudo roda quando
// o planejador aperta "Atualizar planilhas" (atualizarPasta). Antes de mudar
// qualquer arquivo, o app confere todas as planilhas (achadas, uma só de cada,
// fechadas no Excel, legíveis, pasta dos backups liberada); se uma não estiver
// ok, não grava em nenhuma. Não usa a tela: recebe a pasta
// (FileSystemDirectoryHandle ou algo com a mesma cara, nos testes), o cálculo
// atual e as ações de gravar no banco.
//   - Gestão Visual: a base do mapa vem dela; os lançamentos voltam para ela,
//     só nas células vazias. A planilha manda: data digitada nela vale sobre o
//     lançamento, e data que o app gravou e alguém apagou desfaz o lançamento
//     daquela primária. O andaime (coluna K, SIM/NÃO) também: o app só escreve
//     montagem ou desmontagem que a planilha ainda não tem, e o que está nela
//     vale sobre os lançamentos que ela já tinha. Se o arquivo volta para
//     uma versão antiga (sumiram de uma vez as datas da última gravação), o
//     app não trata isso como apagado: não grava e o planejador decide no
//     painel entre regravar ou confirmar que apagou.
//   - Curva S: o previsto vem dela; o realizado volta para ela.
//   - RDO: o último número e o acumulado de materiais vêm dele; o RDO que o
//     planejador fecha no painel vira a aba do dia, logo depois da última.
//   - Checklist de entrega: o último número vem dele; o checklist que o
//     planejador aprova vira a aba do forno (com as fotos) e a linha no Controle.
// Antes de mudar um arquivo, o app guarda uma cópia do dia: na pasta dos
// backups escolhida pelo planejador (uma pasta por dia, com o nome original
// do arquivo) ou, sem ela, em _backup_app ao lado do arquivo. Depois de
// gravar, relê o arquivo para conferir que ficou com o que foi escrito.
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
  const candidatos = {};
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
    (candidatos[tipo] ||= []).push(item);
    const atual = achados[tipo];
    // a original ganha da cópia; depois, a mais perto da pasta; depois, a mais recente
    const melhor = !atual || (item.copia !== atual.copia ? !item.copia : item.nivel < atual.nivel || (item.nivel === atual.nivel && item.modificado > atual.modificado));
    if (!atual) achados[tipo] = item;
    else if (melhor) {
      item.outros = [...atual.outros, atual.caminho];
      achados[tipo] = item;
    } else atual.outros.push(item.caminho);
  }
  // outra planilha do mesmo tipo, que não é cópia, na mesma pasta da escolhida:
  // o app não sabe em qual gravar
  for (const [tipo, item] of Object.entries(achados)) item.iguais = candidatos[tipo].filter((c) => c !== item && !c.copia && c.dir === item.dir).map((c) => c.caminho);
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
export function apagadasNaPlanilha(calc, nova, presentes, gravados, desde = 0) {
  const naPlanilha = datasDaPlanilha(nova);
  const bat = contratoAtivo().bateria;
  const mapa = Object.fromEntries(Object.entries(calc.estado.config?.apagadasNaPlanilha || {}).map(([k, v]) => [k, [].concat(v)]));
  // trazidas de volta na Configuração depois da última gravação: a planilha ainda não as tem
  const restauradas = calc.estado.config?.restauradas || {};
  const novas = [];
  for (const l of calc.validos) {
    if (!gravados.has(l.id) || !ETAPAS_DA_PLANILHA.includes(l.etapa)) continue;
    for (const pid of l.prims) {
      if (primariaPorId[pid]?.bateria !== bat || !presentes?.has(pid) || naPlanilha(pid, l.etapa)) continue;
      const chave = `${pid}|${l.etapa}`;
      if ((restauradas[`${chave}|${l.data}`] || 0) > desde) continue;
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
    const apagadas = apagadasNaPlanilha(calc, nova, presentes, gravados, m.gravadoEm || 0);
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

/**
 * Preenche a planilha com o que o app tem. Devolve { bytes, texto } ou null se
 * não há o que gravar. A Gestão Visual e a Curva S sempre saem (levam o
 * "ATUALIZADO EM" da hora do botão, com opcoes.agora).
 */
export function preencher(tipo, bytes, calc, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  if (tipo === 'gestao') {
    const r = P.atualizarGestaoVisual(bytes, calc, { agora, jaNaPlanilha: opcoes.jaNaPlanilha || null });
    const n = r.resumo.primarias;
    return { bytes: r.bytes, texto: r.resumo.celulas ? `${n} ${n === 1 ? 'primária atualizada' : 'primárias atualizadas'}` : 'nada novo, só a data de atualização' };
  }
  if (tipo === 'curva') {
    const r = P.atualizarCurvaS(bytes, calc, { agora });
    return { bytes: r.bytes, texto: `realizado: ${r.resumo.realizado} ${r.resumo.realizado === 1 ? 'forno' : 'fornos'}${r.resumo.diferentes ? '' : ' (já estava igual, só a data de atualização)'}` };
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

const lerBytes = async (handle) => new Uint8Array(await (await handle.getFile()).arrayBuffer());
// erros do navegador quando outro programa (Excel, OneDrive) está com o arquivo
const OCUPADO = ['NoModificationAllowedError', 'InvalidModificationError', 'InvalidStateError'];
const esperaPadrao = (n) => new Promise((ok) => setTimeout(ok, 1500 * n));

/**
 * Uma cópia por dia de cada arquivo, antes da primeira mudança do app. Com a
 * pasta dos backups (destino), a cópia vai para a pasta do dia, com o nome
 * original do arquivo; sem ela, para _backup_app, com a data no nome. Uma
 * cópia vazia (de uma gravação que falhou no meio) é refeita. Lança erro se a
 * cópia não ficar igual ao original.
 */
export async function guardarBackup(arq, bytes, agora, destino = null, opcoes = {}) {
  const dia = `${agora.getFullYear()}-${doisD(agora.getMonth() + 1)}-${doisD(agora.getDate())}`;
  let pasta;
  let nome;
  if (destino) {
    pasta = await destino.getDirectoryHandle(dia, { create: true });
    nome = arq.nome;
  } else {
    pasta = await arq.dir.getDirectoryHandle(PASTA_BACKUP, { create: true });
    const ponto = arq.nome.lastIndexOf('.');
    nome = `${arq.nome.slice(0, ponto)} (${dia})${arq.nome.slice(ponto)}`;
  }
  const ja = await pasta.getFileHandle(nome).then((h) => h.getFile()).catch(() => null);
  if (ja?.size > 0) return null; // já tem a de hoje
  const h = await pasta.getFileHandle(nome, { create: true });
  await escrever(h, bytes, opcoes);
  if (!(await ficouIgual(h, bytes))) throw new Error('a cópia não ficou igual ao original');
  // fica só com as mais recentes deste arquivo (se não der, fica para a próxima)
  await (destino ? limparBackups(destino, arq.nome) : limparBackupApp(pasta, arq.nome)).catch(() => {});
  return destino ? `${dia}/${nome}` : nome;
}

async function limparBackupApp(pasta, nomeOriginal) {
  const ponto = nomeOriginal.lastIndexOf('.');
  const base = nomeOriginal.slice(0, ponto);
  const ext = nomeOriginal.slice(ponto);
  const antigas = [];
  for await (const [n, h] of pasta.entries()) if (h.kind === 'file' && n.startsWith(`${base} (`) && n.endsWith(ext)) antigas.push(n);
  antigas.sort();
  for (const n of antigas.slice(0, Math.max(0, antigas.length - BACKUPS_POR_ARQUIVO))) await pasta.removeEntry(n).catch(() => {});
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

/**
 * Escreve o arquivo inteiro. Se o Excel ou o OneDrive está com ele naquele
 * instante, tenta de novo algumas vezes antes de desistir.
 */
async function escrever(handle, bytes, { tentativas = 3, pausa = esperaPadrao } = {}) {
  for (let n = 1; ; n++) {
    let w = null;
    try {
      w = await handle.createWritable();
      await w.write(bytes);
      await w.close();
      return;
    } catch (err) {
      await w?.abort?.().catch(() => {});
      if (n >= tentativas || !OCUPADO.includes(err?.name)) throw err;
      await pausa(n);
    }
  }
}

/** Relê o arquivo e confere que ficou exatamente com o que foi escrito. */
async function ficouIgual(handle, bytes) {
  const f = await handle.getFile();
  if (f.size !== bytes.length) return false;
  const lido = new Uint8Array(await f.arrayBuffer());
  for (let i = 0; i < lido.length; i++) if (lido[i] !== bytes[i]) return false;
  return true;
}

/**
 * Grava um tipo avulso (o resumo da medição, pelo botão do cartão dele):
 * confere, guarda o backup, escreve e relê. backup: { dir, pronto } da pasta
 * dos backups; sem ela liberada, não grava.
 */
export async function gravarTipo(arq, calc, opcoes = {}, agora = new Date(), backup = null, { pausa } = {}) {
  if (arq.aberto) throw new Error(`"${arq.nome}" está aberto no Excel. Feche o arquivo e tente de novo.`);
  if (backup && !backup.pronto) throw new Error('Libere a pasta dos backups no cartão da pasta (página Documentos) antes de gravar.');
  const original = await lerBytes(arq.handle);
  const r = preencher(arq.tipo, original, calc, { ...opcoes, agora });
  if (!r?.bytes) return r;
  try {
    await guardarBackup(arq, original, agora, backup?.dir || null, { pausa });
  } catch (err) {
    throw new Error(`Não gravei "${arq.nome}": antes ${motivoCurto(err, 'guardar a cópia de segurança')}.`);
  }
  try {
    await escrever(arq.handle, r.bytes, { pausa });
  } catch (err) {
    throw new Error(motivoDoErro(err, arq.nome));
  }
  if (!(await ficouIgual(arq.handle, r.bytes))) throw new Error(`Gravei "${arq.nome}", mas ao reler ele não estava com o que o app escreveu. Feche o arquivo no Excel e tente de novo.`);
  r.modificado = (await arq.handle.getFile()).lastModified;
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
  if (OCUPADO.includes(n)) return `Não consegui gravar "${nome}": ele está em uso por outro programa (o Excel, ou o OneDrive enviando o arquivo). Feche e tente de novo.`;
  if (n === 'NotAllowedError') return 'O navegador tirou a permissão da pasta. Clique em "Reconectar a pasta".';
  if (n === 'SecurityError' || n === 'AbortError') return `O navegador bloqueou a gravação de "${nome}". Use "Baixar preenchida" e substitua o arquivo na pasta.`;
  if (n === 'QuotaExceededError') return 'Sem espaço no disco para gravar a planilha.';
  if (n === 'NotFoundError') return `"${nome}" não está mais na pasta (foi movido ou renomeado?). Aperte o botão de novo.`;
  return err?.message || `Não consegui gravar "${nome}".`;
}

/** O motivo em poucas palavras, para a lista do botão: "não consegui <acao>: <motivo>". */
export function motivoCurto(err, acao = 'gravar') {
  const n = err?.name || '';
  let motivo = err?.message || 'erro desconhecido';
  if (OCUPADO.includes(n)) motivo = 'o arquivo estava em uso por outro programa (o Excel, ou o OneDrive enviando o arquivo)';
  else if (n === 'NotAllowedError') motivo = 'o navegador tirou a permissão da pasta';
  else if (n === 'SecurityError' || n === 'AbortError') motivo = 'o navegador bloqueou a gravação';
  else if (n === 'QuotaExceededError') motivo = 'sem espaço no disco';
  else if (n === 'NotFoundError') motivo = 'o arquivo ou a pasta não está mais lá (foi movido ou renomeado?)';
  return `não consegui ${acao}: ${motivo}`;
}

/** As planilhas que o botão precisa achar; o checklist entra quando está na pasta. */
export const OBRIGATORIAS = ['gestao', 'curva', 'rdo'];
const AUTOMATICAS = Object.keys(TIPOS_PASTA).filter((t) => TIPOS_PASTA[t].auto);
const NOME_ESPERADO = { gestao: 'Gestão Visual', curva: 'Curva S', rdo: 'PLAN-RFX-002 ou RDO', checklist: 'FOR.CEVP.001 ou Check List' };
const nomeDoCaminho = (c) => c.split('/').pop();
const erroDeLeitura = (err, texto) => (err?.message?.startsWith('Não achei') || err?.message?.startsWith('A aba') ? err.message : texto);

/**
 * O botão "Atualizar planilhas". Na ordem, e parando no primeiro passo que
 * não der certo:
 *   1) confere todas: achada, uma só no lugar, fechada no Excel, legível, e
 *      a pasta dos backups liberada. Se uma não estiver ok, não mexe em nada
 *      (nem no app);
 *   2) traz para o app o que cada planilha tem (a planilha manda) e para se a
 *      Gestão Visual parece uma versão antiga;
 *   3) prepara todas em memória;
 *   4) guarda o backup de todas as que vão mudar;
 *   5) grava uma a uma, relendo cada arquivo para conferir.
 * meta: { [caminho]: { lido, escrito, gravadoEm, gravados, assinatura, voltou } },
 * guardado pelo chamador. Devolve { etapa, ok, tipos, problemas, gravados,
 * achados, meta }: etapa 'conferiu' (nada mudou), 'leu' (o app recebeu o que
 * as planilhas têm, mas nada foi gravado) ou 'gravou'.
 */
export async function atualizarPasta(dir, obterCalc, acoes, meta = {}, { agora = new Date(), esperar = () => new Promise((ok) => setTimeout(ok, 400)), backup = null, pausa, obrigatorias = OBRIGATORIAS } = {}) {
  const achados = await acharPlanilhas(dir);
  await limparTemporarios(achados.temporarios, agora.getTime());
  const novaMeta = { ...meta };
  const tipos = {};
  const problemas = [];
  const gravados = [];
  const falha = (tipo, texto) => {
    problemas.push({ tipo, texto });
    if (tipo && !tipos[tipo].problema) tipos[tipo].problema = texto;
  };
  const fim = (etapa) => ({ etapa, ok: etapa === 'gravou' && !problemas.length, tipos, problemas, gravados, achados, meta: novaMeta, quando: agora.getTime() });

  // 1) confere todas antes de tudo
  if (backup && !backup.pronto) falha(null, 'A pasta dos backups precisa ser liberada: clique em "Liberar a pasta dos backups" (o app só grava depois de guardar a cópia lá).');
  const bytes = {};
  for (const tipo of AUTOMATICAS) {
    const arq = achados[tipo];
    tipos[tipo] = { nome: TIPOS_PASTA[tipo].nome, arquivo: arq?.nome || null, caminho: arq?.caminho || null, avisos: [] };
    if (!arq) {
      if (obrigatorias.includes(tipo)) falha(tipo, `não achei a planilha na pasta nem nas subpastas (o nome do arquivo precisa ter "${NOME_ESPERADO[tipo]}")`);
      else tipos[tipo].fora = 'não está na pasta: fica de fora';
      continue;
    }
    if (OBRIGATORIAS.includes(tipo) && arq.iguais?.length) falha(tipo, `tem mais de uma no mesmo lugar (${[arq.nome, ...arq.iguais.map(nomeDoCaminho)].join(' e ')}): deixe só uma e mova a outra para fora da pasta`);
    if (arq.aberto) {
      falha(tipo, 'está aberta no Excel: feche o arquivo e aperte de novo. Se o Excel já estiver fechado, ficou um arquivo escondido "~$" com o nome dela na pasta: apague esse arquivo pequeno (nunca a planilha)');
      continue;
    }
    try {
      bytes[tipo] = await lerBytes(arq.handle);
    } catch {
      falha(tipo, 'não consegui abrir o arquivo (se estiver só na nuvem do OneDrive, clique com o botão direito nele e escolha "Sempre manter neste dispositivo")');
    }
  }
  if (problemas.length) return fim('conferiu');

  // 2) traz para o app o que mudou nas planilhas desde a última vez que o app
  // leu ou gravou cada uma (a planilha manda)
  const calcAntes = obterCalc();
  let importou = false;
  for (const tipo of Object.keys(bytes)) {
    const arq = achados[tipo];
    const m = (novaMeta[arq.caminho] = { ...(novaMeta[arq.caminho] || {}) });
    // a Gestão Visual é relida uma vez quando o app ainda não sabe o que gravou
    // nela, e quando a base guardada é de antes da coluna K valer
    const conferir = tipo === 'gestao' && (!Array.isArray(m.gravados) || (calcAntes.estado.base?.formato || 0) < 2);
    if (arq.modificado === m.lido || arq.modificado === m.escrito) {
      if (!conferir) continue;
    }
    try {
      const texto = await importar(tipo, bytes[tipo], calcAntes, acoes, arq.nome, m);
      if (texto) {
        tipos[tipo].importou = texto;
        importou = true;
      }
      // primeira vez sem a lista do que o app gravou: vale o lançado antes da última gravação
      if (tipo === 'gestao' && !Array.isArray(m.gravados)) m.gravados = [...lancamentosJaGravados(calcAntes, m)];
      m.lido = arq.modificado;
    } catch (err) {
      console.error(err);
      falha(tipo, erroDeLeitura(err, 'não consegui ler o que tem nela: confira se é a planilha certa'));
    }
  }
  if (achados.gestao && novaMeta[achados.gestao.caminho]?.voltou) falha('gestao', 'parece uma versão antiga: sumiram de uma vez datas que o app tinha gravado. Escolha no aviso amarelo o que fazer');
  // o banco leva um instante para devolver o que acabou de ser importado
  if (importou) await esperar(calcAntes);
  if (problemas.length) return fim('leu');

  // 3) prepara todas em memória
  const calc = obterCalc();
  const plano = [];
  for (const tipo of Object.keys(bytes)) {
    const arq = achados[tipo];
    const t = tipos[tipo];
    try {
      const opcoes = await opcoesDeGravacao(tipo, calc, acoes);
      if (!opcoes) {
        t.emDia = true;
        continue;
      }
      opcoes.agora = agora;
      // andaime: a coluna K só recebe o que a planilha ainda não tem
      if (tipo === 'gestao') opcoes.jaNaPlanilha = lancamentosJaGravados(calc, novaMeta[arq.caminho]);
      const r = preencher(tipo, bytes[tipo], calc, opcoes);
      if (r?.conflitos?.length) t.avisos.push(...r.conflitos);
      if (!r?.bytes) t.emDia = true;
      if (r) plano.push({ tipo, arq, original: bytes[tipo], r });
    } catch (err) {
      console.error(err);
      falha(tipo, erroDeLeitura(err, 'não consegui preencher a planilha: confira se é a planilha certa'));
    }
  }
  if (problemas.length) return fim('leu');

  // 4) backup de todas as que vão mudar, antes de gravar qualquer uma
  for (const p of plano) {
    if (!p.r.bytes) continue;
    try {
      await guardarBackup(p.arq, p.original, agora, backup?.dir || null, { pausa });
    } catch (err) {
      falha(p.tipo, motivoCurto(err, 'guardar a cópia de segurança antes de gravar'));
      break; // uma cópia que falha já impede todas; a próxima falharia pelo mesmo motivo
    }
  }
  if (problemas.length) return fim('leu');

  // 5) grava uma a uma e relê cada arquivo
  for (const p of plano) {
    const t = tipos[p.tipo];
    const m = novaMeta[p.arq.caminho];
    if (p.r.bytes) {
      try {
        await escrever(p.arq.handle, p.r.bytes, { pausa });
      } catch (err) {
        falha(p.tipo, motivoCurto(err));
        continue;
      }
      if (!(await ficouIgual(p.arq.handle, p.r.bytes).catch(() => false))) {
        falha(p.tipo, 'gravei, mas ao reler o arquivo ele não estava com o que o app escreveu (o Excel ou o OneDrive mexeu nele na mesma hora): feche a planilha no Excel e aperte de novo');
        continue;
      }
      const f = await p.arq.handle.getFile();
      m.escrito = f.lastModified;
      m.lido = f.lastModified;
      m.gravadoEm = agora.getTime();
      // o que estava na Gestão Visual nesta gravação: depois, célula vazia de
      // um destes lançamentos quer dizer que alguém apagou à mão
      if (p.tipo === 'gestao') m.gravados = calc.validos.map((l) => l.id);
      t.gravou = p.r.texto;
      gravados.push({ tipo: p.tipo, nome: p.arq.nome, caminho: p.arq.caminho, escrito: m.escrito, handle: p.arq.handle });
    }
    try {
      await registrarGravacao(p.r, calc, acoes);
    } catch (err) {
      console.error(err);
      t.avisos.push('não consegui anotar no app o que foi para a planilha: aperte o botão de novo');
    }
  }
  for (const tipo of Object.keys(bytes)) {
    const m = novaMeta[achados[tipo].caminho];
    if (!tipos[tipo].problema) m.assinatura = assinatura(tipo, calc);
  }
  return fim('gravou');
}

/**
 * O que o app tem e ainda não foi para cada planilha, para a tela avisar
 * antes do botão: { gestao: 'texto', rdo: 'texto', ... }.
 */
export function pendencias(calc, meta = {}, achados = {}) {
  const saida = {};
  const qtd = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  for (const tipo of AUTOMATICAS) {
    const arq = achados[tipo];
    if (!arq) continue;
    const m = meta[arq.caminho] || {};
    if (tipo === 'gestao') {
      if (!Array.isArray(m.gravados)) continue;
      const ja = new Set(m.gravados);
      const n = calc.validos.filter((l) => !ja.has(l.id)).length;
      if (n) saida.gestao = `${qtd(n, 'lançamento ainda não foi', 'lançamentos ainda não foram')} para ela`;
    } else if (tipo === 'rdo') {
      const n = rdosParaGravar(calc).length;
      if (n) saida.rdo = `${qtd(n, 'RDO fechado ainda não foi', 'RDOs fechados ainda não foram')} para ela`;
    } else if (tipo === 'checklist') {
      const n = checklistsParaGravar(calc).length;
      if (n) saida.checklist = `${qtd(n, 'checklist aprovado ainda não foi', 'checklists aprovados ainda não foram')} para ela`;
    } else if (m.assinatura && m.assinatura !== assinatura(tipo, calc)) {
      saida[tipo] = 'o realizado mudou desde a última gravação';
    }
  }
  return saida;
}
