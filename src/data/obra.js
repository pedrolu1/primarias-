// Estrutura da obra e cadastros fixos, tirados das planilhas de controle
// (Gestão Visual, RDO PLAN-RFX-002, Curva S e Resumo da medição).

export const CLIENTE = 'Complexo Siderúrgico Ternium Brasil';
export const SERVICO = 'Substituição das Válvulas Primárias dos Fornos das Baterias da Coqueria da Ternium';
export const CODIGO_RDO = 'PLAN-RFX-002-R0';

// Cada bateria tem 8 blocos de 18 fornos; cada forno tem 6 primárias,
// 3 no lado máquina (P01 a P03) e 3 no lado coque (P04 a P06).
export const BATERIAS = ['A', 'B', 'C'];
export const BLOCOS_POR_BATERIA = 8;
export const FORNOS_POR_BLOCO = 18;
export const LADOS = [
  { id: 'LM', nome: 'Lado máquina', prims: [1, 2, 3] },
  { id: 'LC', nome: 'Lado coque', prims: [4, 5, 6] }
];

// Contratos: cada um cobre uma bateria inteira (144 fornos, 864 primárias).
export const CONTRATOS = [
  { id: 'c1', nome: '1º contrato', bateria: 'A', ativo: false },
  { id: 'c2', nome: '2º contrato', bateria: 'C', ativo: false },
  { id: 'c3', nome: '3º contrato', bateria: 'B', ativo: true, inicio: '2026-06-16' }
];
export const contratoAtivo = () => CONTRATOS.find((c) => c.ativo);

// Meta de revestimento: fornos concluídos por boletim de medição (dia 16 ao dia 15).

// As etapas, na ordem do serviço. Andaime é lançado por lado do forno
// (cabeceira); o resto, por primária. A desmontagem do andaime fecha o
// serviço no lado, mas não muda a cor do mapa (o forno já está revestido).
// Cores validadas para daltonismo no fundo escuro; cada quadradinho do mapa
// também leva o número da etapa.
export const ETAPAS = [
  { id: 'andaime', nome: 'Montagem de andaime', curto: 'Montagem de andaime', rdo: 'MONTAGEM DE ANDAIME', nivel: 'cabeceira', cor: '#3987e5' },
  { id: 'demolicao', nome: 'Demolição de manilhas', curto: 'Demolição', rdo: 'DEMOLIÇÃO DE MANILHAS', nivel: 'primaria', cor: '#d95926' },
  { id: 'assentamento', nome: 'Assentamento / concretagem de manilhas', curto: 'Assentamento', rdo: 'ASSENTAMENTO DE MANILHAS', nivel: 'primaria', cor: '#9085e9' },
  { id: 'injetbar', nome: 'Revestimento com Injetbar', curto: 'Injetbar', rdo: 'APLICAÇÃO DE INJETBAR', nivel: 'primaria', cor: '#d55181' },
  { id: 'massa1200', nome: 'Revestimento com massa 1200', curto: 'Massa 1200', rdo: 'APLICAÇÃO DE MASSA 1200', nivel: 'primaria', cor: '#1f9a3a' },
  { id: 'desmontagem', nome: 'Desmontagem de andaime', curto: 'Desmontagem de andaime', rdo: 'DESMONTAGEM DE ANDAIME', nivel: 'cabeceira', cor: '#7f8aa3', extra: true }
];
export const etapaPorId = Object.fromEntries(ETAPAS.map((e, i) => [e.id, { ...e, ordem: i }]));
/** Etapas que fazem a primária avançar no mapa (todas menos a desmontagem). */
export const ETAPAS_MAPA = ETAPAS.filter((e) => !e.extra);
/** Nome curto no meio de uma frase: "Lançar massa 1200", mas "Lançar Injetbar". */
export const noMeio = (e) => (/^[0-9A-Z]{2}|^Injetbar/.test(e.curto) ? e.curto : e.curto[0].toLowerCase() + e.curto.slice(1));
export const NIVEL_NOME = { primaria: 'por primária', cabeceira: 'por lado do forno', forno: 'por forno' };

// Consumo por primária (aba RASCUNHO do RDO) e a etapa em que é aplicado.
export const MATERIAIS = [
  { id: 'manilha', nome: 'Manilha refratária (monolítica)', unidade: 'PÇ', porPrimaria: 1, etapa: 'assentamento', chave: 'MANILHA' },
  { id: 'castfire', nome: 'Concreto isolante (Cast Fire I RC)', unidade: 'KG', porPrimaria: 50, etapa: 'assentamento', chave: 'CAST FIRE' },
  { id: 'didurit', nome: 'Concreto refratário denso (Didurit F55-5-BR)', unidade: 'KG', porPrimaria: 25, etapa: 'assentamento', chave: 'DIDURIT' },
  { id: 'injetbar', nome: 'Sílica líquida (Injetbar CK)', unidade: 'KG', porPrimaria: 30, etapa: 'injetbar', chave: 'INJETBAR' },
  { id: 'silplate', nome: 'Massa de fibra isolante (Silplate 1200 WR)', unidade: 'KG', porPrimaria: 100, etapa: 'massa1200', chave: 'SILPLATE' }
];

