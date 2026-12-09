// A pasta primarias no PC do planejador (Chrome ou Edge): escolhida uma vez,
// fica guardada neste aparelho. Com o painel aberto, a cada minuto o app olha
// as planilhas: o que mudou nelas vem para o app e o que mudou no app vai
// para elas (no máximo a cada 10 minutos por arquivo, ou na hora pelo botão).
import { lerValor, guardarValor } from './modelos.js';
import { salvarBase, salvarConfig, substituirConfig, lerFotos } from './banco.js';
import { fotoParaPlanilha } from './fotos.js';
import { TIPOS_PASTA } from './tiposPasta.js';

// a leitura das planilhas (e o fflate) só carrega quando a pasta é usada
const sincronia = () => import('./sincronia.js');

const CHAVE_PASTA = 'pasta-primarias';
const CHAVE_META = 'pasta-meta';
const CHAVE_BACKUP = 'pasta-backups';
const A_CADA = 60 * 1000;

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
  relatorio: {},
  ultima: null,
  rodando: false,
  erro: null,
  // pasta dos backups (fora da pasta das planilhas), escolhida pelo planejador
  pastaBackup: null,
  permissaoBackup: 'nenhuma',
  erroBackup: null
};
let meta = {};
let obterCalc = null;
let relogio = null;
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

/** O que a sincronização precisa saber da pasta dos backups (null: _backup_app). */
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
  }
  await verPermissaoBackup();
  if (estado.pasta && (await verPermissao()) === 'granted') ligar();
  avisar();
}

function ligar() {
  if (relogio) return;
  relogio = setInterval(() => sincronizar(), A_CADA);
  document.addEventListener('visibilitychange', aoVoltar);
  setTimeout(() => sincronizar(), 1500);
}
const aoVoltar = () => document.visibilityState === 'visible' && sincronizar();

export async function escolherPasta() {
  if (!pastaSuportada()) return;
  try {
    const pasta = await window.showDirectoryPicker({ id: 'primarias', mode: 'readwrite' });
    estado.pasta = pasta;
    estado.relatorio = {};
    meta = {};
    await guardarValor(CHAVE_PASTA, pasta);
    await guardarValor(CHAVE_META, meta);
    await verPermissao(true);
    estado.erro = null;
    avisar();
    if (estado.permissao === 'granted') {
      ligar();
      await sincronizar({ forcar: true });
    }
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
      ligar();
      await sincronizar();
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
    avisar();
    await sincronizar();
  } catch (err) {
    if (err?.name !== 'AbortError') estado.erroBackup = motivoAoEscolher(err);
    avisar();
  }
}

