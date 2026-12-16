import { drawBingoArt } from './bingo-art.js?v=20261216-bingo-audit-3';
import { renderBingoPreview } from './export-renderer.js?v=20261216-bingo-audit-3';
const $ = (s, root = document) => root.querySelector(s);
const app = $('#app');
const toastEl = $('#toast');
const STORAGE = 'matchpoint.bingo.2027.v1';
const DRAFT_PREFIX = STORAGE + '.card.';
const STANDALONE_DRAFT = STORAGE + '.draft';
const LAST_DRAFT = STORAGE + '.last';
const ARCHIVED_DRAFTS = STORAGE + '.archived';
const ARCHIVE_PREFIX = STORAGE + '.saved.';
const TOKEN_PREFIX = 'matchpoint.bingo.editor.';
const languageKey = 'matchpoint.experiences.language';
let language = localStorageSafeGet(languageKey) === 'pt' ? 'pt' : 'en';
const copy = {
  en: {home:'THE 2027 EDITION', title:'Tennis<br><em>Bingo</em>', intro:'A new season. Endless possibilities. What’s on your 2027 tennis bingo card?', create:'Create your bingo card', resume:'Continue your card', noAccount:'No account required · Your draft stays in this browser', guide:'Your season,<br>your predictions.', guideText:'Pick the moments you believe in. Make room for chaos. Come back as the season unfolds and mark what happens.', pick:'Make your picks',pickText:'Choose a grid and draw from the library, or write your own.',play:'Follow the season',playText:'Mark predictions yourself and watch the lines come together.', share:'Share your card',shareText:'Make a share link or export it in the right shape for your feed.',maker:'CARD BUILDER / 2027',workspace:'Make your<br><em>own calls.</em>',workspaceText:'Your card saves automatically in this browser. Select a square to edit it.',readOnly:'You are viewing a shared card. Only its owner can edit or confirm predictions. Make your own copy to play.',duplicate:'Make my own copy',setup:'01 / THE SETUP',grid:'Grid size',category:'Card type', titleLabel:'Card title',author:'Your name or username (optional)',titlePlaceholder:'My tennis bingo',authorPlaceholder:'Your name',themes:'02 / THE LOOK',predictions:'03 / THE PICKS',pickCell:'Select a square on your card to edit it.',selected:'SQUARE',prediction:'Prediction',predictionPlaceholder:'Write a prediction…',type:'Confirmation type',objective:'Objective · verifiable event',subjective:'Subjective · your call',personal:'Personal · your own experience',delete:'Clear square',replace:'Surprise me',mark:'Mark as happened',unmark:'Undo confirmation',move:'Move square',up:'↑ Up',left:'← Left',right:'Right →',down:'Down ↓',search:'Search predictions',searchPlaceholder:'Search the library…',apply:'Select a square, then choose a prediction.',noResults:'No matching predictions.',random:'Randomise card',shuffle:'Shuffle squares',undo:'Undo',reset:'Start over',preview:'YOUR LIVE PREVIEW',editHint:'Select a square to edit',readonlyHint:'Shared view · read only',marked:'confirmed',lines:'complete lines',full:'FULL HOUSE!',none:'Tap a square, then mark it as happened.',manual:'All confirmations are manual. Objective events are not automatically verified.',history:'04 / ACTIVITY',noHistory:'Your confirmations and changes will appear here.',sharing:'05 / SAVE & SHARE',private:'Draft saved on this device. A public link only contains the card you choose to publish.',publish:'Create share link',saveLink:'Save changes to link',copyLink:'Copy public link',editLink:'Copy private editing link',lock:'Lock predictions',locked:'Predictions locked',lockInfo:'Locked predictions cannot be edited; you can still mark results.',story:'Instagram Story · 1080 × 1920',feed:'Instagram Feed · 1080 × 1350',square:'Square · 1080 × 1080',wide:'X / landscape · 1600 × 900',downloadBtn:'Download PNG',after:'YOUR TENNIS SEASON DOESN’T END HERE',afterTitle:'Keep the conversation going.',afterText:'Look back on your 2026, then follow the players and matches that matter to you with Match Time.',wrapped:'Explore your 2026 Wrapped',discover:'Discover Match Time',created:'Card ready. Make it yours.',saved:'Draft saved on this device.',copied:'Link copied.',savedLink:'Your shared card is up to date.',shareError:'Could not save your link. Your local draft is safe; please try again.',noClipboard:'Could not copy automatically. Select and copy the link shown.',conflict:'This card was changed elsewhere. Make a copy to keep your edits separate.',invalid:'This shared card could not be opened.',published:'Your public card is ready.',lockConfirm:'Lock these predictions? You can still mark results, but the predictions and layout cannot be edited later.',lockDone:'Predictions locked. You can keep tracking results.',resetConfirm:'Start over? Your current local draft will be replaced.',offline:'A connection is needed to create or update a share link.',exported:'Your PNG is ready.',exportError:'Could not export the image. Please try again.',selectFirst:'Select a square first.',emptyBoard:'Fill every square before creating a public link.',readonlyLabel:'Read-only shared card',undoDone:'Last edit undone.',resizeConfirm:'Changing the grid will remove squares outside the new size. Continue?',privateWarning:'This link gives editing access. Share it only with someone you trust.',manualMark:'Manually confirmed',openApp:'Open Match Time'},
  pt: {home:'EDIÇÃO 2027',title:'Tennis<br><em>Bingo</em>',intro:'Uma nova temporada. Infinitas possibilidades. O que entra na sua cartela de tênis para 2027?',create:'Criar minha cartela',resume:'Continuar minha cartela',noAccount:'Sem conta · Seu rascunho fica neste navegador',guide:'Sua temporada,<br>suas previsões.',guideText:'Escolha os momentos em que acredita. Abra espaço para o inesperado. Volte ao longo da temporada e marque o que aconteceu.',pick:'Faça suas escolhas',pickText:'Escolha a grade e use a biblioteca ou escreva suas próprias previsões.',play:'Acompanhe a temporada',playText:'Marque suas previsões e veja as linhas se completarem.',share:'Compartilhe sua cartela',shareText:'Crie um link ou exporte no formato certo para sua rede.',maker:'CRIE SUA CARTELA / 2027',workspace:'Suas previsões,<br><em>seu jogo.</em>',workspaceText:'Seu rascunho é salvo neste navegador. Selecione um quadrado para editar.',readOnly:'Você está vendo uma cartela compartilhada. Só quem a criou pode editar ou confirmar previsões. Crie sua cópia para jogar.',duplicate:'Criar minha cópia',setup:'01 / A CARTELA',grid:'Tamanho da grade',category:'Tipo de cartela',titleLabel:'Título da cartela',author:'Seu nome ou usuário (opcional)',titlePlaceholder:'Meu bingo de tênis',authorPlaceholder:'Seu nome',themes:'02 / O VISUAL',predictions:'03 / AS PREVISÕES',pickCell:'Selecione um quadrado para editá-lo.',selected:'QUADRADO',prediction:'Previsão',predictionPlaceholder:'Escreva uma previsão…',type:'Tipo de confirmação',objective:'Objetiva · acontecimento verificável',subjective:'Subjetiva · sua interpretação',personal:'Pessoal · sua experiência',delete:'Limpar quadrado',replace:'Surpreenda-me',mark:'Marcar como realizada',unmark:'Desfazer confirmação',move:'Mover quadrado',up:'↑ Acima',left:'← Esquerda',right:'Direita →',down:'Abaixo ↓',search:'Buscar previsões',searchPlaceholder:'Busque na biblioteca…',apply:'Selecione um quadrado e escolha uma previsão.',noResults:'Nenhuma previsão encontrada.',random:'Gerar cartela aleatória',shuffle:'Embaralhar',undo:'Desfazer',reset:'Começar de novo',preview:'PRÉVIA DA SUA CARTELA',editHint:'Selecione um quadrado para editar',readonlyHint:'Cartela compartilhada · somente leitura',marked:'confirmadas',lines:'linhas completas',full:'CARTELA COMPLETA!',none:'Selecione um quadrado e marque quando acontecer.',manual:'Todas as confirmações são manuais. Eventos objetivos não são verificados automaticamente.',history:'04 / HISTÓRICO',noHistory:'Suas confirmações e alterações aparecerão aqui.',sharing:'05 / SALVAR E COMPARTILHAR',private:'Rascunho salvo neste dispositivo. O link público contém somente a cartela que você publicar.',publish:'Criar link de compartilhamento',saveLink:'Salvar alterações no link',copyLink:'Copiar link público',editLink:'Copiar link privado de edição',lock:'Bloquear previsões',locked:'Previsões bloqueadas',lockInfo:'As previsões bloqueadas não podem ser editadas; você ainda pode marcar resultados.',story:'Instagram Stories · 1080 × 1920',feed:'Instagram Feed · 1080 × 1350',square:'Quadrado · 1080 × 1080',wide:'X / horizontal · 1600 × 900',downloadBtn:'Baixar PNG',after:'SUA TEMPORADA DE TÊNIS NÃO ACABA AQUI',afterTitle:'Continue a conversa.',afterText:'Relembre 2026 e acompanhe seus jogadores e partidas favoritos com o Match Time.',wrapped:'Explorar meu Wrapped 2026',discover:'Conhecer o Match Time',created:'Cartela pronta. Deixe com a sua cara.',saved:'Rascunho salvo neste dispositivo.',copied:'Link copiado.',savedLink:'Sua cartela compartilhada está atualizada.',shareError:'Não foi possível salvar o link. Seu rascunho local está seguro; tente novamente.',noClipboard:'Não foi possível copiar automaticamente. Selecione e copie o link exibido.',conflict:'Esta cartela foi alterada em outro lugar. Crie uma cópia para manter suas edições separadas.',invalid:'Não foi possível abrir esta cartela compartilhada.',published:'Seu link público está pronto.',lockConfirm:'Bloquear estas previsões? Você ainda poderá marcar resultados, mas não poderá alterar as previsões ou a grade.',lockDone:'Previsões bloqueadas. Você pode continuar acompanhando.',resetConfirm:'Começar de novo? O rascunho local atual será substituído.',offline:'É necessária uma conexão para criar ou atualizar um link.',exported:'Sua imagem PNG está pronta.',exportError:'Não foi possível exportar a imagem. Tente novamente.',selectFirst:'Selecione um quadrado primeiro.',emptyBoard:'Preencha todos os quadrados antes de criar um link público.',readonlyLabel:'Cartela compartilhada somente para leitura',undoDone:'Última alteração desfeita.',resizeConfirm:'Alterar a grade removerá os quadrados que não couberem. Continuar?',privateWarning:'Este link dá acesso à edição. Compartilhe apenas com pessoas de sua confiança.',manualMark:'Confirmada manualmente',openApp:'Abrir Match Time'}
};
Object.assign(copy.en,{
  presents:'MATCH TIME PRESENTS',rules:'THE RULES ARE YOURS',
  ticker:['PICK YOUR PREDICTIONS','FOLLOW THE SEASON','SHARE THE STORY ↗'],
  examples:['FIRST-TIME<br>CHAMPION','THE COMEBACK<br>OF THE YEAR','A NEW<br>WORLD NO. 1','MY FAVOURITE<br>GOES ALL THE WAY','✳','CHAOS<br>ON COURT','ONE MORE<br>','A NEW<br>RIVALRY','SEE YOU<br>COURTSIDE'],
  byline:'YOUR SEASON. YOUR CALL.',cardLabel:'Tennis bingo card',saving:'Saving link…',
  unsent:'Link saved. Save again to include your latest edits.',
  storageError:'Could not save this draft on this device. Keep this tab open and free up browser storage.'
});
Object.assign(copy.pt,{
  presents:'MATCH TIME APRESENTA',rules:'VOCÊ FAZ AS REGRAS',
  ticker:['FAÇA SUAS PREVISÕES','ACOMPANHE A TEMPORADA','COMPARTILHE SUA HISTÓRIA ↗'],
  examples:['PRIMEIRO<br>TÍTULO','A VIRADA<br>DO ANO','NOVO Nº 1<br>DO MUNDO','MEU FAVORITO<br>VAI ATÉ O FIM','✳','CAOS<br>EM QUADRA','MAIS UM<br>','NOVA<br>RIVALIDADE','ATÉ A<br>QUADRA'],
  byline:'SUA TEMPORADA. SEU PALPITE.',cardLabel:'Cartela de bingo de tênis',saving:'Salvando link…',
  unsent:'Link salvo. Salve novamente para incluir suas últimas edições.',
  storageError:'Não foi possível salvar o rascunho neste dispositivo. Mantenha a página aberta e libere espaço no navegador.'
});
const t = key => copy[language][key] || copy.en[key] || key;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => globalThis.crypto?.randomUUID?.() || `cell-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
function localStorageSafeGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function localStorageSafeSet(key, value) { try { localStorage.setItem(key,value); return localStorage.getItem(key) === value; } catch { return false; } }
function canStoreEditorToken() { const key=TOKEN_PREFIX+'probe.'+uid(); try { localStorage.setItem(key,'ok'); const valid=localStorage.getItem(key)==='ok'; localStorage.removeItem(key); return valid; } catch { return false; } }
function storageRequired() { return language==='pt' ? 'Ative o armazenamento neste navegador para criar um link e proteger seu acesso de edição.' : 'Enable browser storage to create a link and protect your editing access.'; }
function privateKeyWarning() { return language==='pt' ? 'Este navegador não conseguiu salvar sua chave privada. Copie o link privado de edição e guarde-o em segurança antes de fechar esta página.' : 'This browser could not save your private key. Copy the private editing link and keep it safe before closing this page.'; }
const themes = {
  club:{name:'The Tennis Club'}, clay:{name:'Clay Season'},
  grass:{name:'The Grass Court Diaries'}, hard:{name:'Hard Court Energy'},
  diary:{name:'My Tennis Diary'}, ticket:{name:'The Season Ticket'},
  love:{name:'Tennis, With Love'}, editorial:{name:'The Editorial Edition'},
  scoreboard:{name:'Match Point Scoreboard'}
};
// Keep old identifiers in stored cards: changing them would invalidate locked links.
const legacyThemes = { vintage:'club', slam:'love', minimal:'editorial' };
const visualTheme = key => legacyThemes[key] || key;
// Existing shared cards can retain discontinued themes, but new selections
// only offer the five aesthetics in the current collection.
const selectableThemes = ['club','clay','grass','hard','scoreboard'];
const editions = {club:'MEMBER EDITION',clay:'TERRE BATTUE',grass:'THE BRITISH SEASON',hard:'GAME ON / 2027',diary:'A SEASON IN NOTES',ticket:'ADMIT ONE / 2027',love:'A LOVE LETTER TO THE GAME',editorial:'THE TENNIS ISSUE',scoreboard:'SEASON 2027 / LIVE'};
const editionsPt = {club:'EDIÇÃO DE SÓCIO',clay:'TERRE BATTUE',grass:'TEMPORADA BRITÂNICA',hard:'EM JOGO / 2027',diary:'NOTAS DA TEMPORADA',ticket:'ENTRADA / 2027',love:'UMA CARTA DE AMOR AO TÊNIS',editorial:'EDIÇÃO TÊNIS',scoreboard:'TEMPORADA 2027 / AO VIVO'};
const phrases = ['A season of delusion.','In tennis we trust.',"Manifesting my favourite player's success.",'New season, same emotional damage.','Delusional until proven right.',"It's never just tennis."];
const themedPhrases = {
 club:{en:['A season at the club.','For the love of the game.','Every court has a story.'],pt:['Uma temporada no clube.','Pelo amor ao jogo.','Toda quadra tem uma história.']},
 grass:{en:['A summer written in grass.','Notes from the grass courts.','A little Wimbledon daydream.'],pt:['Um verão escrito na grama.','Notas das quadras de grama.','Um sonho de Wimbledon.']}
};
const phrasesPt = ['Uma temporada de esperança.','No tênis, a gente acredita.','Manifestando o sucesso do meu favorito.','Nova temporada, mesmas emoções.','Sonhando até o último ponto.','Nunca é só tênis.'];
const phraseOptions = () => [...(themedPhrases[visualTheme(state?.theme)]?.[language] || []), ...(language==='pt'?phrasesPt:phrases)];
const modes = {mixed:'Mixed Tennis',atp:'ATP',wta:'WTA',player:'Player-specific',slam:'Grand Slam',custom:'Custom'};
const categoryLabel=key=>({culture:language==='pt'?'Cultura':'Culture',personal:language==='pt'?'Pessoal':'Personal'}[key]||modeLabel(key)||key);
const modeLabel = (key) => language==='pt' ? ({mixed:'Tênis misto',player:'Jogador específico',custom:'Personalizada'}[key]||modes[key]) : modes[key];
// The library contains predictions, never claims about results. The type
// describes how a person can confirm a square; no automated verification is implied.
const entries = [
 ['slam','objective','A first-time Grand Slam champion','Uma pessoa conquista seu primeiro Grand Slam'],
 ['slam','objective','An unseeded player reaches a Grand Slam final','Uma pessoa sem cabeça de chave chega à final de um Grand Slam'],
 ['slam','objective','A teenager reaches a Grand Slam semifinal','Um adolescente chega à semifinal de um Grand Slam'],
 ['slam','objective','A player wins back-to-back Grand Slams','Uma pessoa vence Grand Slams consecutivos'],
 ['slam','objective','A Grand Slam final goes to five sets','Uma final de Grand Slam tem cinco sets'],
 ['slam','objective','A Grand Slam final goes to a deciding set','Uma final de Grand Slam vai ao set decisivo'],
 ['slam','objective','A qualifier reaches a Grand Slam quarterfinal','Um atleta do qualifying chega às quartas de um Grand Slam'],
 ['slam','objective','A doubles team wins its first major together','Uma dupla vence seu primeiro major junta'],
 ['slam','objective','A wild card reaches a Grand Slam fourth round','Um convidado chega às oitavas de um Grand Slam'],
 ['slam','objective','A Grand Slam final features two first-time finalists','Uma final de Grand Slam reúne dois estreantes em finais'],
 ['slam','objective','A defending champion reaches another final','Um atual campeão chega a outra final'],
 ['slam','objective','A player saves match point en route to a major title','Um campeão de major salva match point na campanha'],
 ['slam','objective','A Grand Slam semifinal goes to a deciding set','Uma semifinal de Grand Slam vai ao set decisivo'],
 ['slam','objective','Two players from the same country meet in a major final','Dois atletas do mesmo país se enfrentam em uma final de major'],
 ['slam','objective','A player wins a major without dropping a set','Uma pessoa vence um major sem perder sets'],
 ['slam','objective','A player reaches a first Grand Slam final','Uma pessoa chega à sua primeira final de Grand Slam'],
 ['slam','objective','A Grand Slam champion wins a deciding-set tiebreak','Um campeão de Grand Slam vence um tie-break no set decisivo'],
 ['slam','objective','A doubles final reaches a match tiebreak','Uma final de duplas chega ao match tie-break'],
 ['slam','objective','A former champion reaches a major quarterfinal','Um ex-campeão chega às quartas de um major'],
 ['slam','objective','A Grand Slam final lasts more than three hours','Uma final de Grand Slam dura mais de três horas'],
 ['atp','objective','A new ATP world No. 1','Um novo número 1 do mundo na ATP'],
 ['atp','objective','An ATP player wins a first tour-level title','Um jogador conquista seu primeiro título ATP'],
 ['atp','objective','A player enters the ATP top 10 for the first time','Um jogador entra no top 10 da ATP pela primeira vez'],
 ['atp','objective','An ATP player wins titles on two surfaces','Um jogador vence títulos em duas superfícies'],
 ['atp','objective','A player outside the ATP top 20 wins a Masters 1000','Um jogador fora do top 20 vence um Masters 1000'],
 ['atp','objective','An ATP final goes to a deciding-set tiebreak','Uma final da ATP vai ao tie-break do set decisivo'],
 ['wta','objective','A new WTA world No. 1','Uma nova número 1 do mundo na WTA'],
 ['wta','objective','A WTA player wins a first tour-level title','Uma jogadora conquista seu primeiro título WTA'],
 ['wta','objective','A player enters the WTA top 10 for the first time','Uma jogadora entra no top 10 da WTA pela primeira vez'],
 ['wta','objective','A WTA player wins titles on two surfaces','Uma jogadora vence títulos em duas superfícies'],
 ['wta','objective','A player outside the WTA top 20 wins a WTA 1000','Uma jogadora fora do top 20 vence um WTA 1000'],
 ['wta','objective','A WTA final goes to a deciding-set tiebreak','Uma final da WTA vai ao tie-break do set decisivo'],
 ['player','objective','{player} wins a tour-level title','{player} conquista um título do circuito'],
 ['player','objective','{player} reaches a Grand Slam quarterfinal','{player} chega às quartas de um Grand Slam'],
 ['player','objective','{player} reaches a career-high ranking','{player} atinge sua melhor posição no ranking'],
 ['player','objective','{player} wins a match after saving match point','{player} vence uma partida após salvar match point'],
 ['player','objective','{player} wins a title on a new surface','{player} conquista um título em uma nova superfície'],
 ['player','objective','{player} reaches a tour-level final','{player} chega a uma final do circuito'],
 ['player','objective','{player} reaches a Grand Slam semifinal','{player} chega à semifinal de um Grand Slam'],
 ['player','objective','{player} wins a match in a deciding-set tiebreak','{player} vence um tie-break no set decisivo'],
 ['player','objective','{player} defeats a top-10 opponent','{player} vence uma pessoa do top 10'],
 ['player','objective','{player} wins a title on clay','{player} conquista um título no saibro'],
 ['player','objective','{player} wins a title on grass','{player} conquista um título na grama'],
 ['player','objective','{player} wins a title on a hard court','{player} conquista um título na quadra dura'],
 ['player','objective','{player} reaches the fourth round of a major','{player} chega às oitavas de um major'],
 ['player','objective','{player} wins a match after losing the first set','{player} vence uma partida após perder o primeiro set'],
 ['player','objective','{player} reaches a doubles final','{player} chega a uma final de duplas'],
 ['player','objective','{player} reaches two tour-level finals','{player} chega a duas finais do circuito'],
 ['player','objective','{player} wins a Grand Slam match without dropping a set','{player} vence uma partida de Grand Slam sem perder sets'],
 ['player','objective','{player} reaches a final after winning a deciding set','{player} chega a uma final após vencer um set decisivo'],
 ['player','objective','{player} wins a match in under an hour','{player} vence uma partida em menos de uma hora'],
 ['player','objective','{player} wins a match lasting over three hours','{player} vence uma partida com mais de três horas'],
 ['player','objective','{player} reaches the semifinals at two events','{player} chega às semifinais de dois torneios'],
 ['player','objective','{player} plays a match against the world No. 1','{player} enfrenta o número 1 do mundo'],
 ['player','objective','{player} wins a singles match at a team event','{player} vence uma partida de simples em um torneio por equipes'],
 ['player','objective','{player} wins a tournament as an unseeded player','{player} vence um torneio sem ser cabeça de chave'],
 ['player','objective','{player} returns from injury to win a match','{player} volta de lesão e vence uma partida'],
 ['player','objective','{player} wins a match against a former major champion','{player} vence um ex-campeão de major'],
 ['culture','subjective','Tennis social media has a collective meltdown','A comunidade de tênis nas redes surta coletivamente'],
 ['culture','subjective','A press conference becomes a viral meme','Uma entrevista coletiva vira meme'],
 ['culture','subjective','A new tennis fashion moment goes viral','Um look do tênis viraliza'],
 ['culture','subjective','A player becomes an unexpected fan favourite','Uma pessoa vira favorita inesperada dos fãs'],
 ['culture','subjective','A controversial umpire call dominates the conversation','Uma decisão polêmica da arbitragem domina as conversas'],
 ['culture','subjective','A new rivalry takes over the conversation','Uma nova rivalidade domina as conversas'],
 ['culture','subjective','A comeback becomes the story of the week','Uma virada vira o assunto da semana'],
 ['personal','personal','I attend a tennis tournament in person','Eu assisto a um torneio presencialmente'],
 ['personal','personal','I discover a new favourite player','Eu descubro um novo jogador favorito'],
 ['personal','personal','I watch an entire Grand Slam final','Eu assisto a uma final de Grand Slam inteira'],
 ['personal','personal','I start playing tennis','Eu começo a jogar tênis'],
 ['personal','personal','I watch more WTA matches','Eu assisto a mais partidas da WTA'],
 ['personal','personal','I convince someone to become a tennis fan','Eu convenço alguém a gostar de tênis'],
 ['personal','personal','I watch a match on a new surface','Eu assisto a uma partida em uma nova superfície']
].map(([category,kind,en,pt],index)=>({id:`library-${index}`,category,kind,en,pt}));

// Theme suggestions are additions, never replacements for a saved card. They
// use the existing categories so shared cards retain the same schema.
const themedEntries = [
 ['grass','slam','objective','A Wimbledon match goes to a deciding-set tiebreak','Uma partida de Wimbledon chega ao tie-break do set decisivo'],
 ['grass','slam','objective','A first-time Wimbledon finalist','Uma pessoa chega à sua primeira final de Wimbledon'],
 ['grass','slam','objective','A wildcard reaches the Wimbledon fourth round','Um convidado chega às oitavas de Wimbledon'],
 ['grass','slam','objective','A Wimbledon champion saves a match point during the tournament','Uma pessoa campeã de Wimbledon salva match point durante o torneio'],
 ['grass','personal','personal','I watch a grass-court match with someone special','Eu assisto a uma partida na grama com alguém especial'],
 ['grass','personal','personal','I discover a favourite grass-court match','Eu descubro uma partida favorita na grama'],
 ['grass','personal','personal','I keep a memory from the grass-court season','Eu guardo uma lembrança da temporada de grama'],
 ['grass','personal','personal','I watch a Wimbledon doubles match','Eu assisto a uma partida de duplas em Wimbledon'],
 ['grass','culture','subjective','A grass-court comeback becomes a favourite memory','Uma virada na grama vira uma lembrança favorita'],
 ['grass','culture','subjective','A Wimbledon outfit becomes a talking point','Um look de Wimbledon vira assunto'],
 ['grass','culture','subjective','Strawberries and cream become part of the match-day mood','Morangos com creme entram no clima do dia de jogo'],
 ['grass','slam','objective','A rain delay changes the Centre Court schedule','Uma chuva muda a programação da quadra central'],
 ['grass','culture','subjective','Centre Court delivers a day of drama','A quadra central entrega um dia de drama'],
 ['grass','slam','objective','A five-set grass-court thriller keeps everyone watching','Uma maratona de cinco sets na grama prende todo mundo'],
 ['grass','player','objective','A grass-court specialist makes a deep run','Uma especialista em grama faz uma grande campanha'],
 ['grass','culture','subjective','Wimbledon whites inspire an outfit obsession','O branco de Wimbledon inspira uma obsessão por looks'],
 ['grass','culture','subjective','A Royal Box sighting catches your eye','Uma aparição na Royal Box chama sua atenção'],
 ['grass','slam','objective','An unexpected Wimbledon upset changes the draw','Uma zebra inesperada muda a chave de Wimbledon'],
 ['grass','slam','objective','A serve-and-volley point wins the crowd','Um ponto de saque e voleio conquista a torcida'],
 ['grass','slam','objective','A match is played under the Centre Court roof','Uma partida acontece sob o teto da quadra central'],
 ['grass','culture','subjective','A British crowd favourite gets a warm welcome','Um favorito da torcida britânica recebe uma grande recepção'],
 ['grass','slam','objective','A dramatic tiebreak decides a grass-court match','Um tie-break dramático decide uma partida na grama'],
 ['grass','personal','personal','I check the London weather before a match','Eu confiro a previsão do tempo em Londres antes do jogo'],
 ['grass','personal','personal','I fall in love with grass-court season all over again','Eu me apaixono pela temporada de grama outra vez'],
 ['grass','culture','subjective','A Wimbledon moment makes me miss tennis when it ends','Um momento de Wimbledon me faz sentir falta do tênis quando acaba'],
 ['grass','slam','objective','Centre Court gives a standing ovation','A quadra central aplaude de pé'],
 ['grass','culture','subjective','A classic Wimbledon moment becomes a favourite memory','Um momento clássico de Wimbledon vira uma lembrança favorita'],
 ['grass','slam','objective','A grass-court masterclass changes expectations','Uma aula de tênis na grama muda as expectativas'],
 ['grass','personal','personal','I plan a grass-court match around my day','Eu organizo meu dia para assistir a uma partida na grama'],
 ['grass','personal','personal','I feel a little Wimbledon withdrawal after the final','Eu sinto falta de Wimbledon depois da final'],
 ['club','personal','personal','I play tennis with a friend','Eu jogo tênis com uma pessoa amiga'],
 ['club','personal','personal','I discover a tournament tradition','Eu descubro uma tradição de um torneio'],
 ['club','personal','personal','I watch a doubles match from start to finish','Eu assisto a uma partida de duplas do início ao fim'],
 ['club','personal','personal','I introduce someone to a favourite tennis match','Eu apresento uma partida favorita de tênis a alguém'],
 ['club','culture','subjective','A doubles team becomes a crowd favourite','Uma dupla conquista a torcida'],
 ['club','culture','subjective','A long rally becomes a season highlight','Um rali longo vira um destaque da temporada'],
 ['club','personal','personal','I return to a favourite tennis court','Eu volto a uma quadra de tênis favorita'],
 ['club','personal','personal','I follow a tournament from the first round','Eu acompanho um torneio desde a primeira rodada']
].map(([theme,category,kind,en,pt],index)=>({id:`theme-${theme}-${index}`,theme,category,kind,en,pt}));
entries.push(...themedEntries);

let publishing=false, draftFailed=false;
let state = null, selected = 0, undoStack = [], cardId = null, version = null, editToken = null, tokenEphemeral = false, locked = false, readOnly = false, started = false, dirty = false, focusSnapshot = null, dragIndex = null;
const defaultTitle = () => language === 'pt' ? 'Meu bingo de tênis' : 'My tennis bingo';
const clone = value => JSON.parse(JSON.stringify(value));
const blankCell = () => ({id:uid(),text:'',category:'custom',kind:'subjective',marked:false});
function validState(value) {
  if (!value || value.schema !== 1 || ![3,4,5].includes(value.size) || !Object.hasOwn(modes,value.mode) || !Object.hasOwn(themes,visualTheme(value.theme)) || !Array.isArray(value.cells) || value.cells.length !== value.size ** 2) return false;
  if (typeof value.title !== 'string' || value.title.length > 60 || typeof value.author !== 'string' || value.author.length > 40 || (value.player !== undefined && (typeof value.player !== 'string' || value.player.length > 60)) || !Array.isArray(value.history)) return false;
  if (value.phrase !== undefined && (typeof value.phrase !== 'string' || value.phrase.length > 120)) return false;
  if (value.decorations !== undefined && typeof value.decorations !== 'boolean') return false;
  return value.cells.every(c => c && typeof c.id === 'string' && c.id.length <= 64 && typeof c.text === 'string' && c.text.length <= 140 && ['slam','atp','wta','player','culture','personal','custom'].includes(c.category) && ['objective','subjective','personal'].includes(c.kind) && typeof c.marked === 'boolean');
}
function readDraft(key) { try { const draft=JSON.parse(localStorageSafeGet(key)||'null'); return validState(draft?.data) ? draft : null; } catch { return null; } }
function draftKey(id) { return id ? DRAFT_PREFIX+id : STANDALONE_DRAFT; }
function legacyDraft() {
  const old=readDraft(STORAGE); if(!old)return null;
  // Keep the legacy copy until a new-format copy has been saved; never
  // overwrite a newer draft if an older app version left the key behind.
  const key=draftKey(old.cardId); if(!readDraft(key))localStorageSafeSet(key,JSON.stringify(old));
  return old;
}
function restoreDraft(id) {
  const legacy=legacyDraft();
  if(id!==undefined) return readDraft(draftKey(id)) || (legacy?.cardId===id ? legacy : null);
  const last=localStorageSafeGet(LAST_DRAFT);
  if(last && (last===STANDALONE_DRAFT || last.startsWith(DRAFT_PREFIX))) { const draft=readDraft(last); if(draft)return draft; }
  return legacy || readDraft(STANDALONE_DRAFT);
}
function archivedDrafts() {
  try { const keys=JSON.parse(localStorageSafeGet(ARCHIVED_DRAFTS)||'[]'); return Array.isArray(keys)?keys.filter(key=>typeof key==='string'&&key.startsWith(ARCHIVE_PREFIX)&&readDraft(key)):[]; } catch { return []; }
}
// Never discard an existing unpublished card when starting or duplicating another.
function archiveStandalone() {
  const draft=readDraft(STANDALONE_DRAFT); if(!draft)return true;
  const key=ARCHIVE_PREFIX+uid(), keys=archivedDrafts();
  if(!localStorageSafeSet(key,JSON.stringify(draft)))return false;
  if(!localStorageSafeSet(ARCHIVED_DRAFTS,JSON.stringify([...keys,key]))) { try{localStorage.removeItem(key)}catch{} return false; }
  return true;
}
function archiveFailure() { message(language==='pt'?'Não foi possível preservar a cartela existente. Libere espaço no navegador e tente novamente.':'Could not preserve the existing card. Free browser storage and try again.'); }
function saveDraft() {
  if(!state || readOnly)return;
  const key=draftKey(cardId),data=JSON.stringify({data:state,cardId,version,locked,dirty});
  draftFailed=!localStorageSafeSet(key,data) || !localStorageSafeSet(LAST_DRAFT,key);
  const status=$('#b-draft-status');
  if(status)status.textContent=draftStatus();
  if(draftFailed)message(t('storageError'));
}
function draftStatus(){
 if(readOnly)return t('readonlyLabel');
 if(draftFailed)return t('storageError');
 if(locked)return t('lockInfo');
 return t('private');
}
function message(value) { toastEl.textContent=value; toastEl.classList.add('show'); clearTimeout(message.timer); message.timer=setTimeout(()=>toastEl.classList.remove('show'),4500); }
function addHistory(action,detail='') { state.history.push({at:new Date().toISOString(),action:action.slice(0,40),detail:String(detail).slice(0,160)}); state.history=state.history.slice(-100); }
function snapshot() { if (!state || readOnly) return; undoStack.push(clone(state)); if(undoStack.length>30) undoStack.shift(); }
function change(action,detail, fn) { if(readOnly) return; snapshot(); fn(); clearExport(); if(action)addHistory(action,detail); dirty=true; saveDraft(); render(); }
function enabledEntries() {
  const matches=entries.filter(e => {
    if(e.theme && e.theme!==visualTheme(state.theme)) return false;
    if (state.mode==='custom') return true;
    if (state.mode==='player') return ['player','slam','culture','personal'].includes(e.category);
    if (state.mode==='slam') return e.category==='slam' || e.category==='personal';
    if (state.mode==='atp') return ['atp','slam','culture','personal'].includes(e.category);
    if (state.mode==='wta') return ['wta','slam','culture','personal'].includes(e.category);
    return e.category!=='player' || !!state.player?.trim();
  });
  // Keep the entire relevant library searchable; bring themed ideas forward.
  return matches.sort((a,b)=>Number(!!b.theme)-Number(!!a.theme));
}
function randomise(list) { const result=[...list]; for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result; }
function entryText(e) { return e[language].replaceAll('{player}', state?.player?.trim() || (language==='pt'?'Seu jogador favorito':'Your favourite player')); }
function makeCell(e) { return {id:uid(),text:entryText(e).slice(0,140),category:e.category,kind:e.kind,marked:false}; }
function newState() { return {schema:1,title:defaultTitle(),author:'',phrase:'',decorations:true,size:3,mode:'mixed',theme:'club',cells:randomise(entries.filter(e=>e.category!=='player' && e.theme!=='grass')).slice(0,9).map(makeCell),history:[]}; }
function makeBoard() {
  const pool=enabledEntries(); let list;
  if(state.mode==='player') {
    const count=state.size**2, wanted=Math.ceil(count*.6);
    const specific=randomise(pool.filter(e=>e.category==='player')).slice(0,wanted);
    const other=randomise(pool.filter(e=>e.category!=='player')).slice(0,count-specific.length);
    list=randomise([...specific,...other]);
  } else if(['club','grass'].includes(visualTheme(state.theme))) {
    const themed=randomise(pool.filter(e=>e.theme));
    const other=randomise(pool.filter(e=>!e.theme));
    list=[...themed,...other];
  } else list=randomise(pool);
  return Array.from({length:state.size**2},(_,i)=>list[i]?makeCell(list[i]):blankCell());
}
const brandIcon='<span class="app-brand-icon" aria-hidden="true"></span>';
function branded(text){return esc(text).replace(/Match Time/g,`${brandIcon} Match Time`)}
function showHome() {
  const latestDraft=restoreDraft(), hasDraft=!!latestDraft, hasStandalone=!!restoreDraft(null), saved=archivedDrafts();
  app.innerHTML=`<section class="bingo-hero"><div class="bingo-hero-copy"><div class="bingo-kicker">${brandIcon} &nbsp; ${t('presents')} &nbsp; / &nbsp; ${t('home')}</div><h1>${t('title')}</h1><p class="bingo-intro">${t('intro')}</p><div class="bingo-hero-actions"><button class="bingo-primary" data-action="start">${t('create')} <span aria-hidden="true">↗</span></button>${hasDraft?`<button class="bingo-secondary" data-action="resume">${t('resume')}</button>`:''}${hasStandalone&&latestDraft?.cardId?`<button class="bingo-secondary" data-action="resume-standalone">${language==='pt'?'Continuar cartela não publicada':'Continue unpublished card'}</button>`:''}${saved.map(key=>`<button class="bingo-secondary" data-action="resume-saved" data-value="${esc(key)}">${language==='pt'?'Abrir cartela salva':'Open saved card'} · ${esc(readDraft(key)?.data.title||'Bingo')}</button>`).join('')}</div><p class="bingo-hero-note">${t('noAccount')}</p></div><div class="bingo-hero-art" aria-hidden="true"><div class="bingo-preview-head"><strong>tennis bingo</strong><span>${language==='pt'?'EDIÇÃO<br>2027':'THE 2027<br>EDITION'} ✳</span></div><div class="bingo-hero-grid">${t('examples').map((label,i)=>`<span>${label}${i===6?brandIcon+' MATCH TIME':''}</span>`).join('')}</div></div></section><div class="bingo-ticker">${t('ticker').map((label,i)=>`<span>0${i+1} / ${label}</span>`).join('')}</div><section class="bingo-explainer"><div><div class="bingo-kicker">${t('rules')}</div><h2>${t('guide')}</h2><p>${t('guideText')}</p></div><div class="bingo-steps"><div class="bingo-step"><span>01</span><div><strong>${t('pick')}</strong><p>${t('pickText')}</p></div></div><div class="bingo-step"><span>02</span><div><strong>${t('play')}</strong><p>${t('playText')}</p></div></div><div class="bingo-step"><span>03</span><div><strong>${t('share')}</strong><p>${t('shareText')}</p></div></div></div></section>`;
}
function linesComplete() { const n=state.size,c=state.cells;let count=0;for(let r=0;r<n;r++)if(Array.from({length:n},(_,i)=>c[r*n+i]).every(x=>x.marked&&x.text.trim()))count++;for(let col=0;col<n;col++)if(Array.from({length:n},(_,i)=>c[i*n+col]).every(x=>x.marked&&x.text.trim()))count++;if(Array.from({length:n},(_,i)=>c[i*n+i]).every(x=>x.marked&&x.text.trim()))count++;if(Array.from({length:n},(_,i)=>c[i*n+n-i-1]).every(x=>x.marked&&x.text.trim()))count++;return count; }
function kindLabel(k){return t(k)}
function formatDate(value){const date=new Date(value);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat(language==='pt'?'pt-BR':'en',{day:'2-digit',month:'short'}).format(date);}
// An export preference belongs to the editor, not the shared card or undo history.
const exportFormats={story:[1080,1920],feed:[1080,1350],square:[1080,1080],wide:[1600,900]};
let selectedFormat='story';
let frameObserver;

function downloadControls(){
 const options=Object.keys(exportFormats).map(format=>
   `<option value="${format}" ${format===selectedFormat?'selected':''}>${t(format)}</option>`
 ).join('');
 return `<div class="bingo-export-controls">
   <select class="bingo-control" id="b-format" aria-label="${language==='pt'?'Formato do PNG':'PNG format'}">${options}</select>
   <button class="bingo-primary" data-action="download">${t('downloadBtn')} ↓</button>
 </div>`;
}

// Use the same intrinsic layout for every screen. Only the surrounding frame
// scales on resize, so fitting never depends on the phone's viewport width.
function sizePreview(){
 const frame=$('.bingo-format-frame');
 if(!frame)return;
 const [width]=exportFormats[selectedFormat];
 const scale=()=>frame.style.setProperty('--preview-scale',frame.getBoundingClientRect().width/width);
 frameObserver?.disconnect();
 scale();
 fitArtwork(frame);
 if(typeof ResizeObserver!=='undefined'){
   frameObserver=new ResizeObserver(scale);
   frameObserver.observe(frame);
 }
}

// Fit only overflowing entries. Batch reads and writes so a full 5×5 card
// costs one layout per search step, not one per prediction per step.
function fitArtwork(frame){
 const labels=frame.querySelectorAll('.bingo-card-title,.bingo-card-byline,.bingo-card-phrase,.bingo-cell span');
 for(const node of labels){
   if(/\S{13,}/u.test(node.textContent))node.style.overflowWrap='anywhere';
 }
 const fits=node=>node.scrollWidth<=node.clientWidth && node.scrollHeight<=node.clientHeight;
 let search=Array.from(labels).filter(node=>!fits(node)).map(node=>({
   node,low:1,high:Math.ceil(parseFloat(getComputedStyle(node).fontSize))-1
 }));
 while(search.length){
   for(const item of search){
     item.mid=Math.ceil((item.low+item.high)/2);
     item.node.style.fontSize=item.mid+'px';
   }
   for(const item of search){
     if(fits(item.node))item.low=item.mid;
     else item.high=item.mid-1;
   }
   search=search.filter(item=>{
     if(item.low<item.high)return true;
     item.node.style.fontSize=item.low+'px';
     return false;
   });
 }
}

function chooseFormat(value){
 if(!Object.hasOwn(exportFormats,value)||selectedFormat===value)return;
 selectedFormat=value;
 clearExport();
 updatePreview(false);
}

function stageHTML(key,format){
 const n=state.size,decor=state.decorations!==false;
 const decorations={club:'✦',clay:'〰',grass:'✿',hard:'27 /',diary:'✎',ticket:'№ 2027',love:'♥',editorial:'Nº 27',scoreboard:'●'};
 const ornament=decor?`<span class="bingo-card-decoration" aria-hidden="true">${decorations[key]}</span>`:'';
 const [width,height]=exportFormats[format];
 return `<div class="bingo-export-stage" data-format="${format}" data-theme="${key}" style="width:${width}px;height:${height}px" lang="${language==='pt'?'pt-BR':'en'}">
 <div class="bingo-preview theme-${key}" data-decor="${decor?'on':'off'}"><div class="bingo-card-overline"><span class="brand-inline">${brandIcon} MATCH TIME</span><span>${(language==='pt'?editionsPt:editions)[key]}</span>${format==='wide'?ornament:''}</div>
 <div class="bingo-card-heading"><div class="bingo-card-edition">${esc(themes[key].name.toUpperCase())}</div><div class="bingo-card-title">${esc(state.title?.trim()?state.title:defaultTitle())}</div><div class="bingo-card-byline">${state.author?esc(state.author):t('byline')}</div>${state.phrase?`<div class="bingo-card-phrase">${esc(state.phrase)}</div>`:''}${format==='wide'?'':ornament}</div>
 <div class="bingo-grid" data-size="${n}" style="--grid:${n}" role="group" aria-label="${t('cardLabel')}">${state.cells.map((c,i)=>`<button type="button" class="bingo-cell ${c.marked?'is-done':''} ${!c.text?'empty':''} ${n%2&&i===Math.floor(n*n/2)?'is-center':''}" aria-pressed="${i===selected}" aria-label="${i+1}. ${esc(c.text||t('predictionPlaceholder'))}${c.marked?', '+esc(t('manualMark')):''}" data-index="${i}" data-action="select" draggable="${!readOnly&&!locked}"><span>${esc(c.text||'+')}</span></button>`).join('')}</div>
 <div class="bingo-card-foot bingo-card-signature"><a class="bingo-card-download" href="https://apps.apple.com/br/app/match-time/id6821471967" target="_blank" rel="noopener noreferrer">${brandIcon}<span>DOWNLOAD MATCH TIME</span></a><a class="bingo-card-social" href="https://x.com/appmatchtime" target="_blank" rel="noopener noreferrer">@appmatchtime</a></div></div></div>`;
}
function previewHTML(){
 const n=state.size,done=state.cells.filter(c=>c.marked&&c.text.trim()).length;
 const [width,height]=exportFormats[selectedFormat];
 return `<div class="bingo-preview-top"><span>${t('preview')}</span><span>${readOnly?t('readonlyHint'):t('editHint')}</span></div>
 <div class="bingo-format-frame" style="--aspect:${width/height};aspect-ratio:${width}/${height}">
 <div class="bingo-format-scale">${stageHTML(visualTheme(state.theme),selectedFormat)}</div></div>
 <div class="bingo-progress"><strong>${done} / ${n*n}</strong> ${t('marked')} <span>·</span><strong>${linesComplete()}</strong> ${t('lines')}${done===n*n?`<strong>✳ ${t('full')}</strong>`:''}</div><p class="bingo-hero-note">${t('manual')}</p>`;
}
function themeGallery(lockContent){
 return `<div class="theme-gallery">${selectableThemes.map(key=>{const item=themes[key];return `<button type="button" class="theme-option" aria-pressed="${visualTheme(state.theme)===key}" data-action="theme" data-value="${key}" ${lockContent?'disabled':''}><span class="theme-mini theme-${key}" data-theme="${key}" aria-hidden="true"><span class="mini-head">2027 / TENNIS</span><span class="mini-title">BINGO</span><span class="mini-grid">${Array.from({length:9},()=>'<i></i>').join('')}</span><span class="mini-foot">MATCH TIME</span></span><span class="theme-option-name">${esc(item.name)}</span></button>`;}).join('')}</div>`;
}
// Thumbnails use the same 4:5 stage and type fitting as the feed download.
// Cache just the current five images. Selecting a square or switching theme
// doesn't change their contents, and typing never repaints all five per key.
let galleryKey='',galleryImages=new Map();
function showThumbnail(target,blob){
 const image=new Image();
 const url=URL.createObjectURL(blob);
 image.alt='';image.className='theme-mini-art';
 image.onload=image.onerror=()=>URL.revokeObjectURL(url);
 image.src=url;
 target.querySelector('.theme-mini-art')?.remove();
 target.append(image);
}
function renderThemeThumbnails(){
 clearTimeout(updatePreview.thumbnailTimer);
 const targets=document.querySelectorAll('.theme-mini[data-theme]');
 if(!targets.length||typeof Image==='undefined')return;
 const key=JSON.stringify([language,state.title,state.author,state.phrase,state.decorations,state.size,state.cells.map(c=>[c.text,c.marked])]);
 if(key===galleryKey){
   for(const target of targets){
     const image=galleryImages.get(target.dataset.theme);
     if(image)showThumbnail(target,image);
   }
   return;
 }
 galleryKey=key;
 const images=galleryImages=new Map();
 const [width,height]=exportFormats.feed;
 const holder=document.createElement('div');
 holder.inert=true;
 holder.style.cssText='position:fixed;left:-2000px;top:0;visibility:hidden;pointer-events:none';
 holder.innerHTML=selectableThemes.map(theme=>stageHTML(theme,'feed')).join('');
 document.body.append(holder);
 try{
   fitArtwork(holder);
   for(const stage of holder.children){
     const theme=stage.dataset.theme;
     // The renderer snapshots geometry synchronously before awaiting assets.
     renderBingoPreview(stage,{width,height,language,scale:.4}).then(blob=>{
       if(galleryImages!==images)return;
       images.set(theme,blob);
       const target=$('.theme-mini[data-theme="'+theme+'"]');
       if(target)showThumbnail(target,blob);
     }).catch(()=>{
       // Keep a canvas fallback for browsers that cannot rasterize SVG.
       if(galleryImages!==images)return;
       const target=$('.theme-mini[data-theme="'+theme+'"]');
       if(!target||!ensureExportBrand(()=>{},()=>{}))return;
       try{
         const canvas=document.createElement('canvas');canvas.width=432;canvas.height=540;
         const ctx=canvas.getContext('2d');ctx.scale(.4,.4);
         drawBingoArt(ctx,{...state,theme},{width,height,brandImage:exportBrandIcon,language});
         canvas.className='theme-mini-art';target.append(canvas);
       }catch{/* The CSS illustration remains available. */}
     });
   }
 }finally{holder.remove();}
}

function historyLabel(action){if(language!=='pt')return action;return ({'Changed grid':'Grade alterada','Changed theme':'Tema alterado','Unmarked':'Marcação desfeita','Manually confirmed':'Confirmada manualmente','Cleared square':'Quadrado limpo','Changed prediction':'Previsão alterada','Randomised card':'Cartela gerada','Shuffled squares':'Quadrados embaralhados','Moved square':'Quadrado movido','Undid change':'Alteração desfeita','Edited card':'Cartela editada','Changed decorations':'Decoração alterada','Changed phrase':'Frase alterada','Changed type':'Tipo alterado','Changed confirmation type':'Tipo de confirmação alterado','Deleted public link':'Link público excluído'})[action]||action;}
function historyDetail({action,detail}){
 if(action==='Changed type' && Object.hasOwn(modes,detail))return modeLabel(detail);
 if(action==='Changed confirmation type' && ['personal','objective','subjective'].includes(detail))return t(detail);
 return detail;
}
function render(){
 const lang=$('#lang');
 lang?.setAttribute?.('aria-label',language==='pt'?'Mudar idioma':'Change language');
 const nav=$('.bingo-masthead nav');
 nav?.setAttribute?.('aria-label',language==='pt'?'Experiências':'Experiences');
 const label=$('.bingo-brand small');
 if(label)label.textContent=language==='pt'?'CLUBE DE FÃS DE TÊNIS':'THE TENNIS FAN CLUB';
 $('.bingo-brand')?.setAttribute?.('aria-label',language==='pt'?'Experiências do Match Time':'Match Time experiences');
 const calendar=$('#bingo-calendar');
 if(calendar)calendar.textContent=language==='pt'?'Calendário 2027':'2027 calendar (PT)';
 const downloadAppLabel=document.querySelector('#download-app-label');if(downloadAppLabel)downloadAppLabel.textContent=language==='pt'?'BAIXAR MATCH TIME':'DOWNLOAD MATCH TIME';
 if(!started||!state){showHome();return;}
 selected=Math.min(selected,state.cells.length-1);
 const c=state.cells[selected], lockContent=locked||readOnly;
 const hist=state.history.slice(-8).reverse().map(h=>`<li><time>${esc(formatDate(h.at))}</time>${esc(historyLabel(h.action))}${h.detail?` · ${esc(historyDetail(h))}`:''}</li>`).join('');
 app.innerHTML=`<div class="bingo-workspace"><div class="bingo-workspace-head"><div><div class="bingo-kicker">✳ &nbsp; ${t('maker')}</div><h1>${t('workspace')}</h1></div><p>${readOnly?t('readonlyLabel'):draftFailed?t('storageError'):t('workspaceText')}</p></div>${readOnly?`<div class="bingo-readonly">${t('readOnly')} <button class="bingo-action" style="color:#17331e;border-color:#34583b;margin-left:8px" data-action="duplicate">${t('duplicate')}</button></div>`:''}<div class="bingo-layout"><div class="bingo-editor"><section class="bingo-group"><h2>${t('setup')}</h2><label class="bingo-label">${t('grid')}</label><div class="bingo-inline bingo-size">${[3,4,5].map(n=>`<button class="bingo-choice" aria-pressed="${state.size===n}" data-action="size" data-value="${n}" ${lockContent?'disabled':''}>${n} × ${n}</button>`).join('')}</div><label class="bingo-label" for="b-mode">${t('category')}</label><select id="b-mode" ${lockContent?'disabled':''}>${Object.entries(modes).map(([k,v])=>`<option value="${k}" ${state.mode===k?'selected':''}>${esc(modeLabel(k))}</option>`).join('')}</select><label class="bingo-label" for="b-title">${t('titleLabel')}</label><input id="b-title" maxlength="60" value="${esc(state.title)}" placeholder="${esc(t('titlePlaceholder'))}" ${lockContent?'disabled':''}><label class="bingo-label" for="b-author">${t('author')}</label><input id="b-author" maxlength="40" value="${esc(state.author)}" placeholder="${esc(t('authorPlaceholder'))}" ${lockContent?'disabled':''}><label class="bingo-label" for="b-phrase">${language==='pt'?'Frase complementar (opcional)':'Personal phrase (optional)'}</label><input id="b-phrase" maxlength="120" value="${esc(state.phrase||'')}" placeholder="${language==='pt'?'Escreva uma frase ou escolha uma sugestão':'Write a phrase or choose a suggestion'}" ${lockContent?'disabled':''}><label class="bingo-label" for="b-phrase-choice">${language==='pt'?'Sugestões':'Phrase ideas'}</label><select id="b-phrase-choice" ${lockContent?'disabled':''}><option value="">${language==='pt'?'Escolha uma frase':'Choose a phrase'}</option>${phraseOptions().map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select><label class="bingo-label"><input type="checkbox" id="b-decorations" ${state.decorations!==false?'checked':''} ${lockContent?'disabled':''}> ${language==='pt'?'Elementos decorativos':'Decorative details'}</label>${state.size%2?`<label class="bingo-label" for="b-center">${language==='pt'?'Quadrado central':'Centre square'}</label><textarea id="b-center" maxlength="140" ${lockContent?'disabled':''}>${esc(state.cells[Math.floor(state.cells.length/2)].text)}</textarea>`:''}</section><section class="bingo-group"><h2>${language==='pt'?'Escolha sua estética':'Choose your aesthetic'}</h2> ${themeGallery(lockContent)}</section><section class="bingo-group"><h2>${t('predictions')}</h2><div class="bingo-cell-tools"><h3>${t('selected')} ${selected+1} / ${state.cells.length}</h3><label class="bingo-label" for="b-text">${t('prediction')}</label><textarea id="b-text" maxlength="140" placeholder="${esc(t('predictionPlaceholder'))}" ${lockContent?'disabled':''}>${esc(c.text)}</textarea><label class="bingo-label" for="b-kind">${t('type')}</label><select id="b-kind" ${lockContent?'disabled':''}>${['objective','subjective','personal'].map(k=>`<option value="${k}" ${c.kind===k?'selected':''}>${esc(kindLabel(k))}</option>`).join('')}</select><div class="bingo-inline-buttons" style="margin-top:12px"><button class="bingo-action" data-action="mark" ${readOnly||!c.text.trim()?'disabled':''}>${c.marked?t('unmark'):t('mark')}</button><button class="bingo-action" data-action="clear" ${lockContent?'disabled':''}>${t('delete')}</button></div><label class="bingo-label">${t('move')}</label><div class="bingo-inline-buttons">${[['up',t('up')],['left',t('left')],['right',t('right')],['down',t('down')]].map(([v,label])=>`<button class="bingo-action" data-action="move" data-value="${v}" ${lockContent?'disabled':''}>${label}</button>`).join('')}</div></div><div class="bingo-surprise"><button class="bingo-action" data-action="replace" ${lockContent?'disabled':''}>${t('replace')}</button></div><label class="bingo-label" for="b-search">${t('search')}</label><input id="b-search" placeholder="${esc(t('searchPlaceholder'))}" ${lockContent?'disabled':''}><p>${t('apply')}</p><div class="bingo-library" id="b-library"></div><div class="bingo-inline-buttons" style="margin-top:14px"><button class="bingo-action" data-action="random" ${lockContent?'disabled':''}>${t('random')}</button><button class="bingo-action" data-action="shuffle" ${lockContent?'disabled':''}>${t('shuffle')}</button><button class="bingo-action" data-action="undo" ${readOnly||!undoStack.length?'disabled':''}>${t('undo')}</button><button class="bingo-action" data-action="reset" ${readOnly?'disabled':''}>${t('reset')}</button></div></section><section class="bingo-group"><h2>${t('history')}</h2>${hist?`<ul class="bingo-history">${hist}</ul>`:`<p>${t('noHistory')}</p>`}</section><section class="bingo-group"><h2>${t('sharing')}</h2><p id="b-draft-status" role="status">${draftStatus()}</p>${tokenEphemeral?`<p role="alert">${esc(privateKeyWarning())}</p>`:''}<div class="bingo-inline-buttons">${!readOnly?`<button class="bingo-action" data-action="publish">${cardId?t('saveLink'):t('publish')}</button>`:''}${cardId?`<button class="bingo-action" data-action="copy">${t('copyLink')}</button>`:''}${cardId&&editToken&&!readOnly?`<button class="bingo-action" data-action="copy-edit">${t('editLink')}</button><button class="bingo-action" data-action="duplicate">${t('duplicate')}</button><button class="bingo-action" data-action="delete-public">${language==='pt'?'Excluir link público':'Delete public link'}</button>`:''}${!readOnly&&cardId?`<button class="bingo-action" data-action="lock" ${locked?'disabled':''}>${locked?t('locked'):t('lock')}</button>`:''}</div><div id="b-share-fallback"></div></section></div><div class="bingo-preview-wrap">${downloadControls()}<div id="b-preview">${previewHTML()}</div><div id="download-fallback" aria-live="polite">${exportLinkMarkup()}</div></div></div><section class="bingo-after"><div><div class="bingo-kicker">${t('after')}</div><h2>${t('afterTitle')}</h2><p>${branded(t('afterText'))}</p></div><div class="bingo-inline-buttons"><a class="bingo-secondary" href="/wrapped/">${t('wrapped')} ↗</a><a class="bingo-primary" href="https://apps.apple.com/app/id6821471967" target="_blank" rel="noopener noreferrer">${branded(t('discover'))} ↗</a></div></section></div>`;
 sizePreview();renderLibrary('');renderThemeThumbnails();updatePublishControls();
}
function renderLibrary(query){const target=$('#b-library');if(!target)return;const normalize=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();const q=normalize(query.trim());const list=enabledEntries().filter(e=>normalize(entryText(e)).includes(q));target.innerHTML=list.length?list.map(e=>`<button type="button" data-action="library" data-value="${e.id}" ${readOnly||locked?'disabled':''}>${esc(entryText(e))}<small>${esc(categoryLabel(e.category))} · ${esc(kindLabel(e.kind))}</small></button>`).join(''):`<p>${t('noResults')}</p>`;}
function updatePreview(refreshGallery=true){
 const control=$('[data-action="mark"]');
 if(control){
   const cell=state.cells[selected];
   control.disabled=readOnly||!cell.text.trim();
   control.textContent=cell.marked?t('unmark'):t('mark');
 }
 const p=$('#b-preview');
 if(p){p.innerHTML=previewHTML();sizePreview();}
 if(refreshGallery){
   clearTimeout(updatePreview.thumbnailTimer);
   updatePreview.thumbnailTimer=setTimeout(renderThemeThumbnails,300);
 }
}
function move(to){if(locked||readOnly)return;const n=state.size,row=Math.floor(selected/n),col=selected%n;let next=selected;if(to==='up'&&row>0)next-=n;if(to==='down'&&row<n-1)next+=n;if(to==='left'&&col>0)next--;if(to==='right'&&col<n-1)next++;if(next===selected)return;change('Moved square','',()=>{[state.cells[selected],state.cells[next]]=[state.cells[next],state.cells[selected]];selected=next;});}
function publicURL(){return `${location.origin}/b/${encodeURIComponent(cardId)}`;}
async function copyText(value){try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);message(t('copied'));return;}}catch{} const box=$('#b-share-fallback');if(box){box.innerHTML=`<p>${esc(t('noClipboard'))}</p><input aria-label="${language==='pt'?'Link de compartilhamento':'Share link'}" readonly value="${esc(value)}">`;box.querySelector('input').select();}}
function updatePublishControls(){
 const button=$('[data-action="publish"]');
 if(button){
   button.disabled=!!publishing;
   button.textContent=publishing==='saving'?t('saving'):cardId?t('saveLink'):t('publish');
 }
 for(const action of ['delete-public','lock','duplicate','reset']){
   const node=$('[data-action="'+action+'"]');
   if(node)node.disabled=!!publishing||(action==='lock'&&locked)||(action==='reset'&&readOnly);
 }
 const editor=$('.bingo-editor');
 if(editor)editor.inert=publishing==='locking'||publishing==='deleting';
}
async function savePublic(lock=false){
 if(publishing || readOnly || !state) return;
 if(state.cells.some(c=>!c.text.trim())){message(t('emptyBoard'));return;}
 if(!navigator.onLine){message(t('offline'));return;}
 if(!cardId && !canStoreEditorToken()){message(storageRequired());return;}
 if(!state.title.trim())state.title=defaultTitle();
 const submitted=JSON.stringify(state);
 publishing=lock?'locking':'saving';
 updatePublishControls();
 try {
   let res;
   if(!cardId){res=await fetch('/api/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'bingo',data:state,...(lock?{lock:true}:{})})});}
   else {res=await fetch(`/api/cards/${encodeURIComponent(cardId)}`,{method:'PUT',headers:{'Content-Type':'application/json','Authorization':`Bearer ${editToken}`},body:JSON.stringify({data:state,version,...(lock?{lock:true}:{})})});}
   if(res.status===409){message(t('conflict'));return;}
   if(!res.ok) throw new Error(`HTTP ${res.status}`);
   const value=await res.json();
   if(!cardId){if(typeof value.id!=='string'||typeof value.editToken!=='string')throw new Error('Invalid response');cardId=value.id;editToken=value.editToken;tokenEphemeral=!localStorageSafeSet(TOKEN_PREFIX+cardId,editToken);version=value.version ?? 1;history.replaceState(null,'',`/b/${encodeURIComponent(cardId)}${tokenEphemeral?'#edit='+encodeURIComponent(editToken):''}`);}
   else version=value.version;
   if(lock && value.locked!==true) throw new Error('Lock was not confirmed');
   locked=!!value.locked;
   dirty=JSON.stringify(state)!==submitted;
   if(lock)undoStack=[];
   saveDraft();render();
   message(tokenEphemeral?privateKeyWarning():draftFailed?t('storageError'):dirty?t('unsent'):lock?t('lockDone'):version===1?t('published'):t('savedLink'));
 } catch {message(draftFailed?t('storageError'):t('shareError'));}
 finally {publishing=false;updatePublishControls();}
}
function shareEditorURL(){const url=new URL(publicURL());url.hash=`edit=${encodeURIComponent(editToken)}`;return url.href;}
let exportURL='', exportFilename='';
let exportGeneration=0;
function clearExport(){exportGeneration++;if(exportURL)URL.revokeObjectURL(exportURL);exportURL='';exportFilename='';const fallback=$('#download-fallback');if(fallback)fallback.innerHTML='';}
function exportLinkMarkup(){return exportURL?`<p>${language==='pt'?'Imagem pronta. Se o download não começar, use os links abaixo.':'Image ready. If the download does not start, use the links below.'}</p><p><a href="${esc(exportURL)}" download="${esc(exportFilename)}">${language==='pt'?'Baixar imagem':'Download image'}</a> · <a href="${esc(exportURL)}" target="_blank" rel="noopener noreferrer">${language==='pt'?'Abrir imagem':'Open image'}</a></p>`:''}
let exportBrandIcon;
// Wait for the original transparent Match Time mark, including the motion trail.
function ensureExportBrand(retry,onError){if(!exportBrandIcon){exportBrandIcon=new Image();exportBrandIcon.src='/shared/brand-mark.png?v=20261215';}if(!exportBrandIcon.complete){exportBrandIcon.addEventListener('load',retry,{once:true});exportBrandIcon.addEventListener('error',()=>{exportBrandIcon=undefined;onError()},{once:true});return false;}if(!exportBrandIcon.naturalWidth){exportBrandIcon=undefined;onError();return false;}return true;}
function drawBrandBall(ctx,x,y,size){ctx.drawImage(exportBrandIcon,80,260,840,480,x,y,size*1.75,size)}
async function download(){
 const generation=++exportGeneration;
 try {
  if(!ensureExportBrand(()=>{if(generation===exportGeneration)download()},()=>{if(generation===exportGeneration)message(t('exportError'))}))return;
  const fmt=selectedFormat,[width,height]=exportFormats[fmt];
  const stage=document.querySelector('#b-preview .bingo-export-stage');
  const blob=await renderBingoPreview(stage,{width,height,language,documentRef:document});
  if(generation!==exportGeneration)return;
  const nextURL=URL.createObjectURL(blob),oldURL=exportURL;
  exportURL=nextURL;exportFilename=`match-time-tennis-bingo-2027-${fmt}.png`;
  if(oldURL)URL.revokeObjectURL(oldURL);
  const fallback=$('#download-fallback');if(fallback)fallback.innerHTML=exportLinkMarkup();
  const a=document.createElement('a');a.href=nextURL;a.download=exportFilename;a.hidden=true;document.body.append(a);try{a.click()}finally{a.remove()}
  message(t('exported'));
 }catch(error){
  if(generation!==exportGeneration)return;
  const detail=error?.message;
  message(detail||t('exportError'));
 }
}
function fitCanvasFont(ctx,text,max,initial,weight,family){for(let size=initial;size>=10;size--){ctx.font=`${weight} ${size}px ${family}`;if(ctx.measureText(String(text)).width<=max)return true;}return false;}
// Prefer intact words at a smaller legible size before splitting a long token.
function fitCanvasCell(ctx,text,maxWidth,maxHeight,initial){const words=String(text).split(/\s+/);for(const allowSplit of [false,true]){for(let size=Math.floor(initial);size>=9;size--){ctx.font=`700 ${size}px system-ui`;if(!allowSplit&&words.some(word=>ctx.measureText(word).width>maxWidth))continue;const lines=wrapCanvas(ctx,text,maxWidth);if(lines.length*size*1.15<maxHeight)return {fontSize:size,lines};}}return null;}
function wrapCanvas(ctx,text,max){const words=String(text).split(/\s+/),lines=[];let line='';for(const original of words){let pending=Array.from(original);while(pending.length&&ctx.measureText(pending.join('')).width>max){let i=pending.length;while(i>1&&ctx.measureText(pending.slice(0,i).join('')).width>max)i--;if(line){lines.push(line);line='';}lines.push(pending.slice(0,i).join(''));pending=pending.slice(i);}if(!pending.length)continue;const next=line?`${line} ${pending.join('')}`:pending.join('');if(ctx.measureText(next).width>max&&line){lines.push(line);line=pending.join('');}else line=next;}if(line)lines.push(line);return lines.length?lines:[''];}
app.addEventListener('click',async e=>{const button=e.target.closest('[data-action]');if(!button||button.disabled)return;const action=button.dataset.action,value=button.dataset.value;
 if(publishing && ['start','resume','resume-saved','resume-standalone','duplicate','reset','publish','lock','delete-public'].includes(action))return;
 if(action==='start'){if(!archiveStandalone()){archiveFailure();return;}clearExport();state=newState();cardId=null;version=null;editToken=null;tokenEphemeral=false;locked=false;readOnly=false;started=true;selected=0;undoStack=[];dirty=true;saveDraft();render();window.scrollTo(0,0);return;}
 if(action==='resume'||action==='resume-standalone'){clearExport();const d=action==='resume'?restoreDraft():restoreDraft(null);if(!d)return;state=d.data;cardId=d.cardId||null;version=d.version??null;locked=!!d.locked;dirty=!!d.dirty;editToken=cardId?localStorageSafeGet(TOKEN_PREFIX+cardId):null;readOnly=!!cardId&&!editToken;started=true;render();window.scrollTo(0,0);return;}
 if(action==='resume-saved'){const d=readDraft(value);if(!d)return;if(!archiveStandalone()){archiveFailure();return;}if(!localStorageSafeSet(STANDALONE_DRAFT,JSON.stringify(d))){archiveFailure();return;}const keys=archivedDrafts().filter(k=>k!==value);localStorageSafeSet(ARCHIVED_DRAFTS,JSON.stringify(keys));try{localStorage.removeItem(value)}catch{}state=d.data;cardId=null;version=null;editToken=null;tokenEphemeral=false;locked=!!d.locked;dirty=!!d.dirty;readOnly=false;started=true;selected=0;undoStack=[];saveDraft();render();window.scrollTo(0,0);return;}
 if(action==='duplicate'){if(!archiveStandalone()){archiveFailure();return;}clearExport();state=clone(state);state.history=[];cardId=null;version=null;editToken=null;tokenEphemeral=false;locked=false;readOnly=false;dirty=true;undoStack=[];history.replaceState(null,'','/bingo/');saveDraft();render();return;}
 if(action==='select'){selected=Number(button.dataset.index);render();$(`[data-action="select"][data-index="${selected}"]`)?.focus?.({preventScroll:true});return;}
 if(action==='size'){const n=Number(value);if(n===state.size||locked||readOnly)return;if(n*n<state.cells.length&&state.cells.slice(n*n).some(x=>x.text)&&!confirm(t('resizeConfirm')))return;change('Changed grid',`${n}×${n}`,()=>{state.size=n;state.cells=state.cells.slice(0,n*n);while(state.cells.length<n*n)state.cells.push(blankCell());selected=Math.min(selected,n*n-1)});return;}
 if(action==='theme'){if(!locked)change('Changed theme',themes[value].name,()=>state.theme=value);return;}
 if(action==='move'){move(value);return;}
 if(action==='mark'){const c=state.cells[selected];if(!c.text.trim())return;change(c.marked?'Unmarked':'Manually confirmed',c.text,()=>c.marked=!c.marked);return;}
 if(action==='clear'){if(!locked)change('Cleared square','',()=>state.cells[selected]=blankCell());return;}
 if(action==='replace'||action==='library'){if(locked)return;let entry=action==='library'?entries.find(x=>x.id===value):randomise(enabledEntries().filter(x=>!state.cells.some(c=>c.text===entryText(x))))[0];if(!entry){message(t('noResults'));return;}if(state.cells.some((cell,index)=>index!==selected&&cell.text.trim().toLocaleLowerCase()===entryText(entry).trim().toLocaleLowerCase())){message(language==='pt'?'Esta previsão já está na cartela.':'This prediction is already on your card.');return;}change('Changed prediction',entryText(entry),()=>state.cells[selected]=makeCell(entry));return;}
 if(action==='random'){if(locked)return;change('Randomised card','',()=>{state.cells=makeBoard();selected=0});return;}
 if(action==='shuffle'){if(!locked)change('Shuffled squares','',()=>state.cells=randomise(state.cells));return;}
 if(action==='undo'){if(!undoStack.length||readOnly)return;clearExport();const previous=undoStack[undoStack.length-1];if(locked){const compatible=previous.cells.length===state.cells.length&&previous.cells.every((c,i)=>c.id===state.cells[i].id&&c.text===state.cells[i].text&&c.kind===state.cells[i].kind);if(!compatible){message(t('lockInfo'));return;}}undoStack.pop();const audit=state.history;state=previous;state.history=audit;addHistory('Undid change');dirty=true;saveDraft();render();message(t('undoDone'));return;}
 if(action==='reset'){if(!confirm(t('resetConfirm')))return;clearExport();state=newState();cardId=null;version=null;editToken=null;tokenEphemeral=false;locked=false;undoStack=[];selected=0;dirty=true;history.replaceState(null,'','/bingo/');saveDraft();render();return;}
 if(action==='publish'){await savePublic();return;}
 if(action==='lock'){if(!locked&&confirm(t('lockConfirm')))await savePublic(true);return;}
 if(action==='copy'){await copyText(publicURL());return;}
 if(action==='copy-edit'){if(confirm(t('privateWarning')))await copyText(shareEditorURL());return;}
 if(action==='delete-public'){
   if(!cardId||!editToken||readOnly)return;
   const prompt=language==='pt'?'Excluir permanentemente o link público? Seu rascunho permanece neste navegador.':'Permanently delete the public link? Your local draft stays in this browser.';
   if(!confirm(prompt))return;
   if(!archiveStandalone()){archiveFailure();return;}
   publishing='deleting';updatePublishControls();
   try{const res=await fetch(`/api/cards/${encodeURIComponent(cardId)}`,{method:'DELETE',headers:{Authorization:`Bearer ${editToken}`}});if(!res.ok)throw Error('delete');try{localStorage.removeItem(TOKEN_PREFIX+cardId);}catch{}cardId=null;editToken=null;version=null;locked=false;dirty=true;history.replaceState(null,'','/bingo/');addHistory('Deleted public link');saveDraft();render();message(language==='pt'?'Link excluído. Seu rascunho permanece neste navegador.':'Public link deleted. Your draft remains on this browser.');}catch{message(t('shareError'));}finally{publishing=false;updatePublishControls();}return;
 }
 if(action==='download'){download();return;}
});
app.addEventListener('focusin',e=>{if(['b-title','b-author','b-text','b-phrase','b-center'].includes(e.target.id)&&!readOnly&&!locked)focusSnapshot=clone(state);});
app.addEventListener('focusout',e=>{if(focusSnapshot&&['b-title','b-author','b-text','b-phrase','b-center'].includes(e.target.id)){if(JSON.stringify(focusSnapshot)!==JSON.stringify(state)){undoStack.push(focusSnapshot);if(undoStack.length>30)undoStack.shift();addHistory('Edited card');dirty=true;saveDraft();}focusSnapshot=null;}});
app.addEventListener('input',e=>{const id=e.target.id;if(id==='b-format'){chooseFormat(e.target.value);return;}if(id==='b-search'){renderLibrary(e.target.value);return;}if(readOnly||locked)return;if(id==='b-title')state.title=e.target.value.slice(0,60);else if(id==='b-author')state.author=e.target.value.slice(0,40);else if(id==='b-phrase')state.phrase=e.target.value.slice(0,120);else if(id==='b-center'){const c=state.cells[Math.floor(state.cells.length/2)];c.text=e.target.value.slice(0,140);c.category='custom';c.marked=false;if(selected===Math.floor(state.cells.length/2)&&$('#b-text'))$('#b-text').value=c.text;}else if(id==='b-text'){state.cells[selected].text=e.target.value.slice(0,140);state.cells[selected].category='custom';state.cells[selected].marked=false;if(state.size%2&&selected===Math.floor(state.cells.length/2)&&$('#b-center'))$('#b-center').value=state.cells[selected].text;}else return;
 const undo=$('[data-action="undo"]');
 if(undo&&focusSnapshot)undo.disabled=false;
 clearExport();dirty=true;saveDraft();updatePreview();});
app.addEventListener('change',e=>{if(e.target.id==='b-format'){chooseFormat(e.target.value);return;}if(readOnly||locked)return;if(e.target.id==='b-decorations')change('Changed decorations','',()=>state.decorations=e.target.checked);if(e.target.id==='b-phrase-choice'&&e.target.value)change('Changed phrase','',()=>state.phrase=e.target.value);if(e.target.id==='b-mode')change('Changed type',e.target.value,()=>state.mode=e.target.value);if(e.target.id==='b-kind')change('Changed confirmation type',e.target.value,()=>state.cells[selected].kind=e.target.value);});
app.addEventListener('dragstart',e=>{const cell=e.target.closest('[data-action="select"]');if(!cell||readOnly||locked){e.preventDefault();return;}dragIndex=Number(cell.dataset.index);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(dragIndex));});
app.addEventListener('dragover',e=>{if(e.target.closest('[data-action="select"]')&&!readOnly&&!locked)e.preventDefault();});
app.addEventListener('drop',e=>{const cell=e.target.closest('[data-action="select"]');if(!cell||dragIndex===null||readOnly||locked)return;e.preventDefault();const dest=Number(cell.dataset.index),from=dragIndex;dragIndex=null;if(dest!==from)change('Moved square','',()=>{[state.cells[from],state.cells[dest]]=[state.cells[dest],state.cells[from]];selected=dest});});
$('#lang').addEventListener('click',()=>{clearExport();language=language==='en'?'pt':'en';document.documentElement.lang=language==='pt'?'pt-BR':'en';localStorageSafeSet(languageKey,language);render();});
async function init(){document.documentElement.lang=language==='pt'?'pt-BR':'en';const match=location.pathname.match(/^\/b\/([A-Za-z0-9_-]+)\/?$/);if(!match){
 // A Wrapped user explicitly chooses to transfer favourites. Consume the
 // one-time handoff without reading the Wrapped draft or storing it remotely.
 let transfer=null;try{transfer=JSON.parse(sessionStorage.getItem('matchtime.preference-transfer.v1')||'null');sessionStorage.removeItem('matchtime.preference-transfer.v1');}catch{}
 const first=Array.isArray(transfer?.favorites)?transfer.favorites.find(x=>typeof x?.name==='string'&&x.name.trim()):null;
 if(first){if(!archiveStandalone()){archiveFailure();render();return;}state=newState();state.player=first.name.trim().slice(0,60);state.mode='player';state.cells=makeBoard();started=true;dirty=true;saveDraft();render();return;}
 render();return;}cardId=match[1];const hash=new URLSearchParams(location.hash.slice(1));const hashToken=hash.get('edit');if(hashToken){tokenEphemeral=!localStorageSafeSet(TOKEN_PREFIX+cardId,hashToken);if(!tokenEphemeral)history.replaceState(null,'',location.pathname);}editToken=hashToken||localStorageSafeGet(TOKEN_PREFIX+cardId);const draft=restoreDraft(cardId);try{const res=await fetch(`/api/cards/${encodeURIComponent(cardId)}`);if(!res.ok)throw Error('fetch');const value=await res.json();if(value.kind!=='bingo'||!validState(value.data))throw Error('invalid');
 // Never replace unsent work on reload. Keep its base version so the server
 // can detect edits made on a different device; the user can make a copy.
 if(editToken&&draft?.cardId===cardId&&draft.dirty){state=draft.data;version=draft.version;locked=!!draft.locked||!!value.locked;readOnly=false;started=true;dirty=true;saveDraft();render();if(version!==value.version)message(t('conflict'));return;}
 state=value.data;version=value.version;locked=!!value.locked;readOnly=!editToken;started=true;dirty=false;saveDraft();render();if(tokenEphemeral)message(privateKeyWarning());}catch{if(editToken&&draft?.cardId===cardId&&draft.dirty){state=draft.data;version=draft.version;locked=!!draft.locked;readOnly=false;started=true;dirty=true;render();message(t('offline'));return;}cardId=null;started=false;render();message(t('invalid'));}}
init();
