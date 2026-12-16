# Catálogo de partidas do Wrapped 2026

## Como ativar a persistência

O site no Railway usa o PostgreSQL configurado em `DATABASE_URL`. O proxy no Render continua responsável pela chave do provedor. A persistência das consultas do Wrapped fica no site. O cache de transporte do proxy continua local ao processo.

1. Confira o ambiente, a versão e a conexão direta do banco escolhido. Em uma base com cartelas, aplique exclusivamente [catalog-cache.sql](catalog-cache.sql). O script cria a tabela independente `matchpoint_catalog_cache` e pode ser reaplicado. Não há cópia de cartelas, alteração de tokens nem DDL na inicialização.
2. Confira as colunas, a chave primária e o acesso de leitura, inserção e atualização pelo papel do serviço. Mantenha o acesso à tabela restrito ao servidor. A tabela contém apenas dados públicos resumidos e metadados de atualização.
3. Em homologação, atualize o proxy e o diretório completo de Experiences, incluindo os novos módulos do catálogo. Faça uma busca, confira o cache e repita a leitura depois de reiniciar o processo. Verifique um caso de indisponibilidade da fonte e uma cartela já existente.
4. A migração e a publicação foram concluídas em 16 de dezembro de 2026. Para reverter uma versão do serviço basta restaurar o código anterior e manter a tabela isolada.

No desenvolvimento em arquivo, o processo grava uma entrada por chave por meio de troca atômica do arquivo. O diretório adjacente com sufixo `.catalog` também precisa estar em armazenamento durável. Esse modo serve a um processo. No PostgreSQL, o UPSERT compara o início das requisições e o estado dos dados diretamente na linha para impedir regressões por concorrência.

## Atualização e falhas