/** Depois de recarregar a página, a pasta dos backups também precisa de um clique. */
export async function liberarPastaBackup() {
  try {
    if ((await verPermissaoBackup(true)) === 'granted') {
      estado.erroBackup = null;
      await sincronizar();
    } else estado.erroBackup = 'O navegador não liberou a pasta dos backups. Clique de novo e escolha "Permitir" (ou "Editar arquivos").';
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
  clearInterval(relogio);
  relogio = null;
  document.removeEventListener('visibilitychange', aoVoltar);
  Object.assign(estado, { pasta: null, permissao: 'nenhuma', achados: {}, relatorio: {}, ultima: null, erro: null });
  meta = {};
  await guardarValor(CHAVE_PASTA, null);
  await guardarValor(CHAVE_META, {});
  avisar();
}

export async function sincronizar({ forcar = false } = {}) {
  if (!estado.pasta || estado.permissao !== 'granted' || estado.rodando || !obterCalc?.()) return null;
  estado.rodando = true;
  avisar();
  try {
    const { sincronizarPasta } = await sincronia();
    await verPermissaoBackup();
    const r = await sincronizarPasta(estado.pasta, obterCalc, acoes, meta, { forcar, backup: destinoBackup() });
    meta = r.meta;
    await guardarValor(CHAVE_META, meta);
    estado.achados = r.achados;
    estado.relatorio = forcar ? r.relatorio : mesclar(estado.relatorio, r.relatorio);
    estado.ultima = Date.now();
    estado.erro = null;
    return r;
  } catch (err) {
    console.error(err);
    if (err?.name === 'NotAllowedError') {
      estado.permissao = 'prompt';
      estado.erro = 'O navegador pediu a permissão da pasta de novo.';
    } else if (err?.name === 'NotFoundError') {
      estado.erro = 'A pasta não foi encontrada. Ela foi movida ou renomeada? Escolha de novo.';
    } else {
      estado.erro = 'Não consegui ler a pasta agora. Tento de novo em um minuto.';
    }
    return null;
  } finally {
    estado.rodando = false;
    avisar();
  }
}

/** O que aconteceu fica na tela até a próxima novidade do mesmo arquivo. */
function mesclar(antes, agora) {
  const saida = {};
  for (const [tipo, r] of Object.entries(agora)) {
    const a = antes[tipo];
    const novidade = r.importou || r.gravou || r.erro || r.aviso;
    saida[tipo] = novidade || !a || a.caminho !== r.caminho ? { ...r, quando: Date.now() } : { ...a, aberto: r.aberto, aguardando: r.aguardando };
  }
  return saida;
}

/** Arquivo da pasta para o tipo, se a pasta está pronta para gravar. */
export function arquivoNaPasta(tipo) {
  return estado.permissao === 'granted' ? estado.achados[tipo] || null : null;
}

/** Fotos de um forno, já no tamanho da planilha de checklist. */
async function fotosDoChecklist(fid) {
  const fotos = await lerFotos(fid);
  const saida = {};
  for (const [slot, f] of Object.entries(fotos || {})) if (f?.imagem) saida[slot] = await fotoParaPlanilha(f.imagem);
  return saida;
}

/** O que a sincronização usa do banco. */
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

/** Uma rodada em andamento grava a lista dela por cima: espera terminar antes de mexer. */
async function esperarRodada(limite = 60000) {
  for (let t = 0; t < limite && estado.rodando; t += 200) await new Promise((ok) => setTimeout(ok, 200));
}

/** Espera o cálculo do app mostrar a mudança que acabou de ir para o banco. */
async function esperarCalc(pronto, limite = 5000) {
  for (let t = 0; t < limite && !pronto(obterCalc?.()); t += 200) await new Promise((ok) => setTimeout(ok, 200));
}

/**
 * Decisão sobre a versão antiga: 'regravar' devolve à planilha as datas que
 * sumiram (e o que foi lançado depois); 'apaguei' confirma que foram apagadas
 * à mão, e esses lançamentos deixam de contar.
 */
export async function decidirPlanilhaVoltou(escolha) {
  await esperarRodada();
  const v = planilhaQueVoltou();
  if (!v) return;
  const m = meta[v.caminho];
  if (escolha === 'regravar') {
    // o arquivo não tem o que sumiu: tudo isso volta para ele
    m.gravados = v.gravados;
    delete m.assinatura;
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
  await sincronizar({ forcar: escolha === 'regravar' });
}

/**
 * Datas desfeitas pela planilha que voltaram a contar (tela Configuração):
 * saem da lista do que já está na Gestão Visual, para a próxima leitura não
 * desfazer de novo antes de o app regravar, e a pasta grava em seguida.
 */
export async function regravarDesfeitas(ids, pronto) {
  const tirar = new Set(ids);
  await esperarRodada();
  for (const m of Object.values(meta)) if (Array.isArray(m.gravados)) m.gravados = m.gravados.filter((id) => !tirar.has(id));
  await guardarValor(CHAVE_META, meta);
  if (!estado.pasta || estado.permissao !== 'granted') return false;
  await esperarCalc(pronto);
  await sincronizar();
  return true;
}

/** Grava um tipo na pasta agora (botões da tela). Devolve o resultado ou lança erro com o motivo. */
export async function gravarNaPasta(tipo, calc, opcoes = {}) {
  if (estado.permissao !== 'granted') throw new Error('Reconecte a pasta primarias antes.');
  // relê a pasta para pegar o arquivo atual (e ver se está aberto no Excel)
  const { acharPlanilhas, gravarTipo, registrarGravacao, opcoesDeGravacao } = await sincronia();
  estado.achados = await acharPlanilhas(estado.pasta);
  const arq = estado.achados[tipo];
  if (!arq) throw new Error(`Não achei a planilha ${TIPOS_PASTA[tipo].nome} na pasta.`);
  if (tipo === 'checklist' && !opcoes.checklists) {
    const o = await opcoesDeGravacao(tipo, calc, acoes);
    if (!o) return { bytes: null, texto: '', arquivo: arq.nome };
    opcoes = o;
  }
  await verPermissaoBackup();
  const r = await gravarTipo(arq, calc, opcoes, new Date(), destinoBackup());
  await registrarGravacao(r, calc, acoes);
  if (r?.bytes) {
    meta[arq.caminho] = { ...(meta[arq.caminho] || {}), escrito: r.modificado, gravadoEm: Date.now(), ...(r.gravados ? { gravados: r.gravados } : {}) };
    // gravar a Gestão Visual pelo botão é o mesmo que escolher "regravar"
    delete meta[arq.caminho].voltou;
    await guardarValor(CHAVE_META, meta);
    estado.relatorio = { ...estado.relatorio, [tipo]: { arquivo: arq.nome, caminho: arq.caminho, gravou: r.texto, quando: Date.now() } };
    avisar();
  }
  return { ...r, arquivo: arq.nome };
}
