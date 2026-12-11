// A pasta primarias no PC do planejador (Chrome ou Edge): escolhida uma vez,
// fica guardada neste aparelho. O app não lê nem grava as planilhas sozinho:
// tudo acontece quando o planejador aperta "Atualizar planilhas" (página
// Documentos). Aí ele confere todas, traz o que mudou no Excel, guarda os
// backups e grava em todas; se uma não estiver ok, não grava em nenhuma.
// Fora do botão, o app só olha a lista de arquivos (quais achou e se estão
// abertos no Excel), sem abrir nenhum.
import { lerValor, guardarValor } from './modelos.js';
import { salvarBase, salvarConfig, substituirConfig, lerFotos } from './banco.js';
import { fotoParaPlanilha } from './fotos.js';

// a leitura das planilhas (e o fflate) só carrega quando a pasta é usada
let modulo = null;
const sincronia = async () => (modulo ||= await import('./sincronia.js'));

const CHAVE_PASTA = 'pasta-primarias';
const CHAVE_META = 'pasta-meta';
const CHAVE_BACKUP = 'pasta-backups';
// depois de gravar, o app olha de novo se alguém salvou por cima (Excel aberto em outro lugar)
const VIGIAR_EM = [30 * 1000, 2 * 60 * 1000];

/**
 * Na versão de teste (demonstração) a pasta fica desligada: os dados de
 * exemplo não podem ir para as planilhas de verdade. VITE_PASTA_DEMO=1 liga
 * de novo, só para os testes daqui.
 */
export const pastaDesligada = import.meta.env.VITE_DEMO === '1' && import.meta.env.VITE_PASTA_DEMO !== '1';
export const pastaSuportada = () => !pastaDesligada && typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

const estado = {
  carregada: false,
  pasta: null, // FileSystemDirectoryHandle
  permissao: 'nenhuma', // nenhuma | prompt | granted | denied
  achados: {},
  rodando: false, // o botão está trabalhando
  erro: null,
  // o que o último aperto do botão fez: { etapa, ok, tipos, problemas, quando }
  resultado: null,
  // planilhas que mudaram logo depois da gravação (alguém salvou por cima)
  mexidas: [],
  // pasta dos backups (fora da pasta das planilhas), escolhida pelo planejador
  pastaBackup: null,
  permissaoBackup: 'nenhuma',
  erroBackup: null
};
let meta = {};
let obterCalc = null;
let vigias = [];
const ouvintes = new Set();

export const estadoPasta = () => estado;
export function aoMudarPasta(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}
const avisar = () => ouvintes.forEach((fn) => fn(estado));

async function verPermissaoBackup(pedir = false) {
  if (!estado.pastaBackup) return (estado.permissaoBackup = 'nenhuma');
  const opcoes = { mode: 'readwrite' };
  let p = await estado.pastaBackup.queryPermission?.(opcoes);
  if (p !== 'granted' && pedir) p = await estado.pastaBackup.requestPermission?.(opcoes).catch(() => p);
  estado.permissaoBackup = p || 'prompt';
  return estado.permissaoBackup;
}

/** O que o botão precisa saber da pasta dos backups (null: _backup_app). */
const destinoBackup = () => (estado.pastaBackup ? { dir: estado.pastaBackup, pronto: estado.permissaoBackup === 'granted' } : null);

async function verPermissao(pedir = false) {
  if (!estado.pasta) return (estado.permissao = 'nenhuma');
  const opcoes = { mode: 'readwrite' };
  let p = await estado.pasta.queryPermission?.(opcoes);
  if (p !== 'granted' && pedir) p = await estado.pasta.requestPermission?.(opcoes);
  estado.permissao = p || 'prompt';
  return estado.permissao;
}

/** Chamado pelo painel do planejador ao abrir. */
export async function iniciarPasta(calcAtual) {
  obterCalc = calcAtual;
  if (!pastaSuportada()) return;
  if (!estado.carregada) {
    estado.pasta = await lerValor(CHAVE_PASTA);
    estado.pastaBackup = (await lerValor(CHAVE_BACKUP)) || null;
    meta = (await lerValor(CHAVE_META)) || {};
    estado.carregada = true;
    document.addEventListener('visibilitychange', aoVoltar);
  }
  await verPermissaoBackup();
  if (estado.pasta && (await verPermissao()) === 'granted') await olharPasta();
  avisar();
}
// ao voltar para o painel: a permissão das pastas pode ter caído enquanto a aba estava escondida
const aoVoltar = async () => {
  if (document.visibilityState !== 'visible' || estado.rodando) return;
  await verPermissaoBackup().catch(() => {});
  if (estado.pasta && estado.permissao === 'granted') await olharPasta();
  else avisar();
};

