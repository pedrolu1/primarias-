# REFRAMAX Primárias

App de lançamento e acompanhamento da substituição das válvulas primárias dos
fornos da coqueria. Publicado em https://reframax-primarias.netlify.app (site
`reframax-primarias` na Netlify), com banco e logins num projeto Firebase só dele.

- **Login:** matrícula + senha. A primeira conta criada vira o dono do app
  (administrador que ninguém rebaixa nem bloqueia pelo app). As demais nascem
  como líder pendente, até o administrador liberar.
- **Papéis:** líder (lança o avanço e tira as fotos), planejador (acompanha,
  aprova, fecha o RDO e gera os documentos), administrador (tudo do planejador e
  a tela de Usuários) e gestor (só leitura).
- **Líder (celular):** Hoje, Mapa, Lançar, Fotos e Diário. Toca no forno, vê os
  dois lados e lança a próxima etapa de cada lado; com o forno concluído, tira as
  8 fotos do checklist (por lado: a abóbada inteira e as 3 manilhas instaladas e
  revestidas) e envia. No Diário registra 5S, ocorrências, material e segurança,
  que viram as observações do RDO. Lançamento não se altera no campo: quem errou
  pede correção ao planejador.
- **Painel:** Visão geral, Mapa visual, Curva S por BM (revestimento em fornos,
  previsto e replanejado da planilha, semana a semana, agrupados por BM do dia
  16 ao 15, com a semana atual destacada), RDO igual às abas da PLAN-RFX-002
  (numeração continua a da planilha; a sopragem registrada no Diário vira a
  coluna "SOPRAGEM DOS FORNOS"), Checklists (aprovar ou devolver as fotos; o número segue
  a sequência da medição), Documentos, Lançamentos, Correções, Desvios, Usuários
  e Configuração.
- **Meta do período (Visão geral):** o BM em andamento, a meta em primárias
  (fornos da Curva S × 6), as revestidas (massa 1200) no período, o percentual
  de atendimento e a projeção pelo ritmo das últimas 3 semanas, por dia útil:
  quantas primárias saem até o fim do período, quando a meta é batida e quando
  a bateria termina, comparado ao fim previsto na Curva S. O botão "Simular
  meta" deixa testar outra meta (só na tela, não fica salva) e compara o ritmo
  necessário com o ritmo atual, a média do contrato e o melhor ritmo já feito
  (a melhor sequência de 3 semanas, que vale como capacidade comprovada), além
  da frente liberada (primárias instaladas esperando revestimento).
- **Documentos:** PDF do mapa, da Curva S, do espelho da medição e do checklist
  com as fotos (por forno ou o BM inteiro), e as planilhas de controle
  preenchidas pelo app: Gestão Visual, Curva S, RDO e Resumo da medição. O app
  mexe só nas células de dados; fórmulas, gráficos, tabelas dinâmicas e macros
  ficam como estavam, e o Excel recalcula ao abrir. A coluna de medição da
  Gestão Visual fica com a equipe.
- **Pasta primarias:** no Chrome ou no Edge do computador, o planejador escolhe
  a pasta uma vez (Documentos). O app não mexe nas planilhas sozinho: tudo
  acontece no botão "Atualizar planilhas", no cartão da pasta. A cada aperto o
  app (1) confere todas as planilhas (Gestão Visual, Curva S e RDO, mais o
  checklist quando está na pasta): achada, uma só no lugar, fechada no Excel,
  legível, e a pasta dos backups liberada; (2) traz para o app o que mudou no
  Excel desde a última vez (base do mapa, previsto da Curva S, último RDO);
  (3) prepara todas em memória; (4) guarda o backup de todas; (5) grava uma a
  uma e relê cada arquivo para conferir. Se uma planilha não estiver ok, não
  grava em nenhuma e mostra o motivo. Arquivo ocupado por um instante (Excel
  ou OneDrive) é tentado de novo três vezes. Até 2 minutos depois de gravar, o
  app olha se alguém salvou por cima e avisa. O RDO vai quando está fechado
  no painel; o checklist, quando aprovado. O cartão mostra, por planilha, o que
  ainda não foi para ela, e o indicador do topo fica "Planilhas: atualizar".
  O resumo da medição continua com o botão dele, com o BM escolhido. O app
  nunca muda o nome das planilhas: grava dentro do mesmo arquivo, e o "Baixar
  preenchida" (sem a pasta) também sai com o nome original.