- As chaves começam com `v2:2026:` e identificam circuito, índice de torneios, jogador, torneio ou janela mensal. Mudanças incompatíveis de formato exigem uma nova versão da chave e atualização da validação no adaptador. A troca de versão deixa os dados antigos fora da leitura sem excluí-los.
- O prazo normal é de seis horas. As janelas mensais concluídas podem ser reutilizadas por sete dias, os resultados vazios por até 15 minutos. Cópias parciais ou desatualizadas voltam a ser elegíveis após cinco segundos, respeitando o prazo maior da fonte. A revalidação é acionada por leitura. Expiração conserva o último resultado e a data de coleta.
- Há até três requisições simultâneas e 48 inícios por minuto por processo web. Trata-se de um limite preventivo local. A fila aguarda até 12 segundos, cada chamada à fonte até 11 segundos e cada operação de cache até dois segundos. Em falha de armazenamento o servidor registra um aviso e usa memória temporariamente. Se houver várias réplicas, o banco compartilha as cópias e protege as escritas, mas as filas e os limites são independentes. Verifique a cota agregada antes de ampliar o número de réplicas.
- O cliente recebe HTTP 202 após sete segundos de espera. A operação compartilhada continua. O navegador faz novas tentativas limitadas, respeita `Retry-After`, cancela buscas superadas e permite repetir manualmente. O proxy sinaliza erros de conta, respostas parciais e dados reaproveitados. Uma falha de conta não dispara doze buscas mensais.
- A [documentação da API Tennis](https://api-tennis.com/documentation) descreve filtros por temporada, datas e identificadores. Não encontrei parâmetros documentados de página e deslocamento para `get_fixtures`. Uma resposta anual truncada ou grande demais pode ser recuperada em janelas mensais. O Wrapped pagina localmente em até 250 partidas por resposta e continua a busca em lotes de quatro atletas ou 16 torneios. O cursor está vinculado à consulta. A próxima página e a indicação de cobertura parcial são independentes.
- Uma resposta incompleta, mais antiga ou com partidas que desapareceram sem justificativa não substitui uma cópia íntegra. Cancelamentos expressos podem invalidar partidas. A busca exclui datas futuras, jogos cancelados, adiados e ainda não iniciados. A identificação de duplas usa os jogadores de cada lado.

## Verificação local antes da publicação em 16 de dezembro de 2026

[Relatório dos testes e das consultas](test/catalog-evidence-2026-12-16.json). Os dados públicos foram obtidos em leituras do proxy e reproduzidos localmente. O relatório inclui as tentativas que excederam o prazo ou usavam uma expectativa incorreta para o estado vazio.

O calendário passou de 53 para 97 eventos distintos. Há 29 participações ATP 250 e 22 WTA 250. Eventos compartilhados continuam com uma só entrada. Consulte o [calendário ATP](https://www.atptour.com/en/news/what-is-the-2026-atp-tour-calendar), o [calendário WTA](https://wtafiles.wtatennis.com/pdf/calendar/calendar.pdf) e a [confirmação da sede do WTA Finals](https://www.wtatennis.com/news/4528823/).

O índice de 10.528 IDs inclui edições históricas. Foram associados 283 IDs a 97 eventos. Para verificar as partidas, comparei os conjuntos de IDs de 36 consultas de torneios de 2026 com as páginas da versão local. As 1.314 partidas elegíveis da amostra apareceram exatamente uma vez em cada busca correspondente.

| Busca | Partidas elegíveis encontradas |
| --- | ---: |
| Roland-Garros | 634 em três páginas |
| Paris Masters | 103 |
| Queen’s Club | 121 |
| WTA Finals | 30 |
| ATP Finals | 30 |
| Pan Pacific Open | 60 |
| Atenas | 61 |
| Memphis | 59 |
| Lyon | 54 |
| Bruxelas | 54 |
| Stuttgart, dois circuitos | 108 |
| Six Kings Slam | 0 |

O Six Kings Slam retornou um jogo cancelado e dois de 27 de dezembro, posteriores à consulta. Nenhum deles foi apresentado como jogado. Atenas, Memphis e Lyon tinham finais em IDs cujo nome terminava em “Qualification”. O provedor manteve “Finals - Riyadh” no nome do WTA Finals apesar da mudança de sede. As verificações cobrem a amostra recebida. A fonte não comprova que todas as partidas da temporada foram registradas.

- A suíte de Experiences passou em 149 testes, incluindo o PostgreSQL em PGlite com conexão local, reaplicação de migração, persistência em disco, cartelas e conflitos de versão. O banco gerenciado de produção ficou intacto.
- A suíte do backend passou nos 97 testes, em série e novamente com o comando padrão. Em uma execução simultânea à suíte web, o teste local de reconexão WebSocket excedeu cinco segundos. O prazo não foi alterado.
- Com provedor simulado, 24 requisições HTTP concorrentes resultaram em quatro chamadas à fonte. Outras verificações cobriram 517 jogos em três páginas, reinício sem acesso à rede, falhas HTTP 200 com erro interno, HTTP 429, HTTP 503, recusa de cursor de outra pesquisa e descarte de respostas atrasadas.
- Safari e Chrome no macOS, Safari do iPhone 17 no Simulator com iOS 26.4 e Chrome emulando Pixel 9 passaram em 26 verificações por largura na rodada final. O roteiro usou quadros de 375 × 844, 390 × 844, 412 × 900 e 1280 × 900 em português e inglês. Houve simulação de latência e falhas, com a busca do WTA Finals no servidor local usando respostas reais salvas. A medição nos campos e resultados não encontrou transbordamento horizontal. As execuções móveis não envolveram aparelhos físicos.

## Produção em 16 de dezembro de 2026

O [Wrapped](https://tennis-experiences-production.up.railway.app/wrapped/) foi publicado no Railway com a versão final `20261216-catalog-recovery-2`. O Render confirmou a publicação do [proxy 34e79f9](https://github.com/analuisatrentini-byte/Match-Point/commit/34e79f98f8d70b424c58a3ce75ea8db9972ed438). Passaram os 90 testes do backend na base usada para publicação e os 150 da versão final de Experiences.

- O script do cache foi aplicado duas vezes na branch de teste do Neon e, em seguida, em uma transação na produção. A contagem e a soma das versões das cartelas permaneceram iguais. Antes e depois da segunda publicação, as 43 entradas do cache tinham as mesmas chaves e datas de coleta. Nenhuma estava marcada como parcial ou desatualizada.
- As [duas rodadas de verificação](test/catalog-production-2026-12-16.json) tiveram 21 buscas e 23 respostas HTTP 200 por rodada. As 12 buscas por torneio da tabela acima corresponderam aos IDs das 1.314 partidas elegíveis da amostra, sem duplicatas em cada busca. Os três pedidos simultâneos do WTA Finals retornaram os mesmos 30 IDs na mesma ordem. A comparação cobre os registros fornecidos na amostra.
- No Safari do macOS, a primeira publicação revelou que um clique prolongado em “Show more results” podia fechar a lista antes da ação. A versão final mantém o foco e reserva espaço para títulos com mais de uma linha. No site publicado, a lista passou de 12 para 24 resultados. Foi possível selecionar o 13º resultado de Roland-Garros, trocar pela partida de Sabalenka contra Muchova no WTA Finals e reencontrar a escolha após recarregar e voltar à etapa. Não apareceu aviso de indisponibilidade.