/**
 * Só a lista de arquivos (quais planilhas achou, se estão abertas no Excel),
 * para a tela mostrar antes do botão. Não abre nenhuma planilha.
 */
export async function olharPasta() {
  if (!estado.pasta || estado.permissao !== 'granted' || estado.rodando) return;
  try {
    const { acharPlanilhas } = await sincronia();
    estado.achados = await acharPlanilhas(estado.pasta);
    estado.erro = null;
  } catch (err) {
    erroDaPasta(err);
  }
  avisar();
}

function erroDaPasta(err) {
  console.error(err);
  if (err?.name === 'NotAllowedError') {
    estado.permissao = 'prompt';
    estado.erro = 'O navegador pediu a permissão da pasta de novo.';
  } else if (err?.name === 'NotFoundError') {
    estado.erro = 'A pasta não foi encontrada. Ela foi movida ou renomeada? Escolha de novo.';
  } else {
    estado.erro = 'Não consegui ler a pasta agora. Tente de novo em instantes.';
  }
}

export async function escolherPasta() {
  if (!pastaSuportada()) return;
  try {
    const pasta = await window.showDirectoryPicker({ id: 'primarias', mode: 'readwrite' });
    pararVigias();
    estado.pasta = pasta;
    estado.resultado = null;
    estado.mexidas = [];
    meta = {};
    await guardarValor(CHAVE_PASTA, pasta);
    await guardarValor(CHAVE_META, meta);
    await verPermissao(true);
    estado.erro = null;
    avisar();
    if (estado.permissao === 'granted') await olharPasta();
  } catch (err) {
    estado.erro = motivoAoEscolher(err);
    avisar();
  }
}

/** O que dizer quando o navegador não entrega a pasta. */
function motivoAoEscolher(err) {
  const n = err?.name || '';
  if (n === 'AbortError') return 'A pasta não foi conectada. Se o navegador disse que a pasta "contém arquivos do sistema", escolha a pasta "3º Contrato" em si, e não uma pasta acima dela (como Documentos ou OneDrive). Se você só fechou a janela, é só clicar de novo.';
  if (n === 'NotAllowedError') return 'O navegador não deu permissão para mexer nos arquivos. Clique em "Escolher a pasta" de novo e, quando ele perguntar, escolha "Ver arquivos" e depois "Salvar alterações" (ou "Editar arquivos").';
  if (n === 'SecurityError') return 'O navegador deste computador bloqueou o acesso a pastas. Em computador da empresa isso costuma ser uma regra do TI: peça para liberar o acesso a arquivos para reframax-primarias.netlify.app. Enquanto isso, use "Baixar preenchida" em cada planilha.';
  if (n === 'TypeError') return 'Este navegador não conecta pastas. Use o Chrome ou o Edge do computador.';
  return `Não consegui abrir a pasta (${n || 'erro desconhecido'}). Tente de novo; se continuar, me mande um print deste aviso.`;
}

/** Depois de recarregar a página o navegador pede de novo: precisa de um clique. */
export async function reconectarPasta() {
  try {
    if ((await verPermissao(true)) === 'granted') {
      estado.erro = null;
      // a dos backups também; se o navegador não perguntar junto, aparece o botão dela
      if (estado.pastaBackup && estado.permissaoBackup !== 'granted') await verPermissaoBackup(true).catch(() => {});
      await olharPasta();
    } else estado.erro = 'O navegador não liberou a pasta. Clique em "Reconectar a pasta" e escolha "Permitir" (ou "Editar arquivos").';
  } catch (err) {
    estado.erro = motivoAoEscolher(err);
  }
  avisar();
}

/**
 * Pasta dos backups: fora da pasta das planilhas (no caso, "Backup App
 * Primarias", na pasta do planejador). Uma pasta por dia, com o nome
 * original de cada planilha.
 */
export async function escolherPastaBackup() {
  if (!pastaSuportada()) return;
  try {
    const pasta = await window.showDirectoryPicker({ id: 'primarias-backups', mode: 'readwrite' });
    if (estado.pasta && ((await estado.pasta.isSameEntry?.(pasta)) || (await estado.pasta.resolve?.(pasta)))) {
      estado.erroBackup = `Escolha uma pasta fora de "${estado.pasta.name}", para as cópias não se misturarem com as planilhas.`;
      avisar();
      return;
    }
    estado.pastaBackup = pasta;
    estado.erroBackup = null;
    await guardarValor(CHAVE_BACKUP, pasta);
    await verPermissaoBackup(true);
  } catch (err) {
    if (err?.name !== 'AbortError') estado.erroBackup = motivoAoEscolher(err);
  }
  avisar();
}