- **Cópias de segurança:** antes de mudar um arquivo, o app guarda uma cópia
  do dia. Com a pasta dos backups escolhida no cartão da pasta (Documentos),
  fora da pasta das planilhas, a cópia vai para uma pasta com a data
  (`2026-12-09`) e mantém o nome original da planilha. Sem ela, vai para
  `_backup_app`, ao lado do arquivo, com a data no nome. Ficam as 7 mais
  recentes de cada planilha. Cópia do dia vazia (gravação interrompida) é
  refeita, e a cópia é relida antes de gravar a planilha. Com a pasta dos
  backups escolhida mas não liberada, o próprio botão pede a permissão; sem
  ela, não grava. Os temporários do Chrome (`.crswap`) que sobram de um
  salvamento interrompido são apagados depois de 10 minutos.
- **A planilha manda:** na Gestão Visual, data digitada à mão nas colunas de
  demolição, instalação e revestimento vale sobre o lançamento do app, e o app
  só preenche célula vazia, sem escrever por cima. Data que o app gravou e
  alguém apagou na planilha desfaz o lançamento daquela primária no app. O
  andaime (coluna K, SIM/NÃO) também: o que está na planilha vale sobre as
  montagens e desmontagens que ela já tinha, e o app só escreve na coluna K o
  que foi lançado depois da última gravação. Mudar o K mexe só no andaime do
  mapa; as datas do RDO e da produção continuam as dos lançamentos.
- **Planilha que volta no tempo:** se a Gestão Visual volta para uma versão de
  antes da última gravação do app (o "ATUALIZADO EM" do mapa é mais velho que
  essa gravação) ou perde de uma vez mais de 6 datas que o app gravou, nada
  vira "apagado". O botão não grava em nenhuma planilha e pergunta no cartão
  da pasta (Documentos): "Regravar as datas na planilha" ou "Fui eu que
  apaguei". Na Configuração, o cartão "Datas que a planilha desfez" lista por
  forno os lançamentos desfeitos e traz de volta os marcados; as datas voltam
  para a planilha no próximo "Atualizar planilhas" e, até lá, a leitura da
  planilha não as desfaz de novo (em qualquer computador).
  Na Curva S, se o realizado do arquivo não é o do app, o app grava de novo.
- **Considerar feito:** no detalhe do forno (clique no forno no Mapa do painel),
  o planejador pode dar uma etapa como feita mesmo com primária pendente,
  quando o cliente paga assim. Escolhe a etapa, a data (hoje por padrão) e o
  motivo. As primárias que faltam contam como feitas nessa data na Curva S
  (do app e do Excel), na medição, no avanço e nos indicadores; o mapa, o RDO,
  a produção do dia e o Mapa Visual do Excel continuam mostrando só o que foi
  feito de verdade. Se o serviço for feito depois, o forno continua contando
  na data da marca. "Desfazer" tira a marca. Fica em `config.consideradas`.
- **Câmera das fotos:** a foto do checklist é tirada pela câmera dentro do app
  (`src/components/camera.js`), sem abrir a câmera do celular. A câmera do
  celular é outro aplicativo, e com pouca memória livre o Android fecha o
  navegador enquanto ela está aberta: o Chrome mostra "Devido à insuficiência de
  memória, não foi possível concluir a operação anterior" e a foto se perde. Com
  o celular deitado, o acelerômetro diz o lado e a foto é girada para ficar em
  pé (o app instalado fica travado na vertical). Se o navegador não liberar a
  câmera, o botão "Abrir a câmera do celular" continua disponível; nesse caminho,
  se o Android fechar o app, ele abre de novo no mesmo checklist e avisa.