// Efetivo previsto do modelo de RDO (turno diurno).
export const EFETIVO_MODELO = {
  moi: [
    ['Coordenador de Produção', 1],
    ['Supervisor de Manutenção', 1],
    ['Técnico de Segurança do Trabalho', 1],
    ['Técnico de Planejamento', 1],
    ['Assistente Administrativo', 1],
    ['Almoxarife', 1]
  ],
  mod: [
    ['Líder de Manutenção', 3],
    ['Operador de Manutenção Refratária', 22],
    ['Montador de Andaimes', 6],
    ['Operador de Caminhão Munck', 1]
  ],
  equipamentos: [['Caminhão Munck', 1]]
};
export const HORARIO = [
  { dias: 'Seg. a qui.', horas: '09:00 às 16:00' },
  { dias: 'Sex.', horas: '09:00 às 13:00' }
];

// Motivos de desvio já usados na planilha de resumo (sem repetições).
export const MOTIVOS_DESVIO = [
  'Falta de material', 'Preparação e abastecimento', '5S obrigatório', 'Alteração de estratégia',
  'Equipe atendimento ao Alto Forno', 'Absenteísmo', 'Baixa produtividade', 'Manobra para medição',
  'Falha na logística', 'Calor extremo', 'Acidente de trabalho', 'Treinamentos operacionais',
  'Engrenando a produção', 'Tempo chuvoso', 'Segurança pública', 'Atraso Engevale',
  'Interferência de andaimes', 'Restrição de acesso (FTE)', 'Atraso refeitório / ônibus',
  'Descumprimento do planejamento', 'Sirene de emergência'
];
export const EMPRESAS_DESVIO = ['Reframax', 'Ternium', 'Não aplicável'];

// Registros do dia que vão para as observações do RDO.
// 5S (limpeza e organização): onde a equipe fez. "Laje entre blocos" pede o
// par de blocos; "Fornos", o bloco e os fornos.
export const LOCAIS_5S = [
  { id: 'intermediaria', nome: 'Intermediária' },
  { id: 'interligacao', nome: 'Interligação' },
  { id: 'laje', nome: 'Laje entre blocos' },
  { id: 'fornos', nome: 'Fornos' }
];

export const TIPOS_OCORRENCIA = [
  { id: '5s', nome: '5S (organização e limpeza)' },
  { id: 'sopragem', nome: 'Sopragem dos fornos' },
  { id: 'ocorrencia', nome: 'Ocorrência' },
  { id: 'material', nome: 'Material / abastecimento' },
  { id: 'seguranca', nome: 'Segurança' }
];

// Fotos do checklist de entrega, na ordem do formulário FOR.CEVP.001: em cada
// lado, as 3 válvulas primárias e a abóbada. `titulo` é o do formulário;
// `exemplo`, a foto de referência mostrada antes de tirar.
export const SLOTS_FOTO = [
  { id: 'LM-P01', lado: 'LM', nome: 'P01', titulo: 'VÁLVULA PRIMÁRIA Nº 01', desc: 'Válvula primária P01 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LM-P01.jpg' },
  { id: 'LM-P02', lado: 'LM', nome: 'P02', titulo: 'VÁLVULA PRIMÁRIA Nº 02', desc: 'Válvula primária P02 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LM-P02.jpg' },
  { id: 'LM-P03', lado: 'LM', nome: 'P03', titulo: 'VÁLVULA PRIMÁRIA Nº 03', desc: 'Válvula primária P03 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LM-P03.jpg' },
  { id: 'LM-abobada', lado: 'LM', nome: 'Abóbada', titulo: 'ABÓBADA (LADO LM)', desc: 'Abóbada do lado máquina revestida, como no exemplo', exemplo: 'exemplos/LM-abobada.jpg' },
  { id: 'LC-P04', lado: 'LC', nome: 'P04', titulo: 'VÁLVULA PRIMÁRIA Nº 04', desc: 'Válvula primária P04 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LC-P04.jpg' },
  { id: 'LC-P05', lado: 'LC', nome: 'P05', titulo: 'VÁLVULA PRIMÁRIA Nº 05', desc: 'Válvula primária P05 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LC-P05.jpg' },
  { id: 'LC-P06', lado: 'LC', nome: 'P06', titulo: 'VÁLVULA PRIMÁRIA Nº 06', desc: 'Válvula primária P06 pronta, enquadrada como no exemplo', exemplo: 'exemplos/LC-P06.jpg' },
  { id: 'LC-abobada', lado: 'LC', nome: 'Abóbada', titulo: 'ABÓBADA (LADO LC)', desc: 'Abóbada do lado coque revestida, como no exemplo', exemplo: 'exemplos/LC-abobada.jpg' }
];