/** Depois de recarregar a página, a pasta dos backups também precisa de um clique. */
export async function liberarPastaBackup() {
  try {
    if ((await verPermissaoBackup(true)) === 'granted') estado.erroBackup = null;
    else estado.erroBackup = 'O navegador não liberou a pasta dos backups. Clique de novo e escolha "Permitir" (ou "Editar arquivos").';
  } catch (err) {
    estado.erroBackup = motivoAoEscolher(err);
  }
  avisar();
}

/** Volta a guardar as cópias em _backup_app, ao lado de cada planilha. */
export async function esquecerPastaBackup() {
  Object.assign(estado, { pastaBackup: null, permissaoBackup: 'nenhuma', erroBackup: null });
  await guardarValor(CHAVE_BACKUP, null);
  avisar();
}

export async function esquecerPasta() {
  pararVigias();
  Object.assign(estado, { pasta: null, permissao: 'nenhuma', achados: {}, resultado: null, mexidas: [], erro: null });
  meta = {};
  await guardarValor(CHAVE_PASTA, null);
  await guardarValor(CHAVE_META, {});
  avisar();
}

/** Espera o cálculo do app mostrar a mudança que acabou de ir para o banco. */
async function esperarCalc(pronto, limite = 5000) {
  for (let t = 0; t < limite && !pronto(obterCalc?.()); t += 200) await new Promise((ok) => setTimeout(ok, 200));
}

/**
 * O botão "Atualizar planilhas". Pede no mesmo clique as permissões que
 * faltarem (pasta e pasta dos backups), confere todas as planilhas e só grava
 * se todas estiverem ok. Devolve o resultado (também em estado.resultado).
 */
export async function atualizarPlanilhas() {
  if (estado.rodando || !estado.pasta || !obterCalc?.()) return null;
  estado.rodando = true;
  avisar();
  try {
    // o navegador só pergunta dentro do clique: primeiro as permissões
    if (estado.permissao !== 'granted' && (await verPermissao(true)) !== 'granted') {
      estado.erro = 'O navegador não liberou a pasta. Aperte de novo e escolha "Permitir" (ou "Editar arquivos").';
      return null;
    }
    estado.erro = null;
    if (estado.pastaBackup) await verPermissaoBackup(true);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      estado.resultado = { etapa: 'conferiu', ok: false, tipos: {}, problemas: [{ tipo: null, texto: 'Sem internet: o app precisa do banco para conferir as planilhas. Aperte de novo quando a internet voltar.' }], quando: Date.now() };
      return estado.resultado;
    }
    pararVigias();
    const { atualizarPasta } = await sincronia();
    const r = await atualizarPasta(estado.pasta, obterCalc, acoes, meta, {
      backup: destinoBackup(),
      // espera o cálculo do app refazer as contas com o que veio das planilhas
      esperar: async (antes) => {
        await new Promise((ok) => setTimeout(ok, 400));
        await esperarCalc((c) => c && c !== antes);
      }
    });
    meta = r.meta;
    await guardarValor(CHAVE_META, meta);
    estado.achados = r.achados;
    estado.resultado = { etapa: r.etapa, ok: r.ok, tipos: r.tipos, problemas: r.problemas, quando: r.quando };
    estado.mexidas = [];
    vigiar(r.gravados);
    return estado.resultado;
  } catch (err) {
    erroDaPasta(err);
    return null;
  } finally {
    estado.rodando = false;
    avisar();
  }
}

/**
 * Depois de gravar, olha de novo cada arquivo: se mudou sem ser pelo app, o
 * Excel (aberto em outro computador ou no Excel online) ou o OneDrive pode
 * ter salvo uma versão por cima. Só avisa; não grava nada.
 */
function vigiar(gravados = []) {
  pararVigias();
  if (!gravados.length) return;
  vigias = VIGIAR_EM.map((ms) => setTimeout(async () => {
    const mexidas = [];
    for (const g of gravados) {
      try {
        const f = await g.handle.getFile();
        if (f.lastModified !== g.escrito) mexidas.push(g.nome);
      } catch {
        /* sumiu ou em uso: o próximo aperto do botão mostra */
      }
    }
    if (mexidas.join('|') !== estado.mexidas.join('|')) {
      estado.mexidas = mexidas;
      avisar();
    }
  }, ms));
}
function pararVigias() {
  vigias.forEach(clearTimeout);
  vigias = [];
}

