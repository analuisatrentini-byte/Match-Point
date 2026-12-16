import { personalityFor, PERSONALITY_COLORS } from './personality.mjs';
export { personalityFor, PERSONALITY_COLORS } from './personality.mjs';

const KEY = 'matchtime.wrapped.2026.v1';
const SHARES_KEY = 'matchtime.wrapped.shares.v1';
const PLAYERS = ['Carlos Alcaraz','Jannik Sinner','Alexander Zverev','Novak Djokovic','Daniil Medvedev','Ben Shelton','Taylor Fritz','Casper Ruud','Rafael Nadal','Iga Świątek','Aryna Sabalenka','Coco Gauff','Elena Rybakina','Mirra Andreeva','Jessica Pegula','Beatriz Haddad Maia','Linda Nosková','Karolína Muchová','Naomi Osaka','Ons Jabeur','Madison Keys'];
const FALLBACK_WTA = new Set(['Iga Świątek','Aryna Sabalenka','Coco Gauff','Elena Rybakina','Mirra Andreeva','Jessica Pegula','Beatriz Haddad Maia','Linda Nosková','Karolína Muchová','Naomi Osaka','Ons Jabeur','Madison Keys']);
const TOURNAMENTS = ['Australian Open','Roland-Garros','Wimbledon','US Open','ATP Finals','WTA Finals','Indian Wells','Miami Open','Monte-Carlo','Madrid Open','Italian Open','Cincinnati Open','Davis Cup','Billie Jean King Cup'];
const foldSearch = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
const catalogState = () => ({
 items:[], state:'idle', query:'', term:'', generation:0, attempts:0, nextCursor:'', cursor:'',
 visited:new Set(), blockedUntil:0, pollAfter:0, partial:false, stale:false, scopeLimited:false,
 previousPartial:false, previousStale:false
});
const catalogs = {'players-list':catalogState(), 'tournaments-list':catalogState(), 'matches-list':catalogState()};
const matches = catalogs['matches-list'];
const isBusy = catalog => ['loading','refreshing','waiting'].includes(catalog.state);
const searchText = (en,pt) => language==='pt'?pt:en;
const nameMatches = (item,needle) => [item.name,...(Array.isArray(item.aliases)?item.aliases:[])].some(v=>foldSearch(v).includes(needle));
function uniqueRows(items){
 const seen=new Set();
 return items.filter(item=>{
  const id=foldSearch(item.name);
  if(!id||seen.has(id))return false;
  seen.add(id);
  return true;
 });
}
function matchingSearch(source,query){
 const needle=foldSearch(query);if(!needle)return [];
 const {items}=catalogs[source];
 // The API also resolves aliases and multi-part queries absent from the display label.
 if(source==='matches-list'&&needle===matches.query&&(items.length||matches.state==='ready'))return items;
 const records=source==='players-list'?[...items,...PLAYERS.map(name=>({name,tour:FALLBACK_WTA.has(name)?'WTA':'ATP'}))]:
  source==='tournaments-list'?(items.length?items:TOURNAMENTS.map(name=>({name}))):
  items;
 return uniqueRows(records.filter(item=>nameMatches(item,needle)));
}
function cancelLookup(catalog){
 catalog.generation++;
 clearTimeout(catalog.timer);
 catalog.controller?.abort();
 catalog.controller=null;
 if(isBusy(catalog))catalog.state='idle';
}
function cancelSearches(){Object.values(catalogs).forEach(cancelLookup);}
function refreshFocusedSearch(source){
 const active=document.activeElement;
 if(active?.dataset?.searchSource===source)updateSearch(active);
}
function retryDelay(response,body){
 const header=response?.headers?.get('Retry-After')?.trim();
 const ms=header?(/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now()):0;
 return Math.max(0,Number.isFinite(ms)?ms:0,Number.isFinite(body?.retryAfterMs)?body.retryAfterMs:0);
}
function scheduleCatalog(source,delay=0){
 const c=catalogs[source],generation=c.generation;
 const remaining=Math.max(c.blockedUntil,c.pollAfter)-Date.now();
 c.state=remaining>0?'waiting':c.items.length?'refreshing':'loading';
 const start=()=>{
  if(generation!==c.generation)return;
  if(Math.max(c.blockedUntil,c.pollAfter)>Date.now()){scheduleCatalog(source);return;}
  c.state=c.items.length?'refreshing':'loading';
  refreshFocusedSearch(source);
  requestCatalog(source,generation);
 };
 // Never truncate a provider cooldown to fit the browser timer range.
 c.timer=setTimeout(start,Math.min(2_147_000_000,Math.max(delay,remaining)));
}
function applyCatalogPage(source,body){
 const c=catalogs[source],isMatch=c===matches;
 const rows=isMatch?body.matches:source==='players-list'?body.players:body;
 if(!Array.isArray(rows))throw Error('invalid catalog');
 const valid=rows.filter(x=>typeof x?.name==='string'&&x.name.trim()&&(source!=='players-list'||['ATP','WTA'].includes(x.tour)));
 if(!isMatch&&!valid.length)throw Error('empty catalog');
 const partial=!!body.partial||valid.length!==rows.length;
 const next=isMatch&&typeof body.nextCursor==='string'?body.nextCursor:'';
 if(next&&c.visited.has(next))throw Object.assign(Error('repeated cursor'),{invalidCursor:true});
 // A refreshed first page replaces its old snapshot only when the result is authoritative.
 const keep=c.cursor||partial||body.stale||body.refreshing;
 c.items=uniqueRows(keep?[...c.items,...valid]:valid);
 c.partial=c.previousPartial||partial||!!(body.refreshing&&c.partial);
 c.stale=c.previousStale||!!body.stale||!!(body.refreshing&&c.stale);
 c.scopeLimited=!!body.scopeLimited;
 c.nextCursor=next;
 c.state=body.refreshing?'pending':c.partial||c.stale?'partial':'ready';
 return partial||body.stale||body.refreshing;
}
async function requestCatalog(source,generation){
 const c=catalogs[source];
 const url=c===matches?'/api/catalog/matches?q='+encodeURIComponent(c.term)+(c.cursor?'&cursor='+encodeURIComponent(c.cursor):''):
  source==='players-list'?'/api/catalog/players':'/shared/tournaments-2026.json';
 const controller=new AbortController();
 c.controller=controller;
 const timeout=setTimeout(()=>controller.abort(),14000);
 let response,body,shouldRetry=false;
 try{
  response=await fetch(url,{signal:controller.signal,cache:'no-store'});
  body=await response.json();
  if(generation!==c.generation)return;
  if(!response.ok||controller.signal.aborted)throw Error('catalog unavailable');
  if(response.status===202)body={...body,refreshing:true};
  shouldRetry=applyCatalogPage(source,body);
 }catch(error){
  if(generation!==c.generation)return;
  const expired=c.cursor&&(error?.invalidCursor||[400,409,410].includes(response?.status));
  c.state=expired?'expired':'error';
  shouldRetry=!expired&&(!response||response.ok||response.status>=500||[408,429].includes(response.status));
 }finally{clearTimeout(timeout);}
 c.controller=null;
 const delay=retryDelay(response,body);
 const limited=response?.status===429,offline=response?.status===503;
 if(limited||offline)c.blockedUntil=Date.now()+(delay||(limited?60000:2000));
 if(shouldRetry&&body?.retryable!==false){
  const polling=response?.ok&&body?.refreshing;
  const backoff=Math.min(20000,1500*2**c.attempts)+Math.random()*400;
  c.pollAfter=Date.now()+Math.max(delay,backoff);
  if(c.attempts<(polling?6:2)){
   c.attempts++;
   scheduleCatalog(source);
  }
 }
 refreshFocusedSearch(source);
}
function prepareMatchQuery(value){
 const query=foldSearch(value);
 if(query===matches.query)return;
 cancelLookup(matches);
 const related=query.length>=3?matches.items.filter(item=>nameMatches(item,query)):[];
 const {generation,blockedUntil}=matches;
 Object.assign(matches,catalogState(),{generation,blockedUntil,query,term:value,items:related});
 if(value.length>80)matches.state='long';
 else if(query.length>=3)scheduleCatalog('matches-list',450);
}
// This provider bucket is not a tournament. Translate only the exact
// placeholder in new catalog choices, never a fan's previously saved text.
function catalogMatchLabel(name){
 return name.replace(/ — Others matches(?= \(\d{4}-\d{2}-\d{2}\)$)/,searchText(' — Tournament unavailable',' — Torneio não informado'));
}
function updateSearch(field){
 const target=document.querySelector(`[data-search-for="${field.id}"]`);if(!target)return;
 if(field.dataset.searchSelected===field.value){target.hidden=true;return;}
 const value=field.value.trim(),source=field.dataset.searchSource,c=catalogs[source];
 const isMatch=c===matches;
 if(isMatch)prepareMatchQuery(value);
 if(!value){if(isBusy(c))cancelLookup(c);target.innerHTML='';target.hidden=true;return;}
 const short=isMatch&&foldSearch(value).length<3;
 if(c.state==='idle'&&!short)scheduleCatalog(source);
 target.hidden=false;
 const allResults=matchingSearch(source,value),limit=Number(field.dataset.searchLimit)||12,results=allResults.slice(0,limit).map(row=>isMatch?{...row,name:catalogMatchLabel(row.name)}:row);
 const busy=isBusy(c),pending=c.state==='pending',failed=['error','expired'].includes(c.state),tooLong=c.state==='long',partial=c.partial||c.state==='partial';
 const notices=[];
 if(tooLong)notices.push(searchText('Search using at most 80 characters. A longer manual answer can still be saved.','Para pesquisar, use até 80 caracteres. Você pode manter uma resposta manual mais longa.'));
 else if(short)notices.push(searchText('Type at least three characters.','Digite pelo menos três caracteres.'));
 else if(c.state==='waiting')notices.push(results.length?
  searchText('Showing available results. We’ll try to update them automatically.','Exibindo resultados disponíveis. Vamos tentar atualizá-los automaticamente.'):
  searchText('Search is taking longer. We’ll try again automatically.','A busca está demorando. Vamos tentar novamente automaticamente.'));
 else if(busy)notices.push(results.length?searchText('Updating results…','Atualizando resultados…'):searchText('Searching for more results…','Buscando mais resultados…'));
 else if(pending)notices.push(searchText('Results are still being prepared. Try again shortly.','A busca continua em andamento. Tente novamente em instantes.'));
 else if(c.state==='expired')notices.push(searchText('The catalog has changed. Try again to refresh the list.','O catálogo mudou. Tente novamente para atualizar a lista.'));
 else if(failed)notices.push(results.length?searchText('Update unavailable. Previous results are still available.','Atualização indisponível. Os resultados anteriores continuam disponíveis.'):
  isMatch?searchText('Match search is unavailable. You can enter a match manually.','Busca de partidas indisponível. Você pode digitar o resultado manualmente.'):
  searchText('Search unavailable. You can still enter a name.','Busca indisponível. Você ainda pode digitar um nome.'));
 if(c.stale)notices.push(searchText('Data is stale. Results may be incomplete.','Dados desatualizados. Os resultados podem estar incompletos.'));
 else if(partial)notices.push(isMatch?searchText('Some matches may be missing.','Algumas partidas podem estar faltando.'):searchText('The catalog is incomplete.','O catálogo está incompleto.'));
 if(isMatch&&c.scopeLimited)notices.push(searchText('Search covers available 2026 matches for ranked players and recognized tournaments.','Busca nas partidas de 2026 disponíveis para jogadores do ranking e torneios reconhecidos.'));
 if(isMatch&&(allResults.length>12||c.nextCursor))notices.push(c.nextCursor?
  searchText(`Showing ${results.length} results. More available.`,`Mostrando ${results.length} resultados. Há mais disponíveis.`):
  searchText(`Showing ${results.length} of ${allResults.length} available results.`,`Mostrando ${results.length} de ${allResults.length} resultados disponíveis.`));
 const more=allResults.length>results.length||(!failed&&c.nextCursor&&(!busy||c.state==='waiting'));
 const retry=!busy&&(failed||pending||partial||c.stale);
 const empty=!results.length&&!busy&&!pending&&!failed&&!tooLong&&!short&&!more;
 if(empty)notices.push(searchText('No results in the available data. You can use the text you entered.','Nenhum resultado nos dados disponíveis. Você pode usar o texto digitado.'));
 target.dataset.searchState=short?'short':empty&&c.state==='ready'?'empty':c.state;
 target.innerHTML=notices.map(message=>`<p>${message}</p>`).join('')+
  (retry?`<button type="button" class="search-result" data-retry-match="${safe(field.id)}">${searchText('Try again','Tentar novamente')}</button>`:'')+
  results.map(x=>`<button type="button" class="search-result" data-search-value="${safe(x.name)}" data-search-tour="${safe(x.tour||'')}" data-search-target="${safe(field.id)}">${safe(x.name)}${x.tour?` · ${safe(x.tour)}`:''}</button>`).join('')+
  (more?`<button type="button" class="search-result" data-search-more="${safe(field.id)}">${searchText('Show more results','Mostrar mais resultados')}</button>`:'');
}
// These suggestions are sourced from the official season articles below;
// fans can also enter any other match they remember.
const SEASON = [
  {tag:'JAN / FEB',en:['The Australian Open','Carlos Alcaraz and Elena Rybakina claimed the singles titles in Melbourne.'],pt:['Australian Open','Carlos Alcaraz e Elena Rybakina conquistaram os títulos de simples em Melbourne.'],url:'https://ausopen.com/articles/news/gallery-celebrating-champions-australian-open-2026'},
  {tag:'JUN',en:['A Paris breakthrough','Alexander Zverev won his first major; Mirra Andreeva took the women’s title.'],pt:['Uma conquista em Paris','Alexander Zverev venceu seu primeiro Grand Slam; Mirra Andreeva levou o título feminino.'],url:'https://www.rolandgarros.com/en-us/article/2026-edition-zverev-cobolli-final-report',extra:'https://www.rolandgarros.com/en-us/article/2026-edition-roland-garros-wrap-sat-june-6'},
  {tag:'JUL',en:['Grass-court glory','Jannik Sinner and Linda Nosková won the Wimbledon singles titles.'],pt:['Glória na grama','Jannik Sinner e Linda Nosková venceram os torneios de simples de Wimbledon.'],url:'https://www.wimbledon.com/en_GB/news/THE_CHAMPIONSHIPS_2026_SETS_NEW_RECORDS_FOR_ATTENDANCE_AND_DIGITAL_AUDIENCE'},
  {tag:'SEP',en:['New York, new milestones','Alexander Zverev and Elena Rybakina won the US Open singles titles.'],pt:['Novos marcos em Nova York','Alexander Zverev e Elena Rybakina venceram os torneios de simples do US Open.'],url:'https://www.usopen.org/amp/en_US/news/articles/2026-09-12/who_won_the_2026_us_open.html'},
  {tag:'SEP',en:['Czechia together','Czechia defeated Ukraine 2–0 to lift the Billie Jean King Cup.'],pt:['A conquista da Tchéquia','A Tchéquia venceu a Ucrânia por 2–0 e conquistou a Billie Jean King Cup.'],url:'https://www.wtatennis.com/news/4582629/czechia-wins-12th-billie-jean-king-cup-title-with-sweep-of-ukraine'},
  {tag:'NOV',en:['The season finales','Carlos Alcaraz won the ATP Finals; Mirra Andreeva won the WTA Finals.'],pt:['As finais da temporada','Carlos Alcaraz venceu o ATP Finals; Mirra Andreeva conquistou o WTA Finals.'],url:'https://www.rolandgarros.com/en-us/article/atp-finals-carlos-alcaraz-first-title-success-alexander-zverev',extra:'https://www.wtatennis.com/news/4609878'},
  {tag:'NOV',en:['Italy makes it four','Italy beat Spain 2–1 to win a fourth consecutive Davis Cup.'],pt:['Quatro títulos para a Itália','A Itália venceu a Espanha por 2–1 e conquistou sua quarta Copa Davis consecutiva.'],url:'https://www.daviscup.com/en/news/italy-v-spain-finals-recap'},
  {tag:'2026',en:['The year-end No. 1s','Alexander Zverev and Elena Rybakina finished the season atop their respective singles rankings.'],pt:['Os números 1 do ano','Alexander Zverev e Elena Rybakina terminaram o ano no topo de seus rankings de simples.'],url:'https://www.nittoatpfinals.com/en/news/zverev-year-end-no-1-trophy-nitto-atp-finals-2026-monday',extra:'https://www.wtatennis.com/news/4609878'}
];
const TEXT = {
 en:{navSeason:'THE SEASON',navBingo:'2027 BINGO',seasonEyebrow:'A SEASON, IN MOTION',seasonTitle:'The year<br><em>that was.</em>',seasonIntro:'The titles, turning points and team triumphs that shaped 2026. Every entry links back to its source.',seasonNote:'A selective editorial recap, not a complete record. Results are linked to official reporting.',footerText:'A little more tennis, wherever you are.',kicker:'A LOVE LETTER TO THE 2026 SEASON',heroTitle:'Tennis was<br><em>never just</em><br>tennis.',heroDesc:'Every match. Every heartbreak. Every unforgettable point. This was your year in tennis.',cta:'Discover your 2026 Tennis Wrapped',continue:'Continue your Wrapped',heroMeta:'NO ACCOUNT. JUST YOUR TENNIS.',heroMeta2:'A few minutes · made for you',cover:'YOUR YEAR<br>IN TENNIS',coverLabel:'THE FAN EDITION',edit:'Edit answers',back:'Back',next:'Continue',finish:'See my Wrapped',optional:'All questions are optional. Your answers stay on this device until you choose to share.',saved:'Saved on this device',step:'STEP',of:'OF',add:'Add',remove:'Remove',max:'Up to five favourites, in your order.',name:'Name or nickname',namePh:'What should we call you?',favoritePlayers:'Your starting five',favoritePh:'Search or type a player',tour:'Tour',followed:'Who did you follow most?',followedPh:'Search or type a player',favoriteTournament:'Favourite tournament',grandSlam:'Favourite Grand Slam',surface:'Favourite surface',dreamTournament:'Where would you love to watch in person?',pick:'Choose one',match:'Your most memorable match',matchPh:'Players, tournament or a moment you remember',moment:'The moment that made you feel everything',rivalry:'Favourite rivalry',surprise:'Biggest plot twist',disappointment:'Biggest disappointment',wonHeart:'The player who won you over',patience:'The player who tested your patience',watched:'How many matches do you think you watched?',watchedHint:'Your estimate, not a tracked statistic.',word:'One word for your tennis year',style:'What kind of fan are you?',styleHint:'Choose any that fit; your answers below shape a more specific fan profile.',styles:{loyal:'The Loyal Believer',historian:'The Walking Tennis Encyclopedia',chaos:'The Chaos Enjoyer',slam:'The Grand Slam Enthusiast',tactical:'The Tennis Analyst',nextgen:'The Next Gen Believer',dreamer:'The Courtside Dreamer'},investment:'How emotionally invested were you this season?',investmentOptions:{calm:'Calm and collected',stressed:'Occasionally stressed',attached:'Emotionally attached',crisis:'Every match was a personal crisis',recovery:'I need the off-season to recover'},ritual:'What is your match-day ritual? (Choose up to two)',ritualOptions:{draw:'Checking the draw obsessively',lucky:'Wearing lucky clothes',freeze:'Refusing to move during big points',quiet:'Avoiding social media',everyPoint:'Watching every single point',lateNight:'Staying up past midnight for a match',liveScore:'Refreshing live scores',schedule:'Planning my day around tennis'},aesthetic:'What is your tennis aesthetic?',aestheticOptions:{wimbledon:'Wimbledon elegance',roland:'Roland-Garros romance',australian:'Australian summer',newYork:'New York night sessions',club:'Classic country club',minimal:'Courtside minimalism'},customMatchHint:'Choose a catalog suggestion or type a memory yourself. A typed answer is marked as custom and is not verified as an official match.',customMatchLabel:'Custom entry · not verified in the official match catalog',catalogMatchLabel:'Selected from the available match catalog',wizard:[['The people.','The players who made you look at the draw a little differently.'],['The places.','From favourite courts to the trip you are still dreaming about.'],['The moments.','The matches and twists that stayed with you.'],['The feelings.','The beautiful, ridiculous emotional range of following tennis.'],['The big picture.','A little perspective before we tell your story.']],result:'YOUR WRAPPED IS READY',readOnly:'Someone shared their Wrapped with you.',privateNote:'Your answers stay on this device. A public link is created only if you choose to share.',previous:'Previous',nextStory:'Next chapter',download:'Download this chapter',downloadSummary:'Download full summary',share:'Create public link',shareLoading:'Creating link…',format:'Image format',story:'Instagram Story · 1080 × 1920',portrait:'Instagram feed · 1080 × 1350',square:'Square · 1080 × 1080',wide:'X / landscape · 1600 × 900',shareNote:'A public link includes your answers. Anyone with the link can view them.',shareCopy:'Copy public link',copySuccess:'Link copied to clipboard.',copyManual:'Select and copy the link below.',shareError:'Could not create a public link. Your answers are still saved here; try again.',downloadError:'Could not export the image on this device. Please try another browser.',noAnswer:'Not chosen',noFav:'Your five are waiting to be chosen.',personality:'Your tennis personality',criteria:'How we chose it',estimate:'YOUR ESTIMATE',matchCount:'matches watched',nextTitle:'Your tennis season doesn’t end here.',nextText:'Keep the story going: make your 2027 predictions card, or follow your favourites in Match Time.',bingo:'Create a 2027 bingo card',transfer:'Use my first favourite in Bingo',app:'Explore Match Time',startOwn:'Make your own Wrapped',privacy:'Your answers are private to this device until you create a public link.',source:'OFFICIAL SOURCE',otherSource:'SECOND SOURCE',chapters:['Your 2026 tennis era','Your tennis Roman Empire','Your starting five','The match that changed everything','Your emotional damage report','Your favourite tennis destination','Your biggest plot twist','Your Tennis Fan Personality','Your year in numbers','Your 2026 tennis Wrapped'],personalities:{obsessive:['The Midnight Match Warrior','You keep tennis close, even when the match runs late and the rest of the world is asleep.','Your estimate of 120 or more matches takes priority.'],loyal:['The Loyalist','Your favourites had your support through every draw and detour.','You chose loyalty as what draws you to tennis.'],historian:['The Tennis Historian','You love the context: the records, the history and the stories behind the score.','You chose history and records.'],chaos:['The Chaos Enthusiast','A surprise in the draw is an invitation to pay closer attention.','You chose surprises and unexpected outcomes.'],slam:['The Grand Slam Romantic','Four tournaments, a thousand reasons to feel everything.','You chose the Grand Slams.'],tactical:['The Tactical Observer','You watch the decisions between the points as closely as the points themselves.','You chose details and tactics.'],nextgen:['The Next Gen Believer','You are already watching the names that could define the next era.','You chose the next generation.'],dreamer:['The Courtside Dreamer','Somewhere in your head, you already have a seat beside the court.','You chose the dream of watching courtside.'],fan:['The Tennis Fan','Your year belongs to you, with its own favourite moments and memories.','Add a fan style or answer the personality questions for a more specific profile.'],courtsideRomantic:['The Courtside Romantic','You love the atmosphere, rituals and little details that make a tennis day feel unforgettable.','Your choices leaned toward tennis traditions and the courtside experience.'],emotionalSupport:['The Emotional Support Fan','Every match mattered because you felt each swing of momentum right alongside your favourites.','Your answers showed a deeply emotional connection to the game.'],encyclopedia:['The Tennis Encyclopedia','You follow the context around the score: the draw, the history and the details others miss.','Your choices showed curiosity about draws, records and match details.'],grandSlamSocialite:['The Grand Slam Socialite','Major weeks are your season within the season: big stages, shared moments and a little spectacle.','Your answers leaned toward Grand Slam occasions and tennis culture.'],mainCharacter:['The Tennis Main Character','You make tennis part of the day’s story, from the first score check to the final point.','Your answers put the fan experience at the centre.'],midnight:['The Midnight Match Warrior','Late starts, live scores and long matches are simply part of your tennis life.','Your routines showed a taste for late-night and live-match intensity.']}}
 ,pt:{navSeason:'A TEMPORADA',navBingo:'BINGO 2027',seasonEyebrow:'UMA TEMPORADA EM MOVIMENTO',seasonTitle:'O ano<br><em>que foi.</em>',seasonIntro:'Títulos, viradas e conquistas que marcaram 2026. Cada registro leva à sua fonte.',seasonNote:'Uma seleção editorial, não um registro completo. Os resultados têm fontes oficiais.',footerText:'Um pouco mais de tênis, onde você estiver.',kicker:'UMA CARTA DE AMOR À TEMPORADA DE 2026',heroTitle:'Tênis nunca<br><em>foi apenas</em><br>tênis.',heroDesc:'Cada jogo. Cada desilusão. Cada ponto inesquecível. Este foi o seu ano no tênis.',cta:'Descubra seu Tennis Wrapped 2026',continue:'Continuar retrospectiva',heroMeta:'SEM CONTA. SÓ O SEU TÊNIS.',heroMeta2:'Alguns minutos · feito para você',cover:'SEU ANO<br>NO TÊNIS',coverLabel:'EDIÇÃO DOS FÃS',edit:'Editar respostas',back:'Voltar',next:'Continuar',finish:'Ver minha retrospectiva',optional:'Todas as perguntas são opcionais. Suas respostas ficam neste dispositivo até você decidir compartilhar.',saved:'Salvo neste dispositivo',step:'ETAPA',of:'DE',add:'Adicionar',remove:'Remover',max:'Até cinco favoritos, na ordem que você escolher.',name:'Nome ou apelido',namePh:'Como podemos chamar você?',favoritePlayers:'Seus cinco favoritos',favoritePh:'Pesquise ou escreva o nome',tour:'Circuito',followed:'Quem você mais acompanhou?',followedPh:'Pesquise ou escreva o nome',favoriteTournament:'Torneio favorito',grandSlam:'Grand Slam favorito',surface:'Superfície favorita',dreamTournament:'Qual torneio você sonha ver ao vivo?',pick:'Escolha uma opção',match:'Sua partida mais memorável',matchPh:'Jogadores, torneio ou momento',moment:'O momento mais emocionante',rivalry:'Rivalidade favorita',surprise:'A maior surpresa',disappointment:'A maior decepção',wonHeart:'O jogador que conquistou sua torcida',patience:'Quem mais testou sua paciência',watched:'Quantas partidas você acha que assistiu?',watchedHint:'Sua estimativa, não uma estatística rastreada.',word:'Uma palavra para seu ano no tênis',style:'Que tipo de fã você é?',styleHint:'Escolha as que combinam com você; as respostas abaixo formam um perfil mais pessoal.',styles:{loyal:'A pessoa que acredita até o fim',historian:'A enciclopédia do tênis',chaos:'A pessoa que ama o caos',slam:'A entusiasta de Grand Slams',tactical:'A analista de tênis',nextgen:'A pessoa que acredita na nova geração',dreamer:'A sonhadora de quadra'},investment:'O quanto você se envolveu emocionalmente nesta temporada?',investmentOptions:{calm:'Tranquila e centrada',stressed:'Às vezes, tensa',attached:'Emocionalmente envolvida',crisis:'Cada partida era uma crise pessoal',recovery:'Preciso da pré-temporada para me recuperar'},ritual:'Qual é o seu ritual em dia de jogo? (Escolha até duas)',ritualOptions:{draw:'Conferir a chave obsessivamente',lucky:'Usar roupa da sorte',freeze:'Não me mexer nos pontos importantes',quiet:'Evitar as redes sociais',everyPoint:'Assistir a cada ponto',lateNight:'Virar a noite por uma partida',liveScore:'Atualizar o placar ao vivo',schedule:'Organizar o dia em torno do tênis'},aesthetic:'Qual é a sua estética de tênis?',aestheticOptions:{wimbledon:'Elegância de Wimbledon',roland:'Romance de Roland-Garros',australian:'Verão australiano',newYork:'Sessões noturnas em Nova York',club:'Clube clássico de tênis',minimal:'Minimalismo à beira da quadra'},customMatchHint:'Escolha uma sugestão do catálogo ou escreva uma lembrança. Uma resposta digitada será marcada como personalizada, sem validação como partida oficial.',customMatchLabel:'Entrada personalizada · não verificada no catálogo oficial',catalogMatchLabel:'Selecionada no catálogo disponível',wizard:[['As pessoas.','Os jogadores que fizeram você olhar a chave de outro jeito.'],['Os lugares.','Das quadras favoritas à viagem que ainda está nos seus planos.'],['Os momentos.','As partidas e viradas que ficaram com você.'],['Os sentimentos.','Toda a emoção — e a confusão — de acompanhar tênis.'],['O quadro geral.','Um pouco de perspectiva antes de contar sua história.']],result:'SUA RETROSPECTIVA ESTÁ PRONTA',readOnly:'Alguém compartilhou esta retrospectiva com você.',privateNote:'Suas respostas ficam neste dispositivo. O link só é criado quando você escolhe compartilhar.',previous:'Anterior',nextStory:'Próximo capítulo',download:'Baixar este capítulo',downloadSummary:'Baixar resumo completo',share:'Criar link público',shareLoading:'Criando link…',format:'Formato da imagem',story:'Instagram Stories · 1080 × 1920',portrait:'Instagram feed · 1080 × 1350',square:'Quadrado · 1080 × 1080',wide:'X / horizontal · 1600 × 900',shareNote:'O link público inclui suas respostas. Quem tiver o link poderá vê-las.',shareCopy:'Copiar link público',copySuccess:'Link copiado.',copyManual:'Selecione e copie o link abaixo.',shareError:'Não foi possível criar o link. Suas respostas continuam salvas aqui; tente novamente.',downloadError:'Não foi possível exportar a imagem neste dispositivo. Tente outro navegador.',noAnswer:'Não escolhido',noFav:'Seus cinco favoritos ainda não foram escolhidos.',personality:'Sua personalidade no tênis',criteria:'Como escolhemos',estimate:'SUA ESTIMATIVA',matchCount:'partidas assistidas',nextTitle:'Sua temporada não termina aqui.',nextText:'Continue a história: crie sua cartela de previsões para 2027 ou acompanhe seus favoritos no Match Time.',bingo:'Criar bingo de 2027',transfer:'Usar meu primeiro favorito no Bingo',app:'Conhecer o Match Time',startOwn:'Criar minha retrospectiva',privacy:'Suas respostas ficam neste dispositivo até você criar um link público.',source:'FONTE OFICIAL',otherSource:'SEGUNDA FONTE',chapters:['Sua era no tênis em 2026','Seu assunto que não saiu da cabeça','Seus cinco favoritos','A partida inesquecível','Seu relatório de emoções','Seu destino favorito no tênis','A maior surpresa','Sua personalidade de fã de tênis','Seu ano em números','Seu Tennis Wrapped 2026'],personalities:{obsessive:['A pessoa obcecada por tênis','Você reservou um espaço para o tênis em quase todos os dias.','Sua estimativa de 120 ou mais partidas tem prioridade.'],loyal:['A pessoa leal','Seus favoritos tiveram sua torcida em todas as chaves.','Você escolheu lealdade aos favoritos.'],historian:['A historiadora do tênis','Você aprecia o contexto: recordes, história e os bastidores do placar.','Você escolheu história e recordes.'],chaos:['A pessoa que ama o caos','Uma surpresa na chave é um convite para prestar ainda mais atenção.','Você escolheu surpresas e resultados inesperados.'],slam:['A romântica dos Grand Slams','Quatro torneios e mil razões para sentir tudo.','Você escolheu os Grand Slams.'],tactical:['A observadora tática','Você acompanha cada decisão entre os pontos.','Você escolheu detalhes e táticas.'],nextgen:['A pessoa que acredita na nova geração','Você já acompanha os nomes que podem definir a próxima era.','Você escolheu a nova geração.'],dreamer:['A sonhadora de quadra','Na sua imaginação, você já tem um lugar ao lado da quadra.','Você escolheu o sonho de assistir na quadra.'],fan:['Fã de tênis','Seu ano é feito das suas próprias lembranças.','Escolha um estilo ou responda às perguntas de personalidade para um perfil mais específico.'],courtsideRomantic:['A romântica à beira da quadra','Você ama o clima, os rituais e os detalhes que tornam um dia de tênis inesquecível.','Suas escolhas mostram carinho pelas tradições e pela experiência de acompanhar tênis.'],emotionalSupport:['A torcida de apoio emocional','Cada partida importou porque você sentiu cada virada junto com seus favoritos.','Suas respostas revelam uma conexão emocional intensa com o jogo.'],encyclopedia:['A enciclopédia do tênis','Você acompanha o que existe por trás do placar: a chave, a história e detalhes que passam despercebidos.','Suas escolhas mostram curiosidade por chaves, recordes e detalhes das partidas.'],grandSlamSocialite:['A socialite dos Grand Slams','As semanas dos majors são sua temporada dentro da temporada: grandes palcos e momentos para compartilhar.','Suas respostas se voltaram aos Grand Slams e à cultura do tênis.'],mainCharacter:['A protagonista do tênis','Você transforma o tênis na história do dia, da primeira olhada no placar ao último ponto.','Suas respostas colocam a experiência de fã no centro.'],midnight:['A guerreira das partidas noturnas','Partidas que avançam pela noite e placares ao vivo fazem parte da sua rotina de tênis.','Seus hábitos mostram gosto por partidas longas e acompanhamentos noturnos.']}}};
