# Tennis Wrapped 2026 e Tennis Bingo 2027

As experiências web são servidas pelo mesmo processo Node, independentemente do aplicativo iOS. O Wrapped coleta respostas manuais; o Bingo permite criar, salvar, compartilhar e acompanhar uma cartela. Não é necessário criar conta. A transferência de favoritos entre as experiências é iniciada pelo usuário.

## Executar localmente

Requisitos: Node.js 20 ou mais recente. Os comandos abaixo partem da raiz do repositório. O modo de arquivo não precisa de PostgreSQL ou de instalação de dependências; o arquivo deve ficar fora da pasta servida e ser mantido entre reinicializações.

```sh
cd Experiences
MATCH_POINT_DATA_FILE=/tmp/match-point-experiences-dev.json node server.mjs
```

Abra [Wrapped](http://localhost:4173/wrapped/) ou [Bingo](http://localhost:4173/bingo/). Use Ctrl+C para encerrar. O arquivo em `/tmp` serve somente para desenvolvimento: o sistema pode apagá-lo. Links gerados com `localhost` só funcionam no próprio computador. Para testar em outro dispositivo, configure uma origem acessível e use exatamente essa origem no navegador e em `PUBLIC_BASE_URL`; a origem é verificada nas requisições.

## Configuração

| Variável | Função |
| --- | --- |
| `PORT` | Porta HTTP, padrão `4173`. |
| `PUBLIC_BASE_URL` | Origem usada nos links e nas imagens Open Graph, por exemplo `http://localhost:4173`. Em desenvolvimento, o padrão é `http://localhost:<PORT>`. A URL deve conter somente esquema e autoridade, sem caminho, credenciais, consulta ou fragmento. |
| `MATCH_POINT_DATA_FILE` | Caminho do arquivo persistente para desenvolvimento quando `DATABASE_URL` não está definida. O adaptador de arquivo serializa gravações em um único processo; não o use com múltiplos processos. |
| `DATABASE_URL` | Conexão PostgreSQL; tem precedência sobre o arquivo. Use uma conexão com pool conforme indicado em `schema.sql`. Não coloque credenciais no código ou no frontend. |
| `NODE_ENV` | Quando igual a `production`, o servidor exige `DATABASE_URL` e `PUBLIC_BASE_URL` com HTTPS. |
| `TRUST_PROXY_HOPS` | Número exato de proxies reversos confiáveis, de 0 a 5; padrão `0`. Configure apenas de acordo com a infraestrutura real, que deve controlar os cabeçalhos encaminhados. |

O serviço é HTTP e precisa de terminação TLS na infraestrutura para uso com HTTPS. A aplicação responde no domínio raiz configurado; URLs com subcaminho não são aceitas. O armazenamento e a origem precisam estar disponíveis para que os links continuem funcionando.

## Configuração para Railway

Para hospedar as duas experiências em um único serviço Node, envie somente o diretório `Experiences` como raiz do código do serviço. Nas configurações do serviço no painel do Railway, selecione o builder Railpack, defina o comando de build como `npm install --omit=dev` e o comando de inicialização como `npm start`. O serviço usa a porta disponibilizada pelo Railway em `PORT`.

O Railway descontinuou o antigo Config as Code baseado em `railway.json` e `railway.toml`, e novos serviços não podem utilizá-lo. Configure os comandos no painel ou use a infraestrutura como código atual do Railway após revisar seu plano; não dependa de um desses arquivos antigos. Consulte a [documentação oficial](https://docs.railway.com/config-as-code).

Configure `NODE_ENV=production`, `DATABASE_URL` com a conexão PostgreSQL do ambiente escolhido e `PUBLIC_BASE_URL` com a origem pública HTTPS exata, por exemplo `https://seu-servico.up.railway.app`. Não coloque credenciais no repositório ou no frontend. A tabela de `schema.sql` precisa ser criada previamente no banco de destino por uma migração separada; o servidor não executa migrações ao iniciar. Após gerar ou trocar o domínio público no Railway, atualize `PUBLIC_BASE_URL` e publique a configuração para que a criação de links e a verificação de origem funcionem corretamente.

Não use `MATCH_POINT_DATA_FILE` como persistência na hospedagem: o armazenamento local do contêiner pode ser temporário. Mantenha `TRUST_PROXY_HOPS=0` até confirmar a cadeia real de proxies e os cabeçalhos de IP confiáveis na infraestrutura; nessa configuração, visitantes que chegam pelo mesmo proxy podem compartilhar o limite de requisições. Não são criados domínio, banco ou deploy por estes arquivos.

## PostgreSQL e migração isolada

Para verificar a integração com PostgreSQL, crie primeiro uma branch **de desenvolvimento isolada** no provedor de banco e obtenha sua URL de conexão direta para a migração e uma URL com pool para a aplicação. Confirme no provedor que o destino é essa branch, e não o banco de produção. A criação da branch e a aplicação do SQL não são realizadas automaticamente pelo servidor.

Com `psql` instalado, a partir de `Experiences`, defina `DATABASE_URL_UNPOOLED` com a URL direta da branch isolada e `DATABASE_URL` com sua URL com pool, sem registrá-las em arquivos do repositório, e execute:

```sh
psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f schema.sql
psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f catalog-cache.sql
npm install
node server.mjs
```

O esquema cria a tabela `matchpoint_experience_cards` caso ela ainda não exista. O servidor verifica se a tabela existe ao iniciar, mas não executa migrações. A migração e o deploy em produção exigem autorização separada; nenhum dos comandos acima precisa apontar para produção. Para uso fora do monorepo, instale as dependências de `Experiences/package.json`; dentro dele, o servidor também procura `pg` no backend existente.

## Catálogo do Wrapped

O [plano de migração e validação do catálogo](CATALOG.md) descreve o cache de partidas, rankings e torneios. Em uma base que já contém as cartelas, aplique somente `catalog-cache.sql` para essa mudança. A aplicação reutiliza o pool de PostgreSQL. No modo local, os arquivos de cache ficam em uma pasta ao lado do arquivo de cartelas, com o sufixo `.catalog`.

## Testes

```sh
cd Experiences
npm test
```

Os testes Node cobrem validação, links e prévia PNG, persistência em arquivo, bloqueio, concorrência de gravações, histórico, exclusão autorizada, limitação de requisições e regras das personalidades. Os testes do servidor abrem uma porta local e precisam de permissão para isso. Eles não substituem testes manuais de navegação, acessibilidade e exportação em navegadores e dispositivos reais, nem validam o PostgreSQL ou uma instalação em produção.

Para repetir o teste opcional do adaptador PostgreSQL, use um PostgreSQL descartável em localhost ou o motor PostgreSQL PGlite isolado em memória. O teste prepara somente a instância temporária e não usa credenciais nem dados da aplicação. As dependências de teste ficam fora do repositório:

```sh
mkdir -p /tmp/match-point-postgres-test
npm install --prefix /tmp/match-point-postgres-test \
  @electric-sql/pglite@0.4.1 @electric-sql/pglite-socket@0.1.1 pg@8.23.1
cd Experiences
MATCH_POINT_PGLITE_MODULES=/tmp/match-point-postgres-test/node_modules \
  node scripts/validate-postgres-local.mjs
```

O teste cobre criação e leitura de dados JSONB, controle de acesso, gravações simultâneas com conflito de versão, bloqueio, persistência entre conexões e exclusão. Ele exige permissão para abrir portas locais. A validação executada usou Node.js 26, PGlite 0.4.1, PGlite Socket 0.1.1 e `pg` 8.23.1. O PGlite multiplexa conexões sobre uma única instância: esse teste não substitui uma validação de TLS, pooler, comportamento entre processos e infraestrutura real de uma branch Neon isolada. A migração do cache e a publicação no Railway estão documentadas em [CATALOG.md](CATALOG.md).

## Privacidade e limitações

- As respostas, estimativas e confirmações são informadas pelo usuário. O Wrapped não importa automaticamente dados do aplicativo, e as previsões do Bingo, inclusive as objetivas, não são verificadas automaticamente contra resultados esportivos.
- O histórico do Bingo registra eventos informados pelo cliente; não é uma auditoria independente ou prova de que uma previsão se realizou. A exibição mantém até 100 eventos.
- O rascunho e as credenciais locais ficam no armazenamento do navegador. Publicar cria um link acessível a quem o receber, sem conta. Não inclua informação que não queira tornar pública.
- O link privado do Bingo permite editar e excluir a cartela; compartilhe-o somente com pessoas de confiança. O Wrapped permite excluir links criados naquele navegador. A exclusão depende de manter a credencial local ou conservar o link privado quando ele for apresentado como recuperação. Limpar os dados do navegador pode impedir a recuperação do acesso. A exclusão do servidor não apaga cópias já baixadas nem prévias temporariamente armazenadas por terceiros.
- O link público do Wrapped representa uma cópia imutável das respostas no momento da publicação; edições posteriores exigem um novo link. Alterações no Bingo precisam ser salvas no link público para que outras pessoas as vejam.
- `PUBLIC_BASE_URL`, hospedagem HTTPS e armazenamento durável precisam ser configurados antes de compartilhar links fora do ambiente local. Este diretório não configura nem realiza deploy.

## Calendário para redes sociais

As sete artes em português estão em [calendario/](calendario/index.html). O calendário ATP identifica as datas indicadas pelo circuito e o da WTA informa a semana de referência. Para regenerar as artes em macOS, instale `@napi-rs/canvas@0.1.80` em uma pasta de desenvolvimento, indique a pasta `node_modules` em `NODE_PATH` e execute `node scripts/calendar-2027.cjs`. A aplicação serve os PNGs prontos sem depender desse pacote.