/** Arquivo da pasta para o tipo, se a pasta está pronta para gravar. */
export function arquivoNaPasta(tipo) {
  return estado.permissao === 'granted' ? estado.achados[tipo] || null : null;
}

/** O que o app tem e ainda não foi para cada planilha ({} sem a pasta ou antes de carregar). */
export function pendenciasDaPasta() {
  const calc = obterCalc?.();
  if (!modulo || !calc || estado.permissao !== 'granted') return {};
  return modulo.pendencias(calc, meta, estado.achados);
}

/** Hora da última vez que o botão gravou as planilhas (pela Gestão Visual). */
export function ultimaAtualizacao() {
  const caminho = estado.achados?.gestao?.caminho;
  return (caminho && meta[caminho]?.gravadoEm) || null;
}

/** Fotos de um forno, já no tamanho da planilha de checklist. */
async function fotosDoChecklist(fid) {
  const fotos = await lerFotos(fid);
  const saida = {};
  for (const [slot, f] of Object.entries(fotos || {})) if (f?.imagem) saida[slot] = await fotoParaPlanilha(f.imagem);
  return saida;
}

/** O que a pasta usa do banco. */
const acoes = { salvarBase, salvarConfig, substituirConfig, fotosDoChecklist };

/**
 * A Gestão Visual da pasta voltou para uma versão antiga e espera a decisão
 * do planejador: { caminho, n, novas, ... } ou null.
 */
export function planilhaQueVoltou() {
  const caminho = estado.achados?.gestao?.caminho;
  const v = caminho && meta[caminho]?.voltou;
  return v ? { caminho, ...v } : null;
}

/**
 * Decisão sobre a versão antiga: 'regravar' devolve à planilha as datas que
 * sumiram (e o que foi lançado depois); 'apaguei' confirma que foram apagadas
 * à mão, e esses lançamentos deixam de contar. Em seguida o botão roda de novo.
 */
export async function decidirPlanilhaVoltou(escolha) {
  if (estado.rodando) return;
  const v = planilhaQueVoltou();
  if (!v) return;
  const m = meta[v.caminho];
  if (escolha === 'regravar') {
    // o arquivo não tem o que sumiu: tudo isso volta para ele
    m.gravados = v.gravados;
  } else {
    const { juntarApagadas } = await sincronia();
    const mudancas = juntarApagadas(obterCalc().estado.config, v.novas);
    salvarConfig(mudancas);
    const chaves = Object.keys(mudancas.apagadasQuando);
    await esperarCalc((c) => chaves.every((k) => c?.estado.config?.apagadasQuando?.[k]));
  }
  delete m.voltou;
  await guardarValor(CHAVE_META, meta);
  avisar();
  await atualizarPlanilhas();
}

/**
 * Datas desfeitas pela planilha que voltaram a contar (tela Configuração):
 * saem da lista do que já está na Gestão Visual, para a próxima leitura não
 * desfazer de novo, e vão para a planilha no próximo aperto do botão.
 * Devolve true se a pasta está conectada neste computador.
 */
export async function regravarDesfeitas(ids) {
  const tirar = new Set(ids);
  for (const m of Object.values(meta)) if (Array.isArray(m.gravados)) m.gravados = m.gravados.filter((id) => !tirar.has(id));
  await guardarValor(CHAVE_META, meta);
  avisar();
  return Boolean(estado.pasta);
}

/**
 * Grava o resumo da medição (botão do cartão dele, com o BM escolhido). As
 * outras planilhas vão só pelo botão "Atualizar planilhas".
 */
export async function gravarResumoNaPasta(calc, opcoes = {}) {
  if (estado.rodando) throw new Error('Espere o botão "Atualizar planilhas" terminar.');
  if (estado.permissao !== 'granted') throw new Error('Reconecte a pasta primarias antes.');
  const { acharPlanilhas, gravarTipo } = await sincronia();
  estado.achados = await acharPlanilhas(estado.pasta);
  const arq = estado.achados.resumo;
  if (!arq) throw new Error('Não achei a planilha do resumo da medição na pasta.');
  await verPermissaoBackup(true);
  const r = await gravarTipo(arq, calc, opcoes, new Date(), destinoBackup());
  avisar();
  return { ...r, arquivo: arq.nome };
}