- **Sem internet:** o que for lançado (fotos inclusive) fica no aparelho e sobe
  sozinho quando a rede volta. O aviso no topo mostra "Sem internet", "Enviando"
  ou "Em dia".

## Rodar no computador

```bash
npm install
npm run dev      # com o banco online (chaves em src/lib/firebase-config.js)
npm run demo     # modo demonstração, dados só no navegador
npm run build    # gera dist/
```

## Colocar no ar pela primeira vez

1. **Firebase** (console.firebase.google.com, com a conta Google da empresa):
   - Criar projeto, por exemplo `reframax-primarias` (Google Analytics pode
     ficar desligado).
   - Na página do projeto, ícone `</>` (Web) → registrar o app → copiar o bloco
     `firebaseConfig` para `src/lib/firebase-config.js` (as chaves não são senha:
     vão dentro do app de qualquer jeito).
   - Authentication → Começar → Método de login → E-mail/senha → Ativar.
   - Firestore Database → Criar banco de dados → local `southamerica-east1`
     (São Paulo) → modo de produção. Na aba Regras, colar o conteúdo de
     `firestore.rules` e Publicar.
2. **Publicar:** o site `reframax-primarias` da Netlify está ligado a este
   repositório (Site configuration → Build & deploy → Repository): cada push na
   `main` publica sozinho, com o build do `netlify.toml`. Se o build falhar, a
   versão anterior continua no ar. Cada publicação na `main` gasta créditos do
   plano da Netlify, então o trabalho vai para o ramo `trabalho`, que vira a
   cópia de teste em https://trabalho--reframax-primarias.netlify.app (branch
   deploy, que não gasta crédito; precisa estar ligado em Build & deploy →
   Branches and deploy contexts → Branch deploys → `trabalho`). A cópia de
   teste roda em modo demonstração, com dados de exemplo e sem a pasta
   primarias. Aprovado o pacote, ele entra na `main` de uma vez (merge com
   `--no-ff`).
3. **Primeira conta:** abra o app e toque em "Criar conta". Essa conta vira o
   dono do app; as próximas aparecem para ele liberar na tela Usuários.
4. **Senha e exclusão de contas:** Firebase → Configurações do projeto → Contas
   de serviço → Gerar nova chave privada. Na Netlify, site `reframax-primarias`
   → Site configuration → Environment variables → `FIREBASE_SERVICE_ACCOUNT`
   com o conteúdo do arquivo `.json`, e publicar de novo (Deploys → Trigger
   deploy).

## Organização

- `src/`: o app. `src/lib/` tem a lógica (cálculo, banco, acesso, planilhas,
  pasta), `src/pages/` as telas do campo e do painel, `src/components/` as partes
  repetidas e `src/base/` o básico de interface e estilos.
- `firestore.rules`: regras do banco (colar no console do Firebase a cada
  mudança: Firestore Database → Regras → Publicar).
- `netlify/functions/usuarios.mjs` (`/api/usuarios`): senha provisória, exclusão
  da conta de login, bloqueio do login e o "esqueci a senha" da tela de entrada.
  Precisa da chave da conta de serviço em `FIREBASE_SERVICE_ACCOUNT` na Netlify.
- `scripts/`: ícones (`npm run icones`) e a geração da base histórica e da
  Curva S que vão junto com o app, tiradas das planilhas.

## Base histórica (antes do app)

Vem da planilha de Gestão Visual: datas de demolição, instalação e revestimento
e o andaime (coluna K) de cada primária. O planejador atualiza pela tela
Configuração ("Atualizar pela Gestão Visual"), ou, no código:

```bash
python3 scripts/gerar-seed.py "Gestão Visual - Compilado.xlsx" src/data/seed.js
```