// Formulário FOR.CEVP.001-R0 (checklist de entrega dos serviços das válvulas
// primárias): o cabeçalho fixo, os itens e a tabela de material ficam como no
// modelo da Reframax; o app preenche o número, o forno, as datas, o período
// de medição, a situação dos itens e as fotos.
export const CHECKLIST_MODELO = {
  codigo: 'FOR.CEVP.001-R0',
  elaboracao: '28/08/2025',
  projeto: 'SERVIÇO DE REFRATÁRIO DE SUBSTITUIÇÃO DAS VÁLVULAS PRIMÁRIAS NOS FORNOS DA COQUERIA TERNIUM BRASIL',
  centroCusto: '2071',
  po: '6700373531',
  desenho: 'CCP_02_C21_MDG_CSA_0020_004',
  revisao: '1',
  area: 'COQUERIA',
  tipoServico: 'SUBSTITUIÇÃO',
  tiposServico: ['REPARO', 'SUBSTITUIÇÃO', 'PRIMEIRA APLICAÇÃO']
};
export const SITUACOES_ITEM = ['OK', 'NC', 'N/A'];
export const ITENS_CHECKLIST = [
  { id: '1.0', titulo: 'Preparo da região de trabalho:', itens: [
    ['1.1', 'Inspeção visual da frente de serviço'],
    ['1.2', 'Conferência visual das cabeceiras da abóbada do forno'],
    ['1.3', 'Limpeza, isolamento e sinalização do local'],
    ['1.4', 'Montagem dos andaimes e/ou instalação da plataforma de acesso']
  ] },
  { id: '2.0', titulo: 'Demolição refratária:', itens: [
    ['2.1', 'Inserção de manta cerâmica (tufo) no canal das primárias para vedação'],
    ['2.2', 'Demolição / remoção do material isolante da abóbada superior'],
    ['2.3', 'Desmontagem do material refratário (tijolos e manilhas remanescentes)'],
    ['2.4', "Limpeza / descarte dos resíduos oriundos da demolição (5 S' s)"]
  ] },
  { id: '3.0', titulo: 'Instalação refratária:', itens: [
    ['3.1', 'Medições e nivelamento da base para instalação'],
    ['3.2', 'Instalação da manilha do novo modelo (monolítica)'],
    ['3.3', 'Aplicação de concreto refratário (DENSO) no entorno da peça monolítica para fixação'],
    ['3.4', 'Reassentar os tijolos remanescentes na abóbada do forno (se necessário)'],
    ['3.5', 'Remoção de manta cerâmica (tufo) no canal das primárias para desobstrução']
  ] },
  { id: '4.0', titulo: 'Revestimento refratário:', itens: [
    ['4.1', 'Limpeza / remoção do revestimento pré-existente na abóbada (se necessário)'],
    ['4.2', 'Reassentar os tijolos remanescentes soltos ou fora de nível na abóbada do forno'],
    ['4.3', 'Aplicação da sílica líquida (INJETBAR) nas trincas e juntas da abóbada'],
    ['4.4', 'Intervalo de tempo (24 h) para a cura da sílica líquida (INJETBAR)'],
    ['4.5', 'Aplicação da massa de fibra isolante (SILPLATE 1200) na abóbada (15 a 20 mm de espessura)'],
    ["4.6", "Limpeza / descarte dos resíduos e embalagens (5 S' s)"]
  ] }
];
// tabela de aplicação de material: valores do modelo, sem mudar por forno
export const MATERIAIS_CHECKLIST = [
  { desc: 'MANILHA REFRATÁRIA', espec: 'MONOLÍTICO', unid: 'PÇ', prev: 6, real: 6, validade: 'N/A' },
  { desc: 'CONCRETO ISOLANTE', espec: 'CAST FIRE I RC', unid: 'KG', prev: 300, real: 300, validade: '' },
  { desc: 'CONCRETO REFRATÁRIO DENSO', espec: 'DIDURIT F55-5-BR', unid: 'KG', prev: 150, real: 125, validade: '' },
  { desc: 'SÍLICA LÍQUIDA', espec: 'INJETBAR CK', unid: 'KG', prev: 180, real: 160, validade: '' },
  { desc: 'MASSA DE FIBRA ISOLANTE', espec: 'SILPLATE 1200 WR', unid: 'KG', prev: 600, real: 575, validade: '' }
];