const FIELDS = ['name','mostFollowed','favoriteTournament','grandSlam','surface','dreamTournament','memorableMatch','memorableMatchSource','emotionalMoment','rivalry','surprise','disappointment','wonHeart','patience','watchedEstimate','word','fanStyle','emotionalInvestment','tennisAesthetic'];
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FAN_STYLES = ['loyal','historian','chaos','slam','tactical','nextgen','dreamer'];
export function cleanDraft(input = {}) { const out = {version:1,favorites:[]}; for(const key of FIELDS) out[key] = typeof input[key] === 'string' ? input[key].slice(0,key==='name'?80:180) : ''; out.watchedEstimate = /^\d{1,4}$/.test(out.watchedEstimate) && Number(out.watchedEstimate) <= 9999 ? out.watchedEstimate : ''; out.fanStyles = Array.isArray(input.fanStyles) ? [...new Set(input.fanStyles.filter(x=>FAN_STYLES.includes(x)))] : (FAN_STYLES.includes(out.fanStyle)?[out.fanStyle]:[]); out.fanStyle=out.fanStyles[0]||''; out.memorableMatchSource=['catalog','custom'].includes(input.memorableMatchSource)?input.memorableMatchSource:'';out.emotionalInvestment=['calm','stressed','attached','crisis','recovery'].includes(input.emotionalInvestment)?input.emotionalInvestment:'';out.tennisAesthetic=['wimbledon','roland','australian','newYork','club','minimal'].includes(input.tennisAesthetic)?input.tennisAesthetic:'';out.matchRituals=Array.isArray(input.matchRituals)?[...new Set(input.matchRituals.filter(x=>['draw','lucky','freeze','quiet','everyPoint','lateNight','liveScore','schedule'].includes(x)))].slice(0,2):[]; if(Array.isArray(input.favorites)) out.favorites = input.favorites.slice(0,5).filter(x=>x && typeof x.name === 'string' && x.name.trim()).map(x=>({name:x.name.trim().slice(0,80),tour:['ATP','WTA','Other'].includes(x.tour)?x.tour:'Other'}));
 const normalized=(key,legacy,max)=>{const values=Array.isArray(input[key])?input[key]:(legacy?[legacy]:[]),seen=new Set();return values.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim().slice(0,180)).filter(x=>{const k=foldSearch(x);if(seen.has(k))return false;seen.add(k);return true}).slice(0,max)};
 out.grandSlams=normalized('grandSlams',out.grandSlam,4);out.surfaces=normalized('surfaces',out.surface,4);out.favoriteTournaments=normalized('favoriteTournaments',out.favoriteTournament,5);out.followedPlayers=normalized('followedPlayers',out.mostFollowed,100);return out; }
