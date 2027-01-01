# Validação e publicação da sincronização de rankings

**Não implantar esta revisão em produção antes de validar staging e resolver a cobertura do fornecedor.** Não há alteração de schema nesta revisão. A migração existente deve ser usada apenas se necessária em um banco isolado e com autorização própria para produção.

## Configuração e execução

- A branch de validação `test/ranking-sync-staging-2027` dispara somente testes isolados ao receber o commit; não usa secrets nem chama o provedor real. A sincronização de produção é bloqueada em branches não-main, e a etapa staging recusa o host de produção conhecido.
- GitHub Actions: `Update tennis rankings`, cron `50 * * * *` (UTC), runner Ubuntu 24.04; disparos podem atrasar, portanto o cron não é uma garantia de execução horária.
- A execução manual exige a escolha do destino; o padrão é **staging**. Configure `STAGING_RANKING_SYNC_URL` (HTTPS, caminho `/rankings/sync`) e `STAGING_RANKING_SYNC_TOKEN` no GitHub; não use o banco ou URL de produção para staging. O backend staging usa seu próprio `DATABASE_URL`, `API_TENNIS_KEY` e `RANKING_SYNC_TOKEN`. Use um token aleatório distinto de pelo menos 32 caracteres, nunca em logs. Nenhum fallback para secrets de produção.
- O agendamento continua usando os secrets existentes `RANKING_SYNC_URL` e `RANKING_SYNC_TOKEN`. Não copiar o banco nem a chave do fornecedor para o GitHub.
- O script Python usa apenas a biblioteca padrão, exige HTTPS, não segue redirecionamentos, valida publicação de ATP e WTA, tem quatro tentativas limitadas por orçamento de tempo e respeita Retry-After. Erros não recuperáveis e esgotamento das tentativas falham o job. O backend separa a quota do scheduler autenticado da quota pública, faz três tentativas limitadas por tour e mantém o lease de 3 min no banco.
- A execução CLI existente `npm run sync-rankings` usa o mesmo lease. Não executar contra produção durante a validação.

## Validação antes de ativar

1. Executar `npm ci && npm test` em Backend, e `python3 -m unittest discover -s .github/scripts -p 'test_*.py'` a partir da raiz. O teste SQL utiliza PGlite (PostgreSQL local isolado) exclusivamente com dados sintéticos de teste; não prova cobertura real.
2. Com autorização, publicar apenas uma branch de teste, criar o backend e banco isolados, configurar os secrets exclusivos e executar workflow_dispatch selecionando staging. Verificar todos os logs, HTTP 200 com dois snapshots publicados, contagens, versões e logs de provider. Falha crítica deve continuar deixando a execução vermelha.
3. Comparar integralmente o snapshot de cada tour com a lista oficial correspondente. Ausências no top 100, contagem baixa, duplicidades, respostas parciais e redução >20% são bloqueadas (heurística protetiva, não certificação integral). Empates são permitidos; uma redução legítima requer investigação, não desativação silenciosa da proteção. Não usar fixtures como dados do app.
4. Validar `/rankings/status` e `/tennis?method=get_standings&event_type=ATP|WTA` no staging com `RANKING_SNAPSHOTS_ENABLED=true`. O header `x-ranking-last-success` é horário da última sincronização aceita, não data oficial; `x-match-point-cache: STALE` indica fallback. A ausência de snapshot retorna 503; a falha de provedor não apaga o snapshot anterior.
5. Validar em Xcode o carregamento, cache, data de sincronização e fallback no iOS. Conferir ambos os tours, incluindo erro em somente um deles. O status exibido deve distinguir consulta local, última sincronização do servidor e data oficial quando a fonte a fornece.
6. Confirmar execução agendada após eventual aprovação explícita de deploy de produção. Monitorar falhas, idade do último sucesso, diferenças da classificação oficial, quota e logs da plataforma. Não alterar preferências de notificações para esconder falhas.

## Cobertura e frequência

O contrato de standings do API Tennis oferece ATP/WTA simples. Não assume live, duplas, race, breakdown ou histórico oficial. O endpoint de projeção é separado e necessita fonte oficial configurada e validada. Não confundir projeções com classificação oficial nem resetar pontos no ano novo: classificação oficial e Race são conceitos diferentes.

Manter a programação horária existente até medir a quota contratada e atrasos do GitHub. O cache atual considera desatualizado após 3 horas ou erro, tenta recuperar sob demanda com cooldown persistente de 15 min e conserva os últimos dados. Ao comprovar a quota, ajustar a frequência e TTL conjuntamente, sem prometer dados ao vivo por meio de snapshots oficiais.

O hash representa conteúdo recebido, não comprova data oficial nem cobertura; o banco retém a última versão aceita e não constitui uma série histórica de posições.

## Historical observations and coverage (2027-01-01)

Apply the idempotent schema addition on the intended **staging** database
before deploying this revision. Production schema changes and promotion
require separate authorization. Each accepted changed content version is
archived atomically with the current snapshot. Unchanged check-ins and failed
provider attempts do not create competing historical versions. The migration
seeds only already-accepted snapshots at their stored change timestamps.

- GET /rankings/coverage: separates the API Tennis singles feed from
  unvalidated/live/doubles/race/points-breakdown/official-history modalities.
- GET /rankings/history?tour=ATP&player_key=...&limit=52: up to 104
  observed versions with rank, points and changes relative to the preceding
  recorded observation. Missing rank/points are null, not zero.
- Observation time is not an official publication date. The archive cannot
  recreate periods before verified ingestion or infer an official race.
- API Tennis documentation v2.9.5 lists get_standings event_type ATP or WTA.
  get_events explicitly supports singles/doubles match categories; this is
  not evidence of a doubles ranking feed. Verify any account-specific
  endpoint, schema, entitlement and official source before adding a feed.
- Dedicated Ranking Staging Xcode scheme and staging-only macOS workflow
  exercise real data without provider keys. Local projection copy
  distinguishes estimates from official data.
- The GitHub schedule uses the default branch only; manual stage validation
  and a passing CI run are prerequisites to any authorized main promotion.