// RDO: um por dia útil; a numeração continua a da planilha (ajustável em Configuração).
// Último RDO da planilha PLAN-RFX-002 (aba 253) e o acumulado de materiais
// dele. A sincronização com a pasta atualiza isso pelo Excel.
export const RDO_ULTIMO = {
  numero: 253,
  data: '2026-11-17',
  materiais: { manilha: 1320, castfire: 66000, didurit: 33450, injetbar: 19620, silplate: 65400 }
};

// Ordem das colunas do "Registro das Atividades" nas abas recentes do RDO e o
// título da sopragem, que o líder registra no Diário (não conta avanço).
export const ORDEM_RDO = ['desmontagem', 'andaime', 'sopragem', 'demolicao', 'assentamento', 'injetbar', 'massa1200'];
export const TITULO_SOPRAGEM = 'SOPRAGEM DOS FORNOS';

// Feriados nacionais: dia sem expediente para a numeração do RDO, a não ser
// que tenha atividade lançada (como no Finados de 2026, que teve RDO).
export const FERIADOS = [
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-21', '2026-05-01', '2026-06-04',
  '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-20', '2026-12-25',
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-21', '2027-05-01', '2027-05-27',
  '2027-09-07', '2027-10-12', '2027-11-02', '2027-11-15', '2027-11-20', '2027-12-25'
];

export const PAPEIS = {
  lider: { nome: 'Líder', desc: 'Lança o avanço e tira as fotos do checklist', campo: true },
  planejador: { nome: 'Planejador', desc: 'Acompanha tudo, aprova e gera os documentos', gestao: true },
  admin: { nome: 'Administrador', desc: 'Tudo do planejador e a liberação de usuários', gestao: true, admin: true },
  gestor: { nome: 'Gestor', desc: 'Só acompanha painel, curva, mapa e documentos', somenteLeitura: true }
};

// ---------------------------------------------------------------------------
// Lista de primárias e códigos. Código igual ao da planilha, sem espaços:
// primária "B2-F03-LM-P01", cabeceira "B2-F03-LM", forno "B2-F03".
// ---------------------------------------------------------------------------
const dois = (n) => String(n).padStart(2, '0');
export const fornoId = (bloco, forno) => `${bloco}-F${dois(forno)}`;
export const ladoDe = (p) => (p <= 3 ? 'LM' : 'LC');
export const primariaId = (bloco, forno, p) => `${fornoId(bloco, forno)}-${ladoDe(p)}-P${dois(p)}`;

export const PRIMARIAS = [];
export const FORNOS = [];
for (const bat of BATERIAS) {
  for (let b = 1; b <= BLOCOS_POR_BATERIA; b++) {
    const bloco = `${bat}${b}`;
    for (let f = 1; f <= FORNOS_POR_BLOCO; f++) {
      const fid = fornoId(bloco, f);
      const prims = [];
      for (let p = 1; p <= 6; p++) {
        const id = primariaId(bloco, f, p);
        prims.push(id);
        PRIMARIAS.push({ id, bateria: bat, bloco, forno: f, fornoId: fid, lado: ladoDe(p), cab: `${fid}-${ladoDe(p)}`, p, idx: PRIMARIAS.length });
      }
      FORNOS.push({ id: fid, bateria: bat, bloco, forno: f, prims });
    }
  }
}
export const primariaPorId = Object.fromEntries(PRIMARIAS.map((p) => [p.id, p]));
export const fornoPorId = Object.fromEntries(FORNOS.map((f) => [f.id, f]));
export const blocosDa = (bat) => Array.from({ length: BLOCOS_POR_BATERIA }, (_, i) => `${bat}${i + 1}`);

/** Primárias cobertas por um alvo de lançamento (primária, cabeceira ou forno). */
export function primariasDoAlvo(alvo) {
  if (primariaPorId[alvo]) return [alvo];
  if (fornoPorId[alvo]) return fornoPorId[alvo].prims;
  const [bloco, f, lado] = alvo.split('-');
  const forno = fornoPorId[`${bloco}-${f}`];
  return forno ? forno.prims.filter((id) => primariaPorId[id].lado === lado) : [];
}

/** "B6-F07-LM-P01" → "B6 · F07 · LM · P01" (como aparece na tela). */
export const rotulo = (id) => id.replaceAll('-', ' · ');
/** "B6-F07" → "B6 - 7 - LC/LM" (como na relação da medição). */
export const localMedicao = (fid) => `${fornoPorId[fid].bloco} - ${fornoPorId[fid].forno} - LC/LM`;