let language='en', data=cleanDraft(), stage='landing', step=0, chapter=0, publicId='', publicURL='', toastTimer, volatileShares=[], exportURL='', exportFilename='', summaryPages=[], exportGeneration=0, saveFailed=false;
const $ = selector => document.querySelector(selector);
function t(key){ return TEXT[language][key] ?? TEXT.en[key]; }
const brandIcon='<span class="app-brand-icon" aria-hidden="true"></span>';
function branded(text){return safe(text).replace(/Match Time/g,`${brandIcon} Match Time`)}
function saveStatus(){return saveFailed?(language==='pt'?'Não foi possível salvar neste dispositivo. Suas alterações podem ser perdidas.':'Could not save on this device. Your changes may be lost.'):t('saved');}
function save(){ invalidateExport(); try{ localStorage.setItem(KEY,JSON.stringify(data));saveFailed=false; }catch{ saveFailed=true;toast(saveStatus()); }const status=$('[data-save-status]');if(status)status.textContent=saveStatus(); }
function load(){ try { return cleanDraft(JSON.parse(localStorage.getItem(KEY)||'{}')); } catch { return cleanDraft(); } }
function toast(message){const n=$('#toast'); if(!n) return; n.textContent=message;n.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.classList.remove('visible'),3500)}
function phrase(value){return value?.trim() || t('noAnswer')}
function surfaceName(value){const names={clay:['Clay court','Saibro'],grass:['Grass court','Grama'],hard:['Hard court','Piso duro'],carpet:['Carpet court','Carpete'],other:['Other','Outra']};return names[value]?.[language==='pt'?1:0] || phrase(value)}
function seasonDate(tag){
 return language==='pt'?tag.replace('FEB','FEV').replace('SEP','SET'):tag;
}
function revealSeason(event){
 // A fragment on the same page cannot reveal the section while the wizard
 // is open. Keep the answers and current step mounted, including unsaved input.
 if(stage==='landing'||publicId||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
 event.preventDefault();
 const section=$('#season');
 section.hidden=false;
 section.focus({preventScroll:true});
 section.scrollIntoView({block:'start'});
}
function renderSeason(){ $('#season-list').innerHTML=SEASON.map(item=>`<article class="season-row"><span class="number">${safe(seasonDate(item.tag))}</span><div><h3>${safe(item[language][0])}</h3><p>${safe(item[language][1])}</p></div><div><a href="${item.url}" target="_blank" rel="noopener noreferrer">${t('source')}</a>${item.extra?`<br><a href="${item.extra}" target="_blank" rel="noopener noreferrer">${t('otherSource')}</a>`:''}</div></article>`).join(''); document.querySelectorAll('[data-i18n]').forEach(n=>{ const v=t(n.dataset.i18n); if(n.dataset.i18n==='seasonTitle')n.innerHTML=v; else n.textContent=v }); }
function hasDraftAnswers(){return FIELDS.some(key=>Boolean(data[key]?.trim()))||['favorites','followedPlayers','favoriteTournaments','grandSlams','surfaces','fanStyles','matchRituals'].some(key=>data[key]?.length);}
function home(){return `<section class="hero"><div class="hero-copy"><span class="eyebrow hero-kicker">${t('kicker')}</span><h1>${t('heroTitle')}</h1><p class="hero-description">${t('heroDesc')}</p><button class="primary" data-action="start">${hasDraftAnswers() ? t('continue') : t('cta')}</button><div class="hero-foot"><strong>${t('heroMeta')}</strong><span>${t('heroMeta2')}</span></div></div><div class="hero-art" aria-hidden="true"><div class="orbit"></div><div class="cover"><div class="cover-top"><span class="brand-inline">${brandIcon} MATCH TIME</span><span>VOL. 26</span></div><div class="cover-title">${t('cover')}</div><div class="cover-number">’26</div><div class="cover-tag">${t('coverLabel')}</div></div><div class="hero-side">${language==='pt'?'UMA TEMPORADA INESQUECÍVEL':'A SEASON WORTH REMEMBERING'}</div></div></section>`}
function options(values,current){return `<option value="">${safe(t('pick'))}</option>`+values.map(v=>`<option value="${safe(v)}" ${current===v?'selected':''}>${safe(v)}</option>`).join('')}
function input(key,label,placeholder='',list='',full=false){return `<div class="field ${full?'full':''}"><label for="${key}">${safe(label)}</label><input id="${key}" data-field="${key}" maxlength="${key==='name'?80:180}" value="${safe(data[key])}" placeholder="${safe(placeholder)}" ${list?`data-search-source="${list}" autocomplete="off" aria-controls="search-${key}" ${key==='memorableMatch'&&data[key]&&data.memorableMatchSource!=='custom'?`data-search-selected="${safe(data[key])}"`:""}`:''}>${list?`<div class="search-results" id="search-${key}" data-search-for="${key}" role="status" aria-live="polite" hidden></div>`:''}${key==='memorableMatch'?`<small class="custom-match-note">${data.memorableMatchSource==='custom'?t('customMatchLabel'):data.memorableMatchSource==='catalog'?t('catalogMatchLabel'):t('customMatchHint')}</small>`:''}</div>`}
function dropdown(key,label,values,full=false){return `<div class="field ${full?'full':''}"><label for="${key}">${safe(label)}</label><select id="${key}" data-field="${key}">${options(values,data[key])}</select></div>`}
function translatedDropdown(key,label,values,full=true){return `<div class="field ${full?'full':''}"><label for="${key}">${safe(label)}</label><select id="${key}" data-field="${key}"><option value="">${safe(t('pick'))}</option>${Object.entries(values).map(([id,text])=>`<option value="${id}" ${data[key]===id?'selected':''}>${safe(text)}</option>`).join('')}</select></div>`}
function ritualChoices(){return `<fieldset class="field full survey-choices"><legend>${safe(t('ritual'))}</legend><div class="fan-styles-grid">${Object.entries(t('ritualOptions')).map(([id,label])=>`<label class="fan-style-option"><input type="checkbox" data-match-ritual="${id}" value="${id}" ${data.matchRituals.includes(id)?'checked':''}><span>${safe(label)}</span></label>`).join('')}</div></fieldset>`}
const RANK_CHOICES={grandSlams:['Australian Open','Roland-Garros','Wimbledon','US Open'],surfaces:['hard','clay','grass','carpet']};
const preferenceKey=value=>foldSearch(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
function canonicalTournament(value){const tournamentCatalog=catalogs['tournaments-list'].items;const key=preferenceKey(value);const matches=tournamentCatalog.filter(t=>[t.name,...(t.aliases||[])].some(name=>preferenceKey(name)===key));if(matches.length!==1)return value;const ambiguous=tournamentCatalog.some(t=>t!==matches[0]&&[t.name,...(t.aliases||[])].some(name=>` ${preferenceKey(name)} `.includes(` ${key} `)));return ambiguous?value:matches[0].name;}
function listLabel(key,value){if(key!=='surfaces')return value;return ({hard:language==='pt'?'Piso duro':'Hard Court',clay:language==='pt'?'Saibro':'Clay Court',grass:language==='pt'?'Grama':'Grass Court',carpet:language==='pt'?'Carpete':'Carpet Court'})[value]||value;}
function preferenceList(key,label,{search='',max=4,ranked=true}={}){
 const list=Array.isArray(data[key])?data[key]:[],id=`list-input-${key}`,choices=RANK_CHOICES[key];
 const inputMarkup=choices?`<select id="${id}" aria-label="${safe(label)}"><option value="">${safe(t('pick'))}</option>${choices.filter(x=>!list.includes(x)).map(x=>`<option value="${safe(x)}">${safe(listLabel(key,x))}</option>`).join('')}</select>`:`<input id="${id}" maxlength="80" autocomplete="off" data-search-source="${search}" aria-controls="search-${id}" placeholder="${safe(key==='followedPlayers'?t('followedPh'):(language==='pt'?'Pesquisar torneio':'Search tournaments'))}">`;
 const hint=key==='followedPlayers'?(language==='pt'?'Adicione até 100 jogadores.':'Add up to 100 players.'):(language==='pt'?`Adicione até ${max} e use as setas para ordenar.`:`Add up to ${max} and use the arrows to order them.`);
 return `<div class="field full"><label for="${id}">${safe(label)}</label><div class="add-row">${inputMarkup}<button type="button" class="secondary" data-list-action="add" data-list="${key}">${t('add')}</button></div>${search?`<div class="search-results" id="search-${id}" data-search-for="${id}" role="status" aria-live="polite" hidden></div>`:''}<small>${hint}</small><span id="list-error-${key}" class="error" role="status"></span><ol class="preference-list">${list.map((v,i)=>`<li><span>${ranked?`<strong>${i+1}.</strong> `:''}${safe(listLabel(key,v))}</span><span class="preference-controls">${ranked?`<button type="button" data-list-action="up" data-list="${key}" data-index="${i}" ${i===0?'disabled':''} aria-label="${language==='pt'?'Mover para cima':'Move up'} ${safe(listLabel(key,v))}">↑</button><button type="button" data-list-action="down" data-list="${key}" data-index="${i}" ${i===list.length-1?'disabled':''} aria-label="${language==='pt'?'Mover para baixo':'Move down'} ${safe(listLabel(key,v))}">↓</button>`:''}<button type="button" data-list-action="remove" data-list="${key}" data-index="${i}" aria-label="${safe(t('remove'))} ${safe(listLabel(key,v))}">×</button></span></li>`).join('')}</ol></div>`;
}
function wizardFields(){
 const d='';
 if(step===0)return d+input('name',t('name'),t('namePh'))+`<div class="field full"><label for="favorite-input">${t('favoritePlayers')}</label><div class="add-row"><input id="favorite-input" data-search-source="players-list" aria-controls="search-favorite-input" autocomplete="off" maxlength="80" placeholder="${t('favoritePh')}"><select id="favorite-tour" aria-label="${t('tour')}"><option>ATP</option><option>WTA</option><option value="Other">${language==='pt'?'Outro':'Other'}</option></select><button type="button" class="secondary" data-action="add-favorite">${t('add')}</button></div><div class="search-results" id="search-favorite-input" data-search-for="favorite-input" role="status" aria-live="polite" hidden></div><small>${t('max')}</small><div class="chips">${data.favorites.map((p,i)=>`<span class="chip">${safe(p.name)} · ${safe(p.tour==='Other'?searchText('Other','Outro'):p.tour)}<button type="button" data-action="remove-favorite" data-index="${i}" aria-label="${t('remove')} ${safe(p.name)}">×</button></span>`).join('')}</div><span id="favorite-error" class="error" role="status"></span></div>`+preferenceList('followedPlayers',t('followed'),{search:'players-list',max:100,ranked:false});
 if(step===1)return preferenceList('favoriteTournaments',t('favoriteTournament'),{search:'tournaments-list',max:5})+preferenceList('grandSlams',t('grandSlam'))+preferenceList('surfaces',t('surface'))+input('dreamTournament',t('dreamTournament'),'','tournaments-list');
 if(step===2)return d+input('memorableMatch',t('match'),t('matchPh'),'matches-list',true)+input('emotionalMoment',t('moment'),'', '',true)+input('rivalry',t('rivalry'),'','',true)+input('surprise',t('surprise'),'','',true);
 if(step===3)return d+input('disappointment',t('disappointment'),'','',true)+input('wonHeart',t('wonHeart'),t('followedPh'),'players-list',true)+input('patience',t('patience'),t('followedPh'),'players-list',true);
 return `<div class="field"><label for="watchedEstimate">${t('watched')}</label><input id="watchedEstimate" data-field="watchedEstimate" inputmode="numeric" pattern="[0-9]*" type="number" min="0" max="9999" value="${safe(data.watchedEstimate)}"><small>${t('watchedHint')}</small></div>`+input('word',t('word'),'','')+`<fieldset class="field full fan-styles"><legend>${t('style')}</legend><div class="fan-styles-grid">${Object.entries(t('styles')).map(([k,v])=>`<label class="fan-style-option"><input type="checkbox" data-fan-style="${k}" value="${k}" ${data.fanStyles.includes(k)?'checked':''}><span>${safe(v)}</span></label>`).join('')}</div><small>${t('styleHint')}</small></fieldset>`+translatedDropdown('emotionalInvestment',t('investment'),t('investmentOptions'))+ritualChoices()+translatedDropdown('tennisAesthetic',t('aesthetic'),t('aestheticOptions'));
}
function wizard(){const [title,description]=t('wizard')[step];return `<section class="workspace"><div class="workspace-head"><span class="steps">${t('step')} 0${step+1} ${t('of')} 05</span><button class="ghost" data-action="home">✕ <span class="sr-only">${language==='pt'?'Fechar':'Close'}</span></button></div><div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${(step+1)*20}%"></div></div><div class="wizard"><div class="wizard-title"><span class="eyebrow">${language==='pt'?'SEU ANO NO TÊNIS':'YOUR YEAR IN TENNIS'} / 2026</span><h1>${safe(title)}</h1><p>${safe(description)}</p><p class="hint">${t('optional')}</p></div><form id="wizard-form" novalidate><div class="form-grid">${wizardFields()}</div><div class="actions"><button class="secondary" type="button" data-action="back">${t('back')}</button><button class="primary" type="submit">${step===4?t('finish'):t('next')}</button></div><p class="hint" data-save-status role="status">${safe(saveStatus())}</p></form></div></section>`}
function fanStyleLabels(d){return (d.fanStyles||[]).map(k=>t('styles')[k]).filter(Boolean).join(' · ');}
function orderedText(values, map=x=>x){return values?.length?values.map((v,i)=>`${i+1}. ${map(v)}`).join(' · '):t('noAnswer')}
function storyData(d){const profileId=personalityFor(d),p=t('personalities')[profileId],selected=fanStyleLabels(d),ritualLabels=(d.matchRituals||[]).map(id=>t('ritualOptions')[id]).filter(Boolean),evidence=[d.emotionalInvestment?t('investmentOptions')[d.emotionalInvestment]:'',...ritualLabels,d.tennisAesthetic?t('aestheticOptions')[d.tennisAesthetic]:''].filter(Boolean).join(' · '),followed=d.followedPlayers||[], pages=[]; for(let i=0;i<followed.length;i+=8)pages.push(followed.slice(i,i+8)); if(!pages.length)pages.push([]); const slides=[
 {label:'THE INTRO',value:d.name?`${d.name}, ${language==='pt'?'este é o seu ano.':'this was your year.'}`:(language==='pt'?'Este foi o seu ano.':'This was your year.'),body:d.word?`${language==='pt'?'Em uma palavra':'In one word'}: ${d.word}`:t('privacy'),tone:'dark'},
 {label:'THE ROMAN EMPIRE',value:pages[0].join(' / ')||t('noAnswer'),body:language==='pt'?'Os jogadores que você acompanhou nesta temporada.':'The players you followed this season.',tone:'violet'},
 {label:'THE STARTING FIVE',value:d.favorites.length?d.favorites.map(p=>p.name).join(' / '):t('noFav'),body:language==='pt'?'Sua escolha. Sua ordem.':'Your picks. Your order.',tone:'cream'},
 {label:'THE MATCH',value:phrase(d.memorableMatch),body:phrase(d.emotionalMoment),note:d.memorableMatchSource==='custom'?t('customMatchLabel'):'',tone:'coral'},
 {label:'THE FEELINGS',value:phrase(d.disappointment),body:`${t('wonHeart')}: ${phrase(d.wonHeart)} · ${t('patience')}: ${phrase(d.patience)}`,tone:'dark'},
 {label:'THE DESTINATION',value:orderedText(d.favoriteTournaments),body:`${t('grandSlam')}: ${orderedText(d.grandSlams)} · ${t('surface')}: ${orderedText(d.surfaces,surfaceName)} · ${t('dreamTournament')}: ${phrase(d.dreamTournament)}`,tone:'violet'},
 {label:'THE PLOT TWIST',value:phrase(d.surprise),body:`${t('rivalry')}: ${phrase(d.rivalry)}`,tone:'cream'},
 {label:'YOUR TENNIS FAN PERSONALITY',value:p[0],body:p[1],note:`${[selected?`${language==='pt'?'Seus estilos':'Your fan styles'}: ${selected}`:'',evidence?`${language==='pt'?'Seu jeito de acompanhar':'How you experience tennis'}: ${evidence}`:''].filter(Boolean).join('. ')}${selected||evidence?'. ':''}${t('criteria')}: ${p[2]}`,tone:profileId},
 {label:t('estimate'),value:d.watchedEstimate?`${d.watchedEstimate} ${t('matchCount')}`:t('noAnswer'),body:t('watchedHint'),tone:'dark'},
 {label:'THE 2026 WRAPPED',value:d.name||(language==='pt'?'SEU ANO NO TÊNIS':'YOUR YEAR IN TENNIS'),body:`${d.favorites.map(x=>x.name).join(' / ') || t('noFav')} · ${p[0]} · ${phrase(d.word)}`,tone:'violet'}];
 const labelsPT={'THE INTRO':'A INTRODUÇÃO','THE ROMAN EMPIRE':'QUEM VOCÊ ACOMPANHOU','THE STARTING FIVE':'SEUS CINCO FAVORITOS','THE MATCH':'A PARTIDA','THE FEELINGS':'OS SENTIMENTOS','THE DESTINATION':'O DESTINO','THE PLOT TWIST':'A SURPRESA','YOUR TENNIS FAN PERSONALITY':'SUA PERSONALIDADE DE FÃ DE TÊNIS','THE 2026 WRAPPED':'RETROSPECTIVA 2026'};
 slides.forEach((slide,i)=>{slide.title=t('chapters')[i];if(language==='pt')slide.label=labelsPT[slide.label]||slide.label});
 slides.splice(2,0,...pages.slice(1).map((names,i)=>({label:language==='pt'?'QUEM VOCÊ ACOMPANHOU':'THE ROMAN EMPIRE',title:`${t('chapters')[1]} (${i+2}/${pages.length})`,value:names.join(' / '),body:language==='pt'?'Mais jogadores que você acompanhou.':'More players you followed.',tone:'violet'})));
 return slides;}
function story(){const slides=storyData(data), slide=slides[chapter], shared=!!publicId, palette=PERSONALITY_COLORS[slide.tone];return `<section class="story-page"><div class="story-top"><span class="eyebrow">${shared?t('readOnly'):t('result')}</span><span class="label">${String(chapter+1).padStart(2,'0')} / ${String(slides.length).padStart(2,'0')}</span></div><div class="story-layout"><article class="story-card ${slide.tone}" ${palette?`style="background:${palette[0]};color:${palette[1]}"`:''} id="story-card"><div><span class="story-kicker brand-inline">${brandIcon} MATCH TIME / ${safe(slide.label)}</span><h2>${safe(slide.title)}</h2><div class="story-value">${safe(slide.value)}</div><p>${safe(slide.body)}</p>${slide.note?`<p><strong>${safe(slide.note)}</strong></p>`:''}</div><div class="story-bottom">${language==='pt'?'SEU ANO NO TÊNIS':'YOUR YEAR IN TENNIS'} &nbsp; / &nbsp; 2026</div></article><aside class="story-copy"><span class="eyebrow brand-inline">${brandIcon} MATCH TIME / 2026</span><h3>${safe(slide.title)}</h3><p>${safe(shared?t('readOnly'):t('privateNote'))}</p><div class="story-nav"><button class="secondary" data-action="previous" ${chapter===0?'disabled':''}>${t('previous')}</button><button class="secondary" data-action="next-story" ${chapter===slides.length-1?'disabled':''}>${t('nextStory')}</button></div><div class="export-controls"><label for="export-format">${t('format')}</label><select id="export-format"><option value="story">${t('story')}</option><option value="portrait">${t('portrait')}</option><option value="square">${t('square')}</option><option value="wide">${t('wide')}</option></select><button class="primary" data-action="download">${t('download')}</button><button class="secondary" data-action="download-summary">${t('downloadSummary')}</button><div id="download-fallback" aria-live="polite">${exportLinkMarkup()}</div>${shared?`<a class="secondary" href="/wrapped/">${t('startOwn')}</a>${shareManager()}`:`<button class="secondary" data-action="share">${t('share')}</button><small class="hint">${t('shareNote')}</small><div id="share-result" aria-live="polite">${publicURL?shareResult():''}</div><button class="ghost" data-action="edit">${t('edit')}</button>${shareManager()}`}</div><h3>${t('nextTitle')}</h3><p>${branded(t('nextText'))}</p><a class="secondary" href="/bingo/">${t('bingo')}</a>${!shared && data.favorites.length?`<button class="ghost" data-action="transfer">${t('transfer')}</button>`:''}<a class="ghost" href="https://apps.apple.com/br/app/match-time/id6821471967" rel="noopener noreferrer">${branded(t('app'))}</a></aside></div></section>`}
function ownedShares(){let shares=[];try{const stored=JSON.parse(localStorage.getItem(SHARES_KEY)||'[]');if(Array.isArray(stored))shares=stored.filter(x=>x&&/^[A-Za-z0-9_-]{8,64}$/.test(x.id)&&typeof x.token==='string')}catch{}return [...shares,...volatileShares.filter(x=>!shares.some(y=>x.id===y.id))]}
function shareManager(){const shares=ownedShares();if(!shares.length)return '';return `<details><summary>${language==='pt'?'Gerenciar links publicados':'Manage published links'}</summary><p class="hint">${language==='pt'?'Você pode apagar links criados neste dispositivo enquanto os dados do navegador estiverem guardados.':'You can delete links created on this device while its browser data is retained.'}</p>${shares.map((item,i)=>`<div><a href="/w/${safe(item.id)}">${language==='pt'?'Link publicado':'Published link'} ${i+1}</a> <button class="ghost" data-action="delete-share" data-id="${safe(item.id)}">${language==='pt'?'Apagar':'Delete'}</button>${volatileShares.some(x=>x.id===item.id)?`<p class="error">${language==='pt'?'Salve este link privado para conseguir apagar a publicação. Não o compartilhe.':'Save this private link to delete the publication. Do not share it.'}</p><input readonly aria-label="${language==='pt'?'Link privado de exclusão':'Private deletion link'}" value="${safe(location.origin+'/w/'+item.id+'#delete='+encodeURIComponent(item.token))}">`:''}</div>`).join('')}</details>`}
function shareResult(){return `<label class="sr-only" for="public-link">${searchText('Public link','Link público')}</label><input id="public-link" readonly value="${safe(publicURL)}" style="width:100%;padding:.7rem;background:#160a2f;border:1px solid #aaa;color:white"><button class="ghost" data-action="copy">${t('shareCopy')}</button>`}
function exportLinkMarkup(){if(summaryPages.length)return `<p class="hint">${language==='pt'?'Resumo dividido em páginas para incluir todos os jogadores. Baixe cada página:':'Summary split into pages to include every player. Download each page:'}</p>`+summaryPages.map((page,i)=>`<p><a href="${safe(page.url)}" download="${safe(page.filename)}">${language==='pt'?'Baixar página':'Download page'} ${i+1}/${summaryPages.length}</a></p>`).join('');return exportURL?`<p class="hint">${language==='pt'?'Imagem pronta. Se o download não começar, use os links abaixo.':'Image ready. If the download does not start, use the links below.'}</p><p><a href="${safe(exportURL)}" download="${safe(exportFilename)}">${language==='pt'?'Baixar imagem':'Download image'}</a> · <a href="${safe(exportURL)}" target="_blank" rel="noopener noreferrer">${language==='pt'?'Abrir imagem':'Open image'}</a></p>`:''}
function invalidateExport(){const old=[exportURL,...summaryPages.map(page=>page.url)].filter(Boolean);exportURL='';exportFilename='';summaryPages=[];exportGeneration++;const fallback=$('#download-fallback');if(fallback)fallback.innerHTML='';if(old.length)setTimeout(()=>old.forEach(url=>URL.revokeObjectURL(url)),60000);}
function render(){
 cancelSearches();invalidateExport();
 $('.site-header .brand').setAttribute('aria-label',searchText('Match Time — Your Year in Tennis','Match Time — Seu ano no tênis'));
 $('.header-nav').setAttribute('aria-label',searchText('Explore','Explorar'));
 document.documentElement.lang=language==='pt'?'pt-BR':'en';$('.skip').textContent=language==='pt'?'Ir para o conteúdo':'Skip to content';$('.lang-label').textContent=language==='pt'?'Idioma':'Language';$('#language').setAttribute('aria-label',language==='pt'?'Idioma':'Language');$('.edition').textContent=language==='pt'?'EDIÇÃO 2026':'THE 2026 EDITION';$('#language').value=language;renderSeason();$('#season').hidden=stage!=='landing';$('#app').innerHTML=stage==='landing'?home():stage==='wizard'?wizard():story();}
function wrapCanvasText(ctx,text,x,y,maxWidth,lineHeight,maxLines=8){const words=String(text).split(/\s+/);let line='',count=0;for(const word of words){const next=line?`${line} ${word}`:word;if(ctx.measureText(next).width>maxWidth&&line){ctx.fillText(line,x,y);y+=lineHeight;count++;line=word;if(count>=maxLines-1)break}else line=next}if(line&&count<maxLines){ctx.fillText(line,x,y);y+=lineHeight}return y;}
function canvasLines(ctx,text,maxWidth){const lines=[];let line='';for(const original of String(text).split(/\s+/)){let word=Array.from(original);while(word.length&&ctx.measureText(word.join('')).width>maxWidth){let n=word.length;while(n>1&&ctx.measureText(word.slice(0,n).join('')).width>maxWidth)n--;if(ctx.measureText(word.slice(0,n).join('')).width>maxWidth)throw Error('text-too-long');if(line){lines.push(line);line=''}lines.push(word.slice(0,n).join(''));word=word.slice(n)}if(!word.length)continue;const next=line?`${line} ${word.join('')}`:word.join('');if(line&&ctx.measureText(next).width>maxWidth){lines.push(line);line=word.join('')}else line=next}if(line)lines.push(line);return lines.length?lines:[''];}
function drawFitted(ctx,text,x,y,width,height,startSize,{family='sans-serif',weight='700',color='#fff'}={}) {
  let size=Math.floor(startSize), lines=[];
  for(;size>=8;size--){ctx.font=`${weight} ${size}px ${family}`;lines=canvasLines(ctx,text,width);if(lines.length*size*1.14<=height)break;}
  if(size<8)throw Error('text-too-long');
  ctx.fillStyle=color;ctx.font=`${weight} ${size}px ${family}`;
  lines.forEach((line,i)=>ctx.fillText(line,x,y+size+i*size*1.14));
}
let exportBrandIcon;
function ensureExportBrand(retry,onError){if(!exportBrandIcon){exportBrandIcon=new Image();exportBrandIcon.src='/shared/brand-mark.png?v=20261215';}if(!exportBrandIcon.complete){exportBrandIcon.addEventListener('load',retry,{once:true});exportBrandIcon.addEventListener('error',()=>{exportBrandIcon=undefined;onError()},{once:true});return false;}if(!exportBrandIcon.naturalWidth){exportBrandIcon=undefined;onError();return false;}return true;}
function drawBrandBall(ctx,x,y,size){ctx.drawImage(exportBrandIcon,80,260,840,480,x,y,size*1.75,size)}
function drawFullSummary(ctx,w,h,followedNames=data.followedPlayers){
  const fields=[[t('name'),phrase(data.name)],[t('favoritePlayers'),data.favorites.map(p=>`${p.name} (${p.tour==='Other'?searchText('Other','Outro'):p.tour})`).join(', ')||t('noFav')],[t('followed'),followedNames.join(' · ')||t('noAnswer')],[t('favoriteTournament'),orderedText(data.favoriteTournaments)],[t('grandSlam'),orderedText(data.grandSlams)],[t('match'),`${phrase(data.memorableMatch)}${data.memorableMatchSource==='custom'?` (${t('customMatchLabel')})`:''}`],[t('disappointment'),phrase(data.disappointment)],[t('surprise'),phrase(data.surprise)],[t('wonHeart'),phrase(data.wonHeart)],[t('patience'),phrase(data.patience)],[t('rivalry'),phrase(data.rivalry)],[t('surface'),orderedText(data.surfaces,surfaceName)],[t('watched'),data.watchedEstimate ? `${data.watchedEstimate} (${t('estimate').toLowerCase()})` : t('noAnswer')],[t('dreamTournament'),phrase(data.dreamTournament)],[t('moment'),phrase(data.emotionalMoment)],[t('word'),phrase(data.word)],[t('personality'),[t('personalities')[personalityFor(data)][0],fanStyleLabels(data)].filter(Boolean).join(' · ')]];
  ctx.fillStyle='#291342';ctx.fillRect(0,0,w,h);const margin=w*.07,top=h*.19,columns=2,rows=Math.ceil(fields.length/columns),gap=w*.035,col=(w-2*margin-gap)/2,row=(h*.69)/rows;
  ctx.fillStyle='#b6f77f';ctx.font=`800 ${Math.round(w*.022)}px sans-serif`;drawBrandBall(ctx,margin,h*.07-w*.031,w*.04);ctx.fillText(language==='pt'?'MATCH TIME / SEU ANO NO TÊNIS':'MATCH TIME / YOUR YEAR IN TENNIS',margin+w*.08,h*.07);ctx.fillStyle='#fff';ctx.font=`${Math.round(Math.min(w*.068,h*.072))}px Georgia, serif`;ctx.fillText('2026 WRAPPED',margin,h*.145);
  fields.forEach(([label,value],i)=>{const x=margin+(i%columns)*(col+gap),y=top+Math.floor(i/columns)*row;ctx.strokeStyle='rgba(255,255,255,.25)';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+col,y);ctx.stroke();drawFitted(ctx,String(label).toUpperCase(),x,y+row*.02,col,row*.25,Math.max(8,Math.floor(Math.min(w*.015,row*.17))),{color:'#b6f77f'});drawFitted(ctx,value,x,y+row*.29,col,row*.65,Math.max(8,Math.floor(Math.min(w*.023,row*.3))))});
  ctx.fillStyle='#b6f77f';ctx.font=`800 ${Math.round(w*.018)}px sans-serif`;drawBrandBall(ctx,margin,h*.95-w*.026,w*.034);ctx.fillText(language==='pt'?'MATCH TIME / SUA HISTÓRIA. SEU TÊNIS.':'MATCH TIME / YOUR STORY. YOUR TENNIS.',margin+w*.07,h*.95);
}
function drawStoryImage(ctx,w,h,slide){
  const colors={...PERSONALITY_COLORS,dark:['#342154','#f5f0fa'],violet:['#6331b3','#fff'],cream:['#ece4d8','#25143a'],coral:['#f3aa93','#321c35']};const [bg,fg]=colors[slide.tone]||['#a7f268','#20113c'];ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);ctx.strokeStyle=fg;ctx.globalAlpha=.25;ctx.lineWidth=3;ctx.strokeRect(w*.045,h*.035,w*.91,h*.93);ctx.beginPath();ctx.arc(w*.9,h*.82,w*.35,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;const x=w*.1,width=w*.8;ctx.fillStyle=fg;ctx.font=`800 ${Math.round(w*.024)}px sans-serif`;drawBrandBall(ctx,x,h*.09-w*.031,w*.04);ctx.fillText(language==='pt'?'MATCH TIME / SEU ANO NO TÊNIS':'MATCH TIME / YOUR YEAR IN TENNIS',x+w*.08,h*.09);
  drawFitted(ctx,slide.title,x,h*.13,width,h*.17,Math.round(Math.min(w*.075,h*.07)),{family:'Georgia, serif',weight:'400',color:fg});
  drawFitted(ctx,slide.value,x,h*.32,width,h*.29,Math.round(Math.min(w*.062,h*.06)),{color:fg});
  const extra=slide.note?`${slide.body}  ${slide.note}`:slide.body;drawFitted(ctx,extra,x,h*.64,width,h*.23,Math.round(Math.min(w*.028,h*.03)),{weight:'400',color:fg});
  ctx.font=`800 ${Math.round(w*.022)}px sans-serif`;ctx.fillStyle=fg;drawBrandBall(ctx,x,h*.93-w*.027,w*.035);ctx.fillText('MATCH TIME / 2026',x+w*.07,h*.93);
}
async function exportSummaryPages(fmt,w,baseHeight,generation){
 const groups=[];for(let i=0;i<data.followedPlayers.length;i+=6)groups.push(data.followedPlayers.slice(i,i+6));
 const pages=[];
 try{for(let i=0;i<groups.length;i++){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=baseHeight;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');ctx.font='700 8px sans-serif';const counts=[groups[i].join(' · '),orderedText(data.favoriteTournaments),orderedText(data.grandSlams),orderedText(data.surfaces,surfaceName)].map(v=>canvasLines(ctx,v,w*.4125).length);const h=Math.max(baseHeight,Math.ceil((Math.max(...counts)*8*1.14+12)*9/(.69*.65)));if(h>16000)throw Error('text-too-long');canvas.height=h;drawFullSummary(ctx,w,h,groups[i]);ctx.fillStyle='#b6f77f';ctx.font=`700 ${Math.max(12,Math.round(w*.018))}px sans-serif`;ctx.fillText(`${i+1} / ${groups.length}`,w*.82,h*.95);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('Canvas unavailable');pages.push({url:URL.createObjectURL(blob),filename:`match-time-wrapped-summary-${fmt}-${i+1}-of-${groups.length}.png`});}
 if(generation!==exportGeneration){pages.forEach(page=>URL.revokeObjectURL(page.url));return;}for(const page of summaryPages)URL.revokeObjectURL(page.url);summaryPages=pages;const fallback=$('#download-fallback');if(fallback)fallback.innerHTML=exportLinkMarkup();toast(language==='pt'?'Resumo pronto: baixe todas as páginas pelos links.':'Summary ready: download each page using the links.');
 }catch(error){pages.forEach(page=>URL.revokeObjectURL(page.url));toast(error?.message==='text-too-long'?(language==='pt'?'Alguma resposta é longa demais para este formato.':'An answer is too long for this format.'):t('downloadError'));}}
function exportImage(summary=false){try{if(!ensureExportBrand(()=>exportImage(summary),()=>toast(t('downloadError'))))return;const generation=++exportGeneration,chapterNumber=chapter,fmt=$('#export-format')?.value || 'story';const [w,baseHeight]=({story:[1080,1920],portrait:[1080,1350],square:[1080,1080],wide:[1600,900]})[fmt];if(summary&&data.followedPlayers.length>6){exportSummaryPages(fmt,w,baseHeight,generation);return;}for(const page of summaryPages)URL.revokeObjectURL(page.url);summaryPages=[];const canvas=document.createElement('canvas');canvas.width=w;canvas.height=baseHeight;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');let h=baseHeight;if(summary){ctx.font='700 8px sans-serif';const longest=[data.followedPlayers.join(' · '),orderedText(data.favoriteTournaments),orderedText(data.grandSlams),orderedText(data.surfaces,surfaceName)].map(v=>canvasLines(ctx,v,w*.4125).length);h=Math.max(h,Math.ceil((Math.max(...longest)*8*1.14+12)*9/(.69*.65)));if(h>16000)throw Error('text-too-long');canvas.height=h;drawFullSummary(ctx,w,h);}else drawStoryImage(ctx,w,h,storyData(data)[chapter]);canvas.toBlob(blob=>{if(generation!==exportGeneration)return;if(!blob){toast(t('downloadError'));return}try{const nextURL=URL.createObjectURL(blob), oldURL=exportURL;exportURL=nextURL;exportFilename=`match-time-wrapped-${summary?'summary':String(chapterNumber+1).padStart(2,'0')}-${fmt}.png`;if(oldURL)URL.revokeObjectURL(oldURL);const fallback=$('#download-fallback');if(fallback)fallback.innerHTML=exportLinkMarkup();const link=document.createElement('a');link.href=nextURL;link.download=exportFilename;link.hidden=true;document.body.append(link);try{link.click()}finally{link.remove()}}catch{toast(t('downloadError'))}},'image/png')}catch(error){toast(error?.message==='text-too-long'?(language==='pt'?'Alguma resposta é longa demais para este formato. Encurte-a ou escolha outro formato.':'An answer is too long for this format. Shorten it or choose another format.'):t('downloadError'))}}
async function createShare(button){button.disabled=true;button.textContent=t('shareLoading');let result;try{const shares=ownedShares();localStorage.setItem(SHARES_KEY,JSON.stringify(shares));const response=await fetch('/api/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'wrapped',data})});if(!response.ok)throw Error('Share failed');result=await response.json();try{localStorage.setItem(SHARES_KEY,JSON.stringify([...shares,{id:result.id,token:result.editToken}]))}catch{volatileShares.push({id:result.id,token:result.editToken})}publicURL=new URL(result.url,location.origin).href;render();}catch{$('#share-result').innerHTML=`<p class="error">${t('shareError')}</p>`}finally{button.disabled=false;button.textContent=t('share')}}
async function deleteShare(id){const shares=ownedShares(),record=shares.find(x=>x.id===id);if(!record)return;if(!confirm(language==='pt'?'Apagar este link público? Quem o recebeu não poderá mais acessá-lo.':'Delete this public link? People who received it will no longer be able to open it.'))return;try{const r=await fetch(`/api/cards/${encodeURIComponent(id)}`,{method:'DELETE',headers:{Authorization:`Bearer ${record.token}`}});if(!r.ok&&r.status!==404)throw Error('Delete failed');volatileShares=volatileShares.filter(x=>x.id!==id);try{localStorage.setItem(SHARES_KEY,JSON.stringify(shares.filter(x=>x.id!==id)))}catch{}if(publicURL.endsWith('/w/'+id))publicURL='';if(publicId===id){publicId='';stage='landing';history.replaceState(null,'','/wrapped/')}render();toast(language==='pt'?'Link apagado.':'Link deleted.')}catch{toast(language==='pt'?'Não foi possível apagar o link. Tente novamente.':'Could not delete the link. Please try again.')}}
async function copyLink(){try{await navigator.clipboard.writeText(publicURL);toast(t('copySuccess'))}catch{$('#public-link')?.select();toast(t('copyManual'))}}
function dispatch(action,el){switch(action){case'start':stage='wizard';step=0;break;case'home':stage='landing';break;case'back':if(step>0)step--;else stage='landing';break;case'edit':stage='wizard';step=0;publicURL='';break;case'previous':chapter=Math.max(0,chapter-1);break;case'next-story':chapter=Math.min(storyData(data).length-1,chapter+1);break;case'add-favorite':{const name=$('#favorite-input').value.trim().slice(0,80),tour=$('#favorite-tour').value;if(!name){$('#favorite-error').textContent=language==='pt'?'Digite o nome do jogador.':'Enter a player name.';return}if(data.favorites.length>=5){$('#favorite-error').textContent=t('max');return}if(data.favorites.some(p=>preferenceKey(p.name)===preferenceKey(name))){$('#favorite-error').textContent=language==='pt'?'Este jogador já foi adicionado.':'This player is already on your list.';return}data.favorites.push({name,tour});publicURL='';save();break}case'remove-favorite':data.favorites.splice(Number(el.dataset.index),1);publicURL='';save();break;case'download':exportImage(false);return;case'download-summary':exportImage(true);return;case'share':createShare(el);return;case'copy':copyLink();return;case'delete-share':deleteShare(el.dataset.id);return;case'transfer':try{sessionStorage.setItem('matchtime.preference-transfer.v1',JSON.stringify({favorites:data.favorites}));location.href='/bingo/'}catch{toast(language==='pt'?'Não foi possível transferir os favoritos.':'Could not transfer favourites.')}return;default:return}render();window.scrollTo({top:0,behavior:'auto'});}
async function init(){
 installSearchEvents();
 document.querySelectorAll('[data-i18n="navSeason"]').forEach(link=>link.addEventListener('click',revealSeason));
 data=load();try{language=localStorage.getItem('matchpoint.experiences.language')==='pt'?'pt':'en'}catch{}const path=location.pathname.match(/^\/w\/([A-Za-z0-9_-]{8,64})\/?$/);if(path){const token=new URLSearchParams(location.hash.slice(1)).get('delete');if(token&&/^[A-Za-z0-9_-]{16,128}$/.test(token)){const shares=ownedShares().filter(x=>x.id!==path[1]);try{localStorage.setItem(SHARES_KEY,JSON.stringify([...shares,{id:path[1],token}]));history.replaceState(null,'',location.pathname)}catch{volatileShares.push({id:path[1],token})}}try{const r=await fetch(`/api/cards/${encodeURIComponent(path[1])}`);if(!r.ok)throw Error('Not found');const result=await r.json();if(result.kind!=='wrapped')throw Error('Wrong kind');data=cleanDraft(result.data);publicId=path[1];stage='story'}catch{stage='landing';toast(language==='pt'?'Link indisponível.':'That shared Wrapped could not be found.')}}render();$('#language').addEventListener('change',e=>{language=e.target.value==='pt'?'pt':'en';try{localStorage.setItem('matchpoint.experiences.language',language)}catch{}render()});document.addEventListener('input',e=>{if(e.target.dataset.field){const key=e.target.dataset.field;data[key]=String(e.target.value).slice(0,180);if(key==='memorableMatch'){data.memorableMatchSource=e.target.value?'custom':'';const note=e.target.parentElement?.querySelector('.custom-match-note');if(note)note.textContent=data.memorableMatchSource?t('customMatchLabel'):t('customMatchHint');}publicURL='';save()}});document.addEventListener('change',e=>{if(e.target.id==='export-format'){invalidateExport();return;}if(e.target.dataset.matchRitual){const key=e.target.dataset.matchRitual;if(!['draw','lucky','freeze','quiet','everyPoint','lateNight','liveScore','schedule'].includes(key))return;const current=data.matchRituals||[];if(e.target.checked&&current.length>=2){e.target.checked=false;toast(language==='pt'?'Escolha até dois rituais.':'Choose up to two rituals.');return;}data.matchRituals=e.target.checked?[...new Set([...current,key])]:current.filter(x=>x!==key);publicURL='';save();return;}if(e.target.dataset.fanStyle){const key=e.target.dataset.fanStyle;if(!FAN_STYLES.includes(key))return;data.fanStyles=e.target.checked?[...new Set([...data.fanStyles,key])]:data.fanStyles.filter(x=>x!==key);data.fanStyle=data.fanStyles[0]||'';publicURL='';save();return;}if(e.target.dataset.field){data[e.target.dataset.field]=String(e.target.value);publicURL='';save()}});document.addEventListener('keydown',e=>{if(e.target.id==='favorite-input'&&e.key==='Enter'){e.preventDefault();dispatch('add-favorite',e.target)}});document.addEventListener('submit',e=>{if(e.target.id!=='wizard-form')return;e.preventDefault();data=cleanDraft(data);save();if(step<4)step++;else{chapter=0;stage='story'}render();window.scrollTo({top:0,behavior:'auto'})});document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el&&!el.disabled)dispatch(el.dataset.action,el)})}
function installSearchEvents(){
 // Safari can blur the input on mouse-down without focusing the button.
 // Keep the list mounted through mouse-up, including a long press on "more".
 // Use mousedown so touch scrolling and keyboard activation remain native.
 document.addEventListener('mousedown',e=>{
  const field=document.activeElement;
  if(e.button!==0||!field?.dataset?.searchSource)return;
  const panel=e.target.closest?.('[data-search-for]');
  if(panel?.dataset.searchFor===field.id&&e.target.closest?.('.search-result'))e.preventDefault();
 });
 document.addEventListener('input',e=>{if(e.target?.dataset?.searchSource){delete e.target.dataset.searchSelected;delete e.target.dataset.searchLimit;updateSearch(e.target)}});
 document.addEventListener('focusin',e=>{if(e.target?.dataset?.searchSource)updateSearch(e.target)});
 document.addEventListener('click',e=>{
  const more=e.target.closest?.('[data-search-more]');
  if(more?.dataset?.searchMore){
   const field=document.getElementById(more.dataset.searchMore);
   if(!field)return;
   const source=field.dataset.searchSource,c=catalogs[source],limit=Number(field.dataset.searchLimit)||12;
   const available=matchingSearch(source,field.value).length;
   if(available<=limit){
    if(!c.nextCursor||c.controller)return;
    // The user can advance during a backoff. Keep the deadline, but replace
    // the scheduled retry with the next page instead of sending both requests.
    clearTimeout(c.timer);
    c.previousPartial=c.partial;
    c.previousStale=c.stale;
    c.cursor=c.nextCursor;
    c.visited.add(c.cursor);
    c.nextCursor='';
    c.attempts=0;
    scheduleCatalog(source);
   }
   field.dataset.searchLimit=String(Math.min(available,limit)+12);
   updateSearch(field);
   field.focus();
   return;
  }
  const retry=e.target.closest?.('[data-retry-match]');
  if(retry?.dataset?.retryMatch){
   const field=document.getElementById(retry.dataset.retryMatch);
   if(!field)return;
   const c=catalogs[field.dataset.searchSource];
   if(isBusy(c))return;
   if(c.state==='expired'||(c.state!=='error'&&(c.previousPartial||c.previousStale))){
    c.cursor='';
    c.nextCursor='';
    c.visited.clear();
    c.previousPartial=c.previousStale=false;
   }
   c.attempts=0;
   scheduleCatalog(field.dataset.searchSource);
   updateSearch(field);
   field.focus();
   return;
  }
  const option=e.target.closest?.('[data-search-value]');
  if(!option)return;
  const field=document.getElementById(option.dataset.searchTarget);
  if(!field)return;
  cancelLookup(catalogs[field.dataset.searchSource]);
  field.value=option.dataset.searchValue;
  field.dataset.searchSelected=field.value;
  if(field.id==='memorableMatch'){
   data.memorableMatchSource='catalog';
   const note=field.parentElement?.querySelector('.custom-match-note');
   if(note)note.textContent=t('catalogMatchLabel');
  }
  if(field.id==='favorite-input'&&['ATP','WTA'].includes(option.dataset.searchTour)){
   const tour=document.getElementById('favorite-tour');if(tour)tour.value=option.dataset.searchTour;
  }
  if(field.dataset.field){data[field.dataset.field]=field.value.slice(0,180);publicURL='';save();}
  field.focus();
  const panel=document.querySelector(`[data-search-for="${field.id}"]`);
  if(panel){panel.hidden=true;panel.innerHTML='';}
 });
 document.addEventListener('focusout',e=>{
  const field=e.target;
  if(!field?.dataset?.searchSource)return;
  setTimeout(()=>{
   // A render can replace the field and reuse its id before this timer fires.
   // A blur from the old field must not close the next search.
   if(field.isConnected===false)return;
   const panel=document.querySelector(`[data-search-for="${field.id}"]`);
   if(panel&&document.activeElement!==field&&!panel.contains(document.activeElement)){
    panel.hidden=true;
    if(document.activeElement?.dataset?.searchSource!==field.dataset.searchSource)cancelLookup(catalogs[field.dataset.searchSource]);
   }
  },180);
 });
}
function installPreferenceEvents(){
 const limits={grandSlams:4,surfaces:4,favoriteTournaments:5,followedPlayers:100};
 document.addEventListener('keydown',e=>{if(e.key!=='Enter'||!e.target.id?.startsWith('list-input-'))return;e.preventDefault();document.querySelector(`[data-list-action="add"][data-list="${e.target.id.slice(11)}"]`)?.click()});
 document.addEventListener('click',e=>{const button=e.target.closest?.('[data-list-action]');if(!button||button.disabled)return;const key=button.dataset.list,limit=limits[key];if(!limit)return;const list=Array.isArray(data[key])?data[key]:[],action=button.dataset.listAction,index=Number(button.dataset.index);
  if(action==='add'){const field=document.getElementById(`list-input-${key}`),raw=field?.value.trim().slice(0,80),value=key==='favoriteTournaments'&&raw?canonicalTournament(raw):raw;const error=document.getElementById(`list-error-${key}`);if(!value){error.textContent=language==='pt'?'Escolha ou digite uma opção.':'Choose or enter an option.';return}if(list.length>=limit){error.textContent=language==='pt'?`Limite de ${limit} opções.`:`Limit of ${limit} options.`;return}if(list.some(x=>preferenceKey(key==='favoriteTournaments'?canonicalTournament(x):x)===preferenceKey(value))){error.textContent=language==='pt'?'Esta opção já foi adicionada.':'This option is already selected.';return}if(RANK_CHOICES[key]&&!RANK_CHOICES[key].includes(value))return;list.push(value);
  }else if(action==='remove'&&Number.isInteger(index)&&index>=0&&index<list.length)list.splice(index,1);
  else if((action==='up'||action==='down')&&Number.isInteger(index)){const other=index+(action==='up'?-1:1);if(index<0||index>=list.length||other<0||other>=list.length)return;[list[index],list[other]]=[list[other],list[index]];}else return;
  data[key]=list;publicURL='';save();render();
  if(action==='up'||action==='down'){
   const moved=index+(action==='up'?-1:1);
   const next=moved===0?'down':moved===list.length-1?'up':action;
   document.querySelector(`[data-list-action="${next}"][data-list="${key}"][data-index="${moved}"]`)?.focus();
  }else document.querySelector(`[data-list-action="add"][data-list="${key}"]`)?.focus();
 });
}
if(typeof document!=='undefined'){installPreferenceEvents();init();}
