window.__animeHubAppEntered = true;
const LIVE_KEY='anime-hub-library-v1';
const GUEST_KEY='anime-hub-guest-library-v1';
const TEST_KEY='anime-hub-test-library-v1';
const GUEST_ARCHIVE_KEY='anime-hub-guest-archive-v1';
const TEST_ARCHIVE_KEY='anime-hub-test-archive-v1';
const GUEST_THEME_KEY='anime-hub-guest-theme-v1';
const LOADING_PERSONALITY_KEY='mugenate-loading-personality-v1';
const LOADING_PERSONALITIES=['immersive','minimal','reduced'];
function getLoadingPersonality(){try{const value=localStorage.getItem(LOADING_PERSONALITY_KEY);return LOADING_PERSONALITIES.includes(value)?value:'immersive';}catch{return 'immersive';}}
function setLoadingPersonality(value){const safe=LOADING_PERSONALITIES.includes(value)?value:'immersive';try{localStorage.setItem(LOADING_PERSONALITY_KEY,safe);}catch{}document.documentElement.dataset.loadingPersonality=safe;return safe;}
function mugenateLoadingCopy(context){const copy={boot:['PREPARING YOUR UNIVERSE','Finding your place in the anime universe…'],discover:['SEARCHING YOUR NEXT OBSESSION','Exploring the anime universe…'],library:['PREPARING YOUR COLLECTION','Gathering your saved stories…'],profile:['OPENING YOUR ANIME UNIVERSE','Bringing this profile into view…'],watchlist:['YOUR NEXT ADVENTURE AWAITS','Getting your next story ready…']};return copy[context]||copy.boot;}
function mugenateLoadingMarkup(context,extraClass=''){const copy=mugenateLoadingCopy(context);return '<div class="mugenate-inline-loader '+extraClass+'" role="status" aria-live="polite" aria-label="'+copy[0]+'"><span class="mugenate-loader-symbol" aria-hidden="true"></span><span class="mugenate-loader-wordmark">MUGENATE</span><span class="mugenate-loader-caption">'+copy[0]+'</span></div>';}
function setLibraryLoading(loading){const grid=document.getElementById('allGrid');if(!grid)return;if(!loading){grid.querySelectorAll('.mugenate-library-loader,.mugenate-library-skeleton').forEach(node=>node.remove());return;}if(grid.querySelector('.mugenate-library-loader'))return;for(let i=0;i<3;i++){const skeleton=document.createElement('article');skeleton.className='anime-card mugenate-library-skeleton';skeleton.setAttribute('aria-hidden','true');skeleton.innerHTML='<div class="mugenate-skeleton-block library-skeleton-poster"></div><div class="anime-card-body"><i class="mugenate-skeleton-line wide"></i><i class="mugenate-skeleton-line short"></i><i class="mugenate-skeleton-line"></i></div>';grid.append(skeleton);}const holder=document.createElement('div');holder.innerHTML=mugenateLoadingMarkup('library','mugenate-library-loader');grid.append(holder.firstElementChild);}
function updateBootLoaderContext(){const loader=document.getElementById('mugenateBootLoader');if(!loader)return;const requested=new URLSearchParams(location.search).get('view')||'home';const context=requested==='discover'?'discover':requested==='watchlist'?'watchlist':requested==='settings'?'library':'boot';const caption=loader.querySelector('.mugenate-loader-caption');if(caption)caption.textContent=mugenateLoadingCopy(context)[0];}
setLoadingPersonality(getLoadingPersonality());
let workspace='live';
let activeCloudUser=null;
let lastAuthSessionSignature=null;
let currentProfile=null;
let cloudPersistHook=null;
let cloudClient=null;
// Shared cloud-sync coordination state: the delete handler is outside startCloud().
let cloudSyncTimer=null;
let cloudSyncRunning=false;
let cloudSyncPending=false;
let cloudDeletionInProgress=false;
let guestTransferRunning=false;

// Canonical comparison for JSON records, ignoring object key order and undefined properties.
function stableJson(value){
  if(value===undefined)return 'null';
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
  return '{'+Object.keys(value).filter(key=>value[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+stableJson(value[key])).join(',')+'}';
}

function setSyncStatus(message, state='') {
  const el = $('syncStatus');
  if (el) { el.textContent = message; el.dataset.state = state; }
}
let detailFilms=[];
let detailSpecials=[];
const HUB_THEMES = ['midnight','sakura','ocean','ember','emerald','crimson','amethyst','arctic','volt','custom','founders'];
const LEGACY_THEME_MIGRATIONS = {'nakano-ichika':'ember','nakano-nino':'amethyst','nakano-miku':'ocean','nakano-yotsuba':'emerald','nakano-itsuki':'sakura'};
function normalizeHubTheme(theme){return LEGACY_THEME_MIGRATIONS[theme]||theme;}
const HUB_THEME_DEFAULTS = {background:'midnight',panel:'purple',accent:'purple'};
const HUB_THEME_PALETTES = {
  backgrounds:{
    midnight:{bg:'#100e18',sidebar:'#15121f',nav:'#29223a',muted:'#9690a5'},
    navy:{bg:'#101827',sidebar:'#121c2b',nav:'#26364a',muted:'#9cacc0'},
    forest:{bg:'#101a18',sidebar:'#14211b',nav:'#24392e',muted:'#9cb3a5'},
    charcoal:{bg:'#171719',sidebar:'#1e1d23',nav:'#34323b',muted:'#a4a1ac'}
  },
  panels:{
    purple:{panel:'#191624',panel2:'#211d2e',line:'#302a40'},
    navy:{panel:'#192333',panel2:'#26364a',line:'#34465d'},
    green:{panel:'#1b2924',panel2:'#26382f',line:'#3b5146'},
    burgundy:{panel:'#2a1b25',panel2:'#3a2633',line:'#503746'},
    slate:{panel:'#242329',panel2:'#302f37',line:'#46444e'}
  },
  accents:{
    purple:{accent:'#b18aff',strong:'#8e61e8'},
    sakura:{accent:'#ef91c1',strong:'#d66ca5'},
    ocean:{accent:'#5bc3dc',strong:'#329bb8'},
    ember:{accent:'#ef9562',strong:'#d97543'},
    emerald:{accent:'#70d6a5',strong:'#3fae7c'},
    crimson:{accent:'#f07886',strong:'#d94d62'},
    gold:{accent:'#e8c36a',strong:'#c49b3f'},
    ice:{accent:'#91bfff',strong:'#5c91d8'},
    volt:{accent:'#ffd629',strong:'#eabf13'}
  }
};
function sanitizeHubThemeSettings(value={}) {
  const settings=value&&typeof value==='object'?value:{};
  const allowed=(group,key,fallback)=>Object.prototype.hasOwnProperty.call(HUB_THEME_PALETTES[group],key)?key:fallback;
  return {
    background:allowed('backgrounds',settings.background,'midnight'),
    panel:allowed('panels',settings.panel,'purple'),
    accent:allowed('accents',settings.accent,'purple')
  };
}
function accessibleButtonText(colors) {
  const luminance=hex=>{
    const values=[0,2,4].map(index=>parseInt(hex.replace('#','').slice(index,index+2),16)/255);
    const linear=values.map(value=>value<=.04045?value/12.92:Math.pow((value+.055)/1.055,2.4));
    return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
  };
  const contrast=(a,b)=>{
    const pair=[luminance(a),luminance(b)].sort((x,y)=>y-x);
    return (pair[0]+.05)/(pair[1]+.05);
  };
  const candidates=['#101010','#ffffff'];
  return candidates.sort((a,b)=>{
    const score=color=>Math.min(...colors.map(stop=>contrast(color,stop)));
    return score(b)-score(a);
  })[0];
}
function applyHubTheme(theme='midnight',settings={}) {
  theme=normalizeHubTheme(theme);const safeTheme=HUB_THEMES.includes(theme)?theme:'midnight';
  const root=document.documentElement,style=root.style;
  root.dataset.hubTheme=safeTheme;
  root.dataset.loaderAccent=safeTheme==='custom'?sanitizeHubThemeSettings(settings).accent:safeTheme;
  ['--bg','--panel','--panel2','--line','--muted','--hub-sidebar','--hub-nav-active','--hub-accent','--hub-accent-strong','--hub-accent-soft','--purple','--purple2','--pink','--hub-button','--hub-button-text','--hub-glow','--hub-welcome'].forEach(name=>style.removeProperty(name));
  if(safeTheme==='custom'){
    const selected=sanitizeHubThemeSettings(settings);
    const bg=HUB_THEME_PALETTES.backgrounds[selected.background];
    const panels=HUB_THEME_PALETTES.panels[selected.panel];
    const accent=HUB_THEME_PALETTES.accents[selected.accent];
    const set=(name,value)=>style.setProperty(name,value);
    set('--bg',bg.bg);set('--hub-sidebar',bg.sidebar);set('--hub-nav-active',bg.nav);set('--muted',bg.muted);
    set('--panel',panels.panel);set('--panel2',panels.panel2);set('--line',panels.line);
    set('--hub-accent',accent.accent);set('--hub-accent-strong',accent.strong);set('--hub-accent-soft',accent.accent+'26');
    set('--purple',accent.accent);set('--purple2',accent.strong);set('--pink',accent.accent);
    set('--hub-button',`linear-gradient(120deg,${accent.accent},${accent.strong})`);set('--hub-button-text',accessibleButtonText([accent.accent,accent.strong]));
    set('--hub-glow',accent.accent+'33');
    set('--hub-welcome',`radial-gradient(ellipse at 80% 45%,${accent.strong}66 0%,${panels.panel2} 42%,${bg.bg} 78%)`);
  }
  return safeTheme;
}
function readSavedGuestTheme(){
  try{
    const saved=JSON.parse(localStorage.getItem(GUEST_THEME_KEY)||'null');
    return {theme_key:HUB_THEMES.includes(saved?.theme_key)?saved.theme_key:'midnight',theme_settings:sanitizeHubThemeSettings(saved?.theme_settings)};
  }catch{return {theme_key:'midnight',theme_settings:sanitizeHubThemeSettings()};}
}
function saveGuestTheme(theme_key,theme_settings){
  const saved={theme_key:HUB_THEMES.includes(theme_key)?theme_key:'midnight',theme_settings:sanitizeHubThemeSettings(theme_settings)};
  localStorage.setItem(GUEST_THEME_KEY,JSON.stringify(saved));
  return saved;
}
function applySavedGuestTheme(){
  const saved=readSavedGuestTheme();
  applyHubTheme(saved.theme_key,saved.theme_settings);
  return saved;
}
applySavedGuestTheme();
const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
function titleKey(value){return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');}
const knownAnimeAliases = {
  "im getting married to a girl in my class": ["I'm Getting Married to a Girl I Hate in My Class"],
  "tune into the midnight heart": ["Tune In to the Midnight Heart", "Mayonaka Heart Tune"],
  "frieren beyond journeys end": ["Frieren: Beyond Journey's End", "Sousou no Frieren"]
};
function artworkSearchTerms(entry){
  const base=[entry?.title,...(Array.isArray(entry?.aliases)?entry.aliases:[]),...(Array.isArray(entry?.catalogue?.aliases)?entry.catalogue.aliases:[])].filter(Boolean);
  for(const value of [...base]) base.push(...(knownAnimeAliases[titleKey(value)]||[]));
  return [...new Map(base.map(value=>[titleKey(value),String(value).trim()])).values()].filter(Boolean).slice(0,5);
}
function scoreArtworkMatch(entry, item){
  const wanted=artworkSearchTerms(entry).map(titleKey).filter(Boolean);
  const found=[item?.title,item?.original_title].map(titleKey).filter(Boolean);
  let best=0;
  for(const a of wanted) for(const b of found){
    if(a===b) best=Math.max(best,100);
    else if(a.length>5&&b.length>5&&(a.startsWith(b)||b.startsWith(a))) best=Math.max(best,94);
    const at=a.split(' ').filter(Boolean), bt=b.split(' ').filter(Boolean);
    if(at.length<2||bt.length<2) continue;
    const overlap=at.filter(token=>bt.includes(token)).length;
    const shorter=Math.min(at.length,bt.length), longer=Math.max(at.length,bt.length);
    const coverage=overlap/shorter, balance=shorter/longer;
    if(coverage>=0.9&&balance>=0.7) best=Math.max(best,78+coverage*12+balance*5);
  }
  return best;
}
function animeIdentityKeys(item){return [...new Set([item?.title,...(Array.isArray(item?.aliases)?item.aliases:[]),...(Array.isArray(item?.catalogue?.aliases)?item.catalogue.aliases:[])].map(titleKey).filter(Boolean))];}
function findAnimeDuplicate(candidate,excludingId=''){
  const candidateProviderId=String(candidate?.catalogue?.providerId||'');
  const candidateProvider=String(candidate?.catalogue?.provider||'');
  const candidateMediaType=String(candidate?.catalogue?.mediaType||'');
  if(candidateProviderId){
    const providerMatch=anime.find(existing=>existing.id!==excludingId&&String(existing.catalogue?.providerId||'')===candidateProviderId&&String(existing.catalogue?.provider||'')===candidateProvider&&String(existing.catalogue?.mediaType||'')===candidateMediaType);
    if(providerMatch)return providerMatch;
  }
  const keys=new Set(animeIdentityKeys(candidate));
  return anime.find(existing=>{
    if(existing.id===excludingId)return false;
    const existingProviderId=String(existing?.catalogue?.providerId||'');
    if(candidateProviderId&&existingProviderId)return false;
    return animeIdentityKeys(existing).some(key=>keys.has(key));
  });
}
function normalizeTvEpisodeStates(item){
  const states=item?.tvEpisodeStates&&typeof item.tvEpisodeStates==='object'?{...item.tvEpisodeStates}:{};
  (Array.isArray(item?.watchedEpisodes)?item.watchedEpisodes:[]).forEach(key=>{
    const id=String(key);
    if(!states[id])states[id]={watched:true,updatedAt:0};
  });
  return states;
}
function mergeTvEpisodeStates(existing,incoming){
  const oldStates=normalizeTvEpisodeStates(existing),newStates=normalizeTvEpisodeStates(incoming),merged={...oldStates};
  Object.entries(newStates).forEach(([key,state])=>{
    const previous=merged[key];
    if(!previous||Number(state?.updatedAt||0)>=Number(previous.updatedAt||0))merged[key]=state;
  });
  return merged;
}
function mergeAnimeEntries(existing,incoming){
  const merged={...existing,...incoming,id:existing.id,title:existing.title||incoming.title};
  const seasonMap=new Map();
  [...(existing.seasons||[]),...(incoming.seasons||[])].forEach(season=>{
    const number=Number(season?.number)||1;
    const previous=seasonMap.get(number)||{number,episode:0,total:0};
    seasonMap.set(number,{
      ...previous,...season,number,
      episode:Math.max(Number(previous.episode)||0,Number(season?.episode)||0),
      total:Math.max(Number(previous.total)||0,Number(season?.total)||0)
    });
  });
  merged.seasons=[...seasonMap.values()].sort((a,b)=>a.number-b.number);
  merged.currentSeason=Math.max(Number(existing.currentSeason)||1,Number(incoming.currentSeason)||1);
  let active=merged.seasons.find(season=>Number(season.number)===merged.currentSeason);
  if(!active){active=merged.seasons[0]||{number:1,episode:0,total:0};merged.currentSeason=Number(active.number)||1;}
  merged.episode=Number(active.episode)||0;
  merged.total=Number(active.total)||0;
  const tvEpisodeStates=mergeTvEpisodeStates(existing,incoming);
  merged.tvEpisodeStates=tvEpisodeStates;
  merged.watchedEpisodes=Object.entries(tvEpisodeStates).filter(([,state])=>state&&state.watched).map(([key])=>String(key));
  const statusRank={interested:1,watchlist:2,dropped:3,paused:4,watching:5,completed:6};
  const oldStatus=String(existing.status||''),newStatus=String(incoming.status||'');
  merged.status=(statusRank[newStatus]||0)>=(statusRank[oldStatus]||0)?(newStatus||oldStatus):oldStatus;
  merged.favourite=!!(existing.favourite||incoming.favourite);
  merged.priority=incoming.priority||existing.priority||'';
  const oldNote=String(existing.note||'').trim(),newNote=String(incoming.note||'').trim();
  merged.note=oldNote&&newNote&&oldNote!==newNote?oldNote+'\n\n'+newNote:(newNote||oldNote);
  merged.catalogue={...(existing.catalogue||{}),...(incoming.catalogue||{})};
  merged.episodeGuide=incoming.episodeGuide||existing.episodeGuide;
  merged.poster=incoming.poster||existing.poster||'';
  merged.contentProgress=mergeContentProgress(existing.contentProgress,incoming.contentProgress);
  return normalize(merged);
}
const starter = [
['Jujutsu Kaisen','completed'],['Dr. Stone','completed'],['Demon Slayer','completed'],['SPY×FAMILY','completed'],
['Alya Sometimes Hides Her Feelings in Russian','completed'],['The Fragrant Flower Blooms with Dignity','completed'],
['More Than a Married Couple, but Not Lovers','completed'],["Shikimori's Not Just a Cutie",'completed'],
["Gals Can't Be Kind to Otaku!?",'completed'],['BOFURI','completed'],
['I Made Friends with the Second Prettiest Girl in My Class','completed'],
['The Angel Next Door Spoils Me Rotten','completed'],['Charlotte','completed'],
['My Love Story with Yamada-kun at Lv999','completed'],['I Want This Love Game to End!','completed'],
['Horimiya','completed'],['The Eminence in Shadow','completed'],
['Hunter x Hunter','watchlist','Must Watch'],['Frieren: Beyond Journey’s End','watchlist','Must Watch'],
['Mob Psycho 100','watchlist','Must Watch'],['The Dangers in My Heart','watchlist','Definitely Watch'],
['Makeine: Too Many Losing Heroines!','watchlist','Definitely Watch'],
['My Dress-Up Darling','watchlist','Definitely Watch'],['Golden Time','watchlist','Definitely Watch'],
['That Time I Got Reincarnated as a Slime','watchlist','Definitely Watch'],
['Classroom of the Elite','watchlist','Definitely Watch'],['Chainsaw Man','watchlist','Maybe Later'],
['Overflow','watchlist','Maybe Later'],['And You Thought There Is Never a Girl Online?','watchlist','Maybe Later'],
["I'm Getting Married to a Girl in My Class",'watchlist','Maybe Later'],
['Overgeared','watchlist'],['Tune Into the Midnight Heart','watchlist'],
['Oshi no Ko','watching'],['My Teen Romantic Comedy SNAFU','interested']
].map(([title,status,priority=''])=>({id:'seed-'+slug(title),title,status,priority,episode:title==='Oshi no Ko'?2:0,total:0,seasons:[{number:1,episode:title==='Oshi no Ko'?2:0,total:0}],currentSeason:1,poster:'',note:'',favourite:['Alya Sometimes Hides Her Feelings in Russian','The Fragrant Flower Blooms with Dignity','The Angel Next Door Spoils Me Rotten'].includes(title),anilistId:null}));
const requestedHomeView=new URLSearchParams(location.search).get('view');
const requestedAuthMode=new URLSearchParams(location.search).get('auth');
let anime=[],archivedAnime=[],currentView=['home','watching','watchlist','completed','all','discover','settings','feedback','staff'].includes(requestedHomeView)?requestedHomeView:'home',metadataBusy=false;
let publicLandingManuallyDismissed=requestedAuthMode==='signin';
let landingAuthRequested=requestedAuthMode==='signin';
let workspaceAuthRequested=false;
let publicLandingVisible=(!requestedHomeView||requestedHomeView==='home')&&!new URLSearchParams(location.search).get('profile')&&!landingAuthRequested;
let discoverPage=1,discoverLoading=false,discoverHasMore=true,discoverItems=[],discoverRequestToken=0;
let discoverWaitingForClient=false;
let publicAnimeCollection=[];
let detailEpisodeGuide=null;
let detailSelectedSeason=1;
let detailSelectedWorkKey="";
let detailEpisodeReadOnly=true;
let selectedCatalogueItem=null;
let editorAnimeRef=null;
let editorEpisodeGuide=null;
let editorWatchedEpisodes=new Set();
let editorSelectedSeason=1;
const $=id=>document.getElementById(id);

function setAuthMessage(message) {
  const el = $('authMessage');
  if (el) el.textContent = message;
}
const failedArtworkIds=new Set();
document.addEventListener('error',event=>{
  const image=event.target;
  if(!(image instanceof HTMLImageElement)||!image.matches('img[data-anime-artwork]'))return;
  const entryId=image.dataset.animeArtworkId;
  if(entryId)failedArtworkIds.add(String(entryId));
  const fallback=document.createElement('div');
  fallback.className=image.dataset.artworkFallbackClass||'poster-placeholder';
  fallback.textContent=image.dataset.artworkFallbackLabel||'✦';
  fallback.setAttribute('aria-label','Artwork unavailable');
  image.replaceWith(fallback);
},true);
function normalizeContentProgress(value){
  const source=value&&typeof value==='object'?value:{};
  const works=source.works&&typeof source.works==='object'?source.works:{};
  const normalized={};
  Object.entries(works).forEach(([key,work])=>{
    if(!key||!work||typeof work!=='object')return;
    const episodeStates=work.episodeStates&&typeof work.episodeStates==='object'?{...work.episodeStates}:{};
    (Array.isArray(work.watchedEpisodes)?work.watchedEpisodes:[]).forEach(episode=>{
      const id=String(episode);
      if(!episodeStates[id])episodeStates[id]={watched:true,updatedAt:Number(work.updatedAt)||0};
    });
    const watchedEpisodes=Object.entries(episodeStates).filter(([,state])=>state&&state.watched).map(([id])=>String(id));
    normalized[String(key)]={
      ...work,
      watched:!!work.watched,
      watchedUpdatedAt:Number(work.watchedUpdatedAt)||0,
      episodeStates,
      watchedEpisodes
    };
  });
  return {works:normalized};
}
function mergeContentProgress(existing,incoming){
  const oldWorks=normalizeContentProgress(existing).works;
  const newWorks=normalizeContentProgress(incoming).works;
  const works={};
  [...new Set([...Object.keys(oldWorks),...Object.keys(newWorks)])].forEach(key=>{
    const oldWork=oldWorks[key]||{},newWork=newWorks[key]||{};
    const oldStamp=Number(oldWork.watchedUpdatedAt)||0,newStamp=Number(newWork.watchedUpdatedAt)||0;
    const episodeStates={...(oldWork.episodeStates||{})};
    Object.entries(newWork.episodeStates||{}).forEach(([id,state])=>{
      const previous=episodeStates[id];
      if(!previous||Number(state?.updatedAt||0)>=Number(previous.updatedAt||0))episodeStates[id]=state;
    });
    const latest=newStamp>=oldStamp?newWork:oldWork;
    works[key]={
      ...oldWork,...newWork,...latest,
      watched:!!latest.watched,
      watchedUpdatedAt:Math.max(oldStamp,newStamp),
      episodeStates,
      watchedEpisodes:Object.entries(episodeStates).filter(([,state])=>state&&state.watched).map(([id])=>String(id))
    };
  });
  return {works};
}
function contentWorkKey(work){
  return String(work?.key||((work?.provider||'anilist')+':'+String(work?.id??''))).trim();
}
function contentWorkProgress(item,key){
  return normalizeContentProgress(item?.contentProgress).works[String(key)]||{watched:false,watchedEpisodes:[]};
}
function normalize(a){
  a={...a};
  a.seasons=Array.isArray(a.seasons)&&a.seasons.length?a.seasons:[{number:1,episode:Number(a.episode)||0,total:Number(a.total)||0}];
  a.currentSeason=Number(a.currentSeason)||a.seasons[0].number||1;
  const active=a.seasons.find(s=>Number(s.number)===a.currentSeason)||a.seasons[0];
  a.episode=Number(active.episode)||0;
  a.total=Number(active.total)||0;
  a.contentProgress=normalizeContentProgress(a.contentProgress);
  return a;
}
// Keep provider episode-group structure, but present season labels consistently in English.
function displaySeasonLabel(season){
  const number=Math.max(1,Number(season?.number)||1);
  const raw=String(season?.name||'').trim();
  if(!raw)return 'Season '+number;
  const volume=raw.match(/\b(?:volume|vol\.?|part|cour|cour\s*)\s*[-:#]?\s*(\d+)\b/i);
  const localizedSeason=raw.match(/\b(?:staffel|temporada|saison|stagione|temporada|seizoen|sezon|season)\s*(\d+)\b/i);
  if(/\bcour\b/i.test(raw))return 'Season '+number;
  if(localizedSeason){
    const part=raw.match(/\b(?:volume|vol\.?|part)\s*[-:#]?\s*(\d+)\b/i);
    return 'Season '+Number(localizedSeason[1])+(part?' · Part '+part[1]:'');
  }
  if(/^season\s*\d+$/i.test(raw))return 'Season '+number;
  if(volume&&/^\s*(?:volume|vol\.?|part)\b/i.test(raw))return 'Season '+number+' · Part '+volume[1];
  return raw;
}
function load(key=LIVE_KEY,includeStarter=true){try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(!Array.isArray(saved))return includeStarter?starter.map(normalize):[];const merged=saved.map(normalize);if(includeStarter){const names=new Set(merged.map(a=>slug(a.title)));starter.forEach(s=>{if(!names.has(slug(s.title)))merged.push(normalize(s));});}return merged;}catch{return includeStarter?starter.map(normalize):[];}}
function userStorageKey(userId){return 'anime-hub-library-user-'+String(userId);}
function userArchiveStorageKey(userId){return 'anime-hub-archive-user-'+String(userId);}
function loadArchiveStorage(key){try{const value=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(value)?value.map(normalize):[];}catch{return [];}}
function findArchivedAnimeDuplicate(candidate){
 const pid=String(candidate?.catalogue?.providerId||''),provider=String(candidate?.catalogue?.provider||''),type=String(candidate?.catalogue?.mediaType||'');
 if(pid){const match=archivedAnime.find(a=>String(a.catalogue?.providerId||'')===pid&&String(a.catalogue?.provider||'')===provider&&String(a.catalogue?.mediaType||'')===type);if(match)return match;}
 const keys=new Set(animeIdentityKeys(candidate));return archivedAnime.find(a=>animeIdentityKeys(a).some(k=>keys.has(k)))||null;
}
async function archiveAnimeEntry(selected){
 if(workspace!=='live'||!activeCloudUser){
  const archiveKey=workspace==='test'?TEST_ARCHIVE_KEY:GUEST_ARCHIVE_KEY;
  const libraryKey=workspace==='test'?TEST_KEY:GUEST_KEY;
  const nextArchive=[...archivedAnime.filter(a=>String(a.id)!==String(selected.id)),normalize(selected)];
  const nextAnime=anime.filter(a=>String(a.id)!==String(selected.id));
  const previousArchive=localStorage.getItem(archiveKey);
  try{
   localStorage.setItem(archiveKey,JSON.stringify(nextArchive));
   localStorage.setItem(libraryKey,JSON.stringify(nextAnime));
  }catch(error){
   try{if(previousArchive===null)localStorage.removeItem(archiveKey);else localStorage.setItem(archiveKey,previousArchive);}catch(rollbackError){console.error('MUGENATE archive rollback failed:',rollbackError);}
   throw error;
  }
  archivedAnime=nextArchive;anime=nextAnime;return true;
 }
 const user=activeCloudUser,id=String(selected.id);if(!cloudClient)throw new Error('Cloud connection is unavailable.');
 const until=Date.now()+15000;while(cloudSyncRunning&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100));if(cloudSyncRunning)throw new Error('Cloud sync is still running. Try again shortly.');
 cloudDeletionInProgress=true;clearTimeout(cloudSyncTimer);
 try{
  const {error:ae}=await cloudClient.from('anime_archive').upsert({user_id:user.id,id,data:selected,archived_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:'user_id,id'});if(ae)throw ae;
  const {data:av,error:ave}=await cloudClient.from('anime_archive').select('id').eq('user_id',user.id).eq('id',id);if(ave)throw ave;if(!av?.length)throw new Error('Archive copy could not be verified.');
  const {data:deleted,error:de}=await cloudClient.from('anime_entries').delete().eq('user_id',user.id).eq('id',id).select('id');
  if(de||!deleted?.length){await cloudClient.from('anime_archive').delete().eq('user_id',user.id).eq('id',id);throw de||new Error('Active record was not removed; your anime remains in the library.');}
  const nextAnime=anime.filter(a=>String(a.id)!==id),nextArchive=[...archivedAnime.filter(a=>String(a.id)!==id),normalize(selected)];
  anime=nextAnime;archivedAnime=nextArchive;
  localStorage.setItem(userStorageKey(user.id),JSON.stringify(anime));localStorage.setItem(userArchiveStorageKey(user.id),JSON.stringify(archivedAnime));return true;
 }finally{cloudDeletionInProgress=false;if(cloudSyncPending&&activeCloudUser?.id===user.id&&workspace==='live'){cloudSyncPending=false;cloudPersistHook?.();}}
}
async function restoreArchivedAnime(entry,candidate=null){
 const archived=archivedAnime.find(a=>String(a.id)===String(entry.id))||entry;
 const sameIdActive=anime.find(a=>String(a.id)===String(archived.id));
 const duplicateActive=sameIdActive||findAnimeDuplicate(archived);
 const targetId=String(duplicateActive?.id||archived.id);
 let restored=duplicateActive?mergeAnimeEntries(duplicateActive,archived):normalize(archived);
 if(candidate)restored=mergeAnimeEntries(restored,candidate);
 restored.id=targetId;
 if(workspace==='live'&&activeCloudUser){
  const user=activeCloudUser;
  const {error}=await cloudClient.from('anime_entries').upsert({user_id:user.id,id:targetId,data:restored,updated_at:new Date().toISOString()},{onConflict:'user_id,id'});if(error)throw error;
  const {data:check,error:ce}=await cloudClient.from('anime_entries').select('id').eq('user_id',user.id).eq('id',targetId);if(ce)throw ce;if(!check?.length)throw new Error('Restored record could not be verified.');
  const {error:ae}=await cloudClient.from('anime_archive').delete().eq('user_id',user.id).eq('id',String(archived.id));if(ae)console.warn('Archive cleanup will be retried on next load.',ae);
 }
 const nextAnime=duplicateActive?anime.map(item=>String(item.id)===targetId?restored:item):[...anime,restored];
 const nextArchive=archivedAnime.filter(item=>String(item.id)!==String(archived.id));
 if(workspace==='test'||!activeCloudUser){
  const libraryKey=workspace==='test'?TEST_KEY:GUEST_KEY;
  const archiveKey=workspace==='test'?TEST_ARCHIVE_KEY:GUEST_ARCHIVE_KEY;
  const previousLibrary=localStorage.getItem(libraryKey);
  try{
   localStorage.setItem(libraryKey,JSON.stringify(nextAnime));
   localStorage.setItem(archiveKey,JSON.stringify(nextArchive));
  }catch(error){
   try{if(previousLibrary===null)localStorage.removeItem(libraryKey);else localStorage.setItem(libraryKey,previousLibrary);}catch(rollbackError){console.error('MUGENATE restore rollback failed:',rollbackError);}
   throw error;
  }
 }else{
  localStorage.setItem(userStorageKey(activeCloudUser.id),JSON.stringify(nextAnime));
  localStorage.setItem(userArchiveStorageKey(activeCloudUser.id),JSON.stringify(nextArchive));
 }
 anime=nextAnime;archivedAnime=nextArchive;
 render();renderArchivedAnime();return restored;
}
async function permanentlyDeleteArchivedAnime(entry){
 if(!confirm('Permanently delete '+entry.title+' and all saved progress? This cannot be undone.'))return;
 const id=String(entry.id);if(workspace==='live'&&activeCloudUser){const {data,error}=await cloudClient.from('anime_archive').delete().eq('user_id',activeCloudUser.id).eq('id',id).select('id');if(error)throw error;if(!data?.length)throw new Error('Archived record could not be found or deleted.');}
 archivedAnime=archivedAnime.filter(a=>String(a.id)!==id);
 const key=workspace==='test'?TEST_ARCHIVE_KEY:activeCloudUser?userArchiveStorageKey(activeCloudUser.id):GUEST_ARCHIVE_KEY;localStorage.setItem(key,JSON.stringify(archivedAnime));renderArchivedAnime();toast(entry.title+' permanently deleted.');
}
function renderArchivedAnime(){
 const list=$('archivedAnimeList'),status=$('archiveStatus');if(!list)return;list.replaceChildren();if(status)status.textContent=archivedAnime.length+' archived '+(archivedAnime.length===1?'title':'titles');
 if(!archivedAnime.length){const p=document.createElement('p');p.className='settings-note';p.textContent='Your archive is empty. Removed anime will be kept here with all progress until you restore or permanently delete it.';list.append(p);return;}
 archivedAnime.forEach(entry=>{
  const item=normalize(entry),card=document.createElement('article');card.className='settings-card archive-card';
  const poster=document.createElement('div');poster.className='archive-poster';
  if(typeof item.poster==='string'&&/^https?:\/\//i.test(item.poster)){const img=document.createElement('img');img.src=item.poster;img.alt='';img.loading='lazy';poster.append(img);}else{poster.textContent='M';}
  const copy=document.createElement('div');copy.className='settings-card-copy archive-copy';
  const title=document.createElement('h3');title.textContent=item.title||'Untitled anime';
  const progress=document.createElement('p');const watched=item.seasons.reduce((sum,s)=>sum+Math.max(0,Number(s.episode)||0),0),total=item.seasons.reduce((sum,s)=>sum+Math.max(0,Number(s.total)||0),0);
  progress.textContent='Status: '+statusName(item.status||'interested')+' · '+(total?watched+' / '+total+' TV episodes':'TV progress saved')+' · '+item.seasons.length+' season'+(item.seasons.length===1?'':'s');
  const details=document.createElement('details');details.className='archive-progress-details';
  const summary=document.createElement('summary');summary.textContent='View saved progress';details.append(summary);
  const seasonList=document.createElement('ul');seasonList.className='archive-season-list';
  item.seasons.slice().sort((a,b)=>Number(a.number)-Number(b.number)).forEach(season=>{const row=document.createElement('li');const label=document.createElement('span');label.textContent=displaySeasonLabel(season);const count=document.createElement('strong');count.textContent=(Number(season.episode)||0)+' / '+(Number(season.total)||0)+' eps';row.append(label,count);seasonList.append(row);});
  details.append(seasonList);
  const contentWorks=Object.values(item.contentProgress?.works||{});const watchedExtras=contentWorks.filter(work=>work?.watched||(work?.watchedEpisodes||[]).length).length;
  if(contentWorks.length){const extras=document.createElement('p');extras.className='archive-extra-progress';extras.textContent=watchedExtras+' / '+contentWorks.length+' specials / films have saved watch activity';details.append(extras);}
  const actions=document.createElement('div');actions.className='archive-actions';
  const restore=document.createElement('button');restore.type='button';restore.className='primary-button';restore.textContent='Restore to library';restore.addEventListener('click',async()=>{restore.disabled=true;try{const restored=await restoreArchivedAnime(entry);toast(restored.title+' restored with its progress.');}catch(e){toast('Restore failed: '+(e.message||'Please try again.'));restore.disabled=false;}});
  const remove=document.createElement('button');remove.type='button';remove.className='danger-button';remove.textContent='Delete permanently';remove.addEventListener('click',async()=>{remove.disabled=true;try{await permanentlyDeleteArchivedAnime(entry);}catch(e){toast('Permanent deletion failed: '+(e.message||'Please try again.'));remove.disabled=false;}});
  actions.append(restore,remove);copy.append(title,progress,details,actions);card.append(poster,copy);list.append(card);
 });
}
function persist(){if(workspace==='test'){localStorage.setItem(TEST_KEY,JSON.stringify(anime));}else if(!activeCloudUser){localStorage.setItem(GUEST_KEY,JSON.stringify(anime));}else{localStorage.setItem(userStorageKey(activeCloudUser.id),JSON.stringify(anime));}render();if(workspace==='live'&&activeCloudUser&&cloudPersistHook)cloudPersistHook();}
function switchWorkspace(){if(!ownerRoleActive){updateWorkspaceAccess();return;}const next=workspace==='live'?'test':'live';if(next==='live'&&!confirm('Return to your REAL collection? Your test collection will remain safely separate.'))return;if(next==='test'&&!confirm('Enter isolated TEST MODE? Changes here will not be saved to your real collection or cloud account.'))return;workspace=next;anime=workspace==='test'?load(TEST_KEY,false):[];archivedAnime=workspace==='test'?loadArchiveStorage(TEST_ARCHIVE_KEY):loadArchiveStorage(userArchiveStorageKey(activeCloudUser?.id||''));currentView='home';$('workspaceBtn').textContent=workspace==='test'?'↩ Return to live collection':'🧪 Test Mode';updateWorkspaceAccess();render();if(workspace==='live'&&activeCloudUser){loadCloudCollection(activeCloudUser).catch(error=>setSyncStatus('Could not reload cloud collection: '+(error.message||'Please try again'),'error'));}else if(workspace==='test')setSyncStatus('TEST MODE · local-only · cloud sync disabled','busy');else setSyncStatus('Sign in to view your private collection');toast(workspace==='test'?'Test workspace opened':'Live collection restored');}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function statusName(s){return ({watching:'WATCHING',watchlist:'PLAN TO WATCH',completed:'COMPLETED',paused:'ON HOLD',dropped:'DROPPED',interested:'INTERESTED'})[s]||String(s).toUpperCase();}
function activeSeason(a){return a.seasons.find(s=>Number(s.number)===Number(a.currentSeason))||a.seasons[0]||{number:1,episode:0,total:0};}

function animeGenreNames(item,details){
  const names=Array.isArray(details?.genres)?details.genres.map(g=>typeof g==='string'?g:g?.name).filter(Boolean):[];
  if(names.length)return names;
  const ids=Array.isArray(item?.catalogue?.genre_ids)?item.catalogue.genre_ids:[];
  const map={16:'Animation',12:'Adventure',14:'Fantasy',18:'Drama',28:'Action',35:'Comedy',36:'History',37:'Western',53:'Thriller',80:'Crime',99:'Documentary',878:'Science Fiction',9648:'Mystery',10749:'Romance',10751:'Family',10759:'Action & Adventure',10765:'Sci-Fi & Fantasy',10766:'Soap',10767:'Talk',10768:'War & Politics'};
  return [...new Set(ids.map(id=>map[id]).filter(Boolean))];
}
function detailProgress(item){
  const season=Number(item?.currentSeason)||Number(item?.seasons?.[0]?.number)||1;
  const record=(item?.seasons||[]).find(s=>Number(s.number)===season)||item?.seasons?.[0]||{};
  const episode=Number(record.episode??item?.episode)||0;
  const total=Number(record.total??item?.total)||0;
  return {season,episode,total};
}
function detailWatchedSet(item,guide){
  const oldGuide=item?.episodeGuide;
  const oldById=new Map(),newById=new Map(),validKeys=new Set();
  (oldGuide?.seasons||[]).forEach(season=>(season.episodes||[]).forEach(ep=>{
    if(ep.id!==undefined&&ep.id!==null)oldById.set(String(ep.id),Number(season.number)+':'+Number(ep.number));
  }));
  (guide?.seasons||[]).forEach(season=>(season.episodes||[]).forEach(ep=>{
    const key=Number(season.number)+':'+Number(ep.number);
    validKeys.add(key);
    if(ep.id!==undefined&&ep.id!==null)newById.set(String(ep.id),key);
  }));
  const migrateKey=key=>{
    const [seasonText,episodeText]=String(key).split(':');
    const oldSeason=Number(seasonText),oldEpisode=Number(episodeText);
    const oldEntry=(oldGuide?.seasons||[]).find(season=>Number(season.number)===oldSeason)?.episodes?.find(ep=>Number(ep.number)===oldEpisode);
    if(oldEntry?.id!==undefined&&newById.has(String(oldEntry.id)))return newById.get(String(oldEntry.id));
    return String(key);
  };
  const result=new Set();
  const tvStates=normalizeTvEpisodeStates(item);
  if(Object.keys(tvStates).length){
    Object.entries(tvStates).forEach(([key,state])=>{
      const migrated=migrateKey(key);
      if(validKeys.has(migrated)&&state?.watched)result.add(migrated);
    });
    return result;
  }
  if(Array.isArray(item.watchedEpisodes)&&item.watchedEpisodes.length){
    item.watchedEpisodes.forEach(key=>{const migrated=migrateKey(key);if(validKeys.has(migrated))result.add(migrated);});
    return result;
  }
  // Older collections stored only the last contiguous episode per season.
  // Rebuild their watched episodes against the previous guide, then map by
  // provider episode ID so new season grouping cannot reset their progress.
  if(Array.isArray(oldGuide?.seasons)&&oldGuide.seasons.length){
    for(const oldSeason of oldGuide.seasons){
      const saved=(item.seasons||[]).find(season=>Number(season.number)===Number(oldSeason.number));
      const count=Number(saved?.episode)||0;
      (oldSeason.episodes||[]).forEach(ep=>{
        if(Number(ep.number)<=count){
          const oldKey=Number(oldSeason.number)+':'+Number(ep.number);
          const migrated=migrateKey(oldKey);
          if(validKeys.has(migrated))result.add(migrated);
        }
      });
    }
    return result;
  }
  for(const season of guide?.seasons||[]){
    const saved=(item.seasons||[]).find(entry=>Number(entry.number)===Number(season.number));
    const count=Number(saved?.episode)||0;
    (season.episodes||[]).forEach(ep=>{if(Number(ep.number)<=count)result.add(Number(season.number)+':'+Number(ep.number));});
  }
  return result;
}
function renderDetailProgressSummary(item){
  const grid=$('detailProgressGrid');
  if(!grid)return;
  const guide=detailEpisodeGuide,all=(guide?.seasons||[]).flatMap(s=>(s.episodes||[]).map(ep=>({season:Number(s.number),episode:Number(ep.number)})));
  const watched=detailWatchedSet(item,guide),done=watched.size,next=all.find(ep=>!watched.has(ep.season+':'+ep.episode));
  const pos=item.status==='completed'?'Completed':next?'Season '+next.season+' · Episode '+next.episode:'Not started';
  const works=[...detailSpecials.map(work=>({work,type:'special'})),...detailFilms.map(work=>({work,type:'film'}))];
  let extraDone=0,extraTotal=0;
  works.forEach(({work,type})=>{
    const progress=contentWorkProgress(item,contentWorkKey(work));
    const count=type==='special'?Math.max(0,Number(work.episodes)||0):0;
    if(count){extraTotal+=count;extraDone+=Math.min(count,(progress.watchedEpisodes||[]).length);}
    else{extraTotal++;if(progress.watched)extraDone++;}
  });
  const tvLabel=all.length?done+' / '+all.length+' TV eps':detailProgress(item).episode+' TV eps';
  const extraLabel=extraTotal?' · '+extraDone+' / '+extraTotal+' extras':'';
  grid.innerHTML='<div><small>STATUS</small><strong>'+esc(statusName(item.status))+'</strong></div><div><small>CURRENT POSITION</small><strong>'+esc(pos)+'</strong></div><div><small>WATCHED</small><strong>'+tvLabel+extraLabel+'</strong></div>';
}
function catalogueWorkIdentity(work){
  const provider=String(work?.provider||(String(work?.key||'').split(':')[0]||'anilist'));
  const id=String(work?.provider_id??work?.id??'');
  return String(work?.key||(provider+':'+id));
}
function catalogueWorkAliases(work){
  return [...new Set([work?.title,work?.romaji,work?.original_title,work?.originalTitle,...(Array.isArray(work?.aliases)?work.aliases:[]),...(Array.isArray(work?.synonyms)?work.synonyms:[])].map(titleKey).filter(Boolean))];
}
function catalogueWorkYear(work){
  const raw=work?.year||work?.start_date||work?.air_date||'';
  const match=String(raw).match(/(19|20)\d{2}/);
  return match?Number(match[0]):null;
}
function sameCatalogueWork(left,right){
  if(catalogueWorkIdentity(left)===catalogueWorkIdentity(right))return true;
  const leftFormat=String(left?.format||'').toUpperCase(),rightFormat=String(right?.format||'').toUpperCase();
  const extras=new Set(['SPECIAL','OVA','ONA']);
  const compatibleFormat=!leftFormat||!rightFormat||leftFormat==='UNKNOWN'||rightFormat==='UNKNOWN'||leftFormat===rightFormat||(extras.has(leftFormat)&&extras.has(rightFormat));
  if(!compatibleFormat)return false;
  const rightAliases=new Set(catalogueWorkAliases(right));
  if(!catalogueWorkAliases(left).some(alias=>rightAliases.has(alias)))return false;
  const leftYear=catalogueWorkYear(left),rightYear=catalogueWorkYear(right);
  return !leftYear||!rightYear||Math.abs(leftYear-rightYear)<=1;
}
function dedupeCatalogueWorks(works){
  const unique=[];
  (Array.isArray(works)?works:[]).forEach(work=>{
    const index=unique.findIndex(existing=>sameCatalogueWork(existing,work));
    if(index<0){unique.push({...work});return;}
    const existing=unique[index],merged={...work,...existing};
    ['poster','url','description','overview','episodes','year','start_date','air_date','episodeTitles','episodeDates'].forEach(field=>{
      if((merged[field]===undefined||merged[field]===null||merged[field]==='')&&work[field]!==undefined)merged[field]=work[field];
    });
    merged.aliases=[...new Set([...catalogueWorkAliases(existing),...catalogueWorkAliases(work)])];
    unique[index]=merged;
  });
  return unique;
}
let franchiseOrderData=null;
let franchiseOrderMode='recommended';
function franchiseOrderDate(work){
  const raw=String(work?.start_date||'');
  const match=raw.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/);
  if(match)return new Date(Number(match[1]),Number(match[2]||1)-1,Number(match[3]||1)).getTime();
  return Number(work?.year)>0?new Date(Number(work.year),0,1).getTime():Number.MAX_SAFE_INTEGER;
}
function buildFranchiseOrders(data){
  const source=data?.source||{},relations=Array.isArray(data?.relations)?data.relations:[];
  const root={...source,provider:'anilist',key:'anilist:'+String(source.id),is_root:true,depth:0,relation_label:'Starting point'};
  const nodes=dedupeCatalogueWorks([root,...relations]);
  const identity=work=>catalogueWorkIdentity(work);
  const byId=new Map(nodes.map(work=>[identity(work),work]));
  const release=[...nodes].sort((a,b)=>franchiseOrderDate(a)-franchiseOrderDate(b)||String(a.title||'').localeCompare(String(b.title||'')));
  const canonicalIdentity=work=>{
    const match=nodes.find(node=>sameCatalogueWork(node,work));
    return identity(match||work);
  };
  const edges=[];
  relations.forEach(work=>{
    const from=canonicalIdentity({provider:'anilist',key:'anilist:'+String(work.related_from||source.id),id:work.related_from||source.id});
    const to=canonicalIdentity(work);
    if(work.relation==='PREQUEL')edges.push([to,from]);
    else if(work.relation==='SEQUEL')edges.push([from,to]);
  });
  const incoming=new Map(nodes.map(work=>[identity(work),0])),outgoing=new Map(nodes.map(work=>[identity(work),[]]));
  edges.forEach(([from,to])=>{if(byId.has(from)&&byId.has(to)){outgoing.get(from).push(to);incoming.set(to,incoming.get(to)+1);}});
  const chronological=[],remaining=new Set(nodes.map(identity));
  while(remaining.size){
    const available=[...remaining].filter(id=>incoming.get(id)===0).map(id=>byId.get(id)).sort((a,b)=>franchiseOrderDate(a)-franchiseOrderDate(b));
    const chosen=available[0]||byId.get([...remaining][0]),id=identity(chosen);
    chronological.push(chosen);remaining.delete(id);
    (outgoing.get(id)||[]).forEach(to=>incoming.set(to,Math.max(0,incoming.get(to)-1)));
  }
  const rank=work=>({SEQUEL:1,SIDE_STORY:2,SPIN_OFF:3,MOVIE:4,PREQUEL:5,SUMMARY:6,FULL_STORY:7,COMPILATION:8,ALTERNATIVE:9}[work.relation]??4);
  const recommended=[...nodes].sort((a,b)=>{if(a.is_root)return -1;if(b.is_root)return 1;return Number(a.depth||9)-Number(b.depth||9)||rank(a)-rank(b)||franchiseOrderDate(a)-franchiseOrderDate(b);});
  return {recommended,chronological,release};
}
function renderFranchiseOrderView(){
  const area=$('franchiseOrderList');if(!area)return;
  const note=$('franchiseOrderNote');
  if(!franchiseOrderData?.matched||!Array.isArray(franchiseOrderData.relations)||!franchiseOrderData.relations.length){
    if(note)note.textContent='Viewing guidance will appear here when reliable franchise connections are available for this anime.';
    area.innerHTML='<p class="detail-empty">No verified franchise viewing order is available for this title yet.</p>';
    return;
  }
  const orders=buildFranchiseOrders(franchiseOrderData),items=orders[franchiseOrderMode]||orders.recommended;
  const descriptions={recommended:'Suggested viewing sequence. Starts with the selected anime, then follows connected sequels and related stories. Optional placements may vary by continuity.',chronological:'Story chronology, using explicit prequel/sequel links first and premiere dates where the catalogue does not specify an order.',release:'Original release order, sorted by available premiere or release date.'};
  if(note)note.textContent=descriptions[franchiseOrderMode];
  area.innerHTML=items.map((work,index)=>{const meta=[work.relation_label||(work.is_root?'Starting point':'Franchise connection'),work.format,work.start_date||work.year].filter(Boolean).join(' · ');return '<button type="button" class="franchise-order-item '+(work.is_root?'is-root':'')+'" data-franchise-id="'+Number(work.id)+'" data-franchise-title="'+esc(work.title||'Anime')+'" data-franchise-romaji="'+esc(work.romaji||'')+'" data-franchise-poster="'+esc(work.poster||'')+'"><span class="franchise-order-number">'+(index+1)+'</span><span class="franchise-order-copy"><strong>'+esc(work.title||'Untitled anime')+'</strong><small>'+esc(meta)+'</small></span><span class="franchise-order-open">View</span></button>';}).join('')||'<p class="detail-empty">No franchise order data is available for this title yet.</p>';
}
function renderFranchiseOrders(data){
  franchiseOrderData=data||null;const section=$('franchiseOrderSection');
  if(!section)return;
  section.hidden=false;franchiseOrderMode='recommended';
  document.querySelectorAll('[data-franchise-order]').forEach(button=>button.classList.toggle('is-active',button.dataset.franchiseOrder===franchiseOrderMode));
  renderFranchiseOrderView();
}

function renderDetailEpisodeList(){
  const select=$('detailSeasonSelect'),list=$('detailEpisodeList'),status=$('detailEpisodeStatus');
  const currentItem=window.__animeHubDetailItem||{};
  const seasons=detailEpisodeGuide?.seasons||[];
  const seasonSection=$('detailSeasonsSection');
  if(currentItem.catalogue?.mediaType==='movie'){if(seasonSection)seasonSection.hidden=true;return;}
  if(seasonSection)seasonSection.hidden=false;
  const optionForWork=(work,type)=>'<option value="'+type+':'+esc(work.key||((work.provider||'anilist')+':'+work.id))+'" '+(detailSelectedWorkKey===(type+':'+(work.key||((work.provider||'anilist')+':'+work.id)))?'selected':'')+'>'+esc(work.title||'Untitled '+type)+(work.year?' ('+esc(work.year)+')':'')+'</option>';
  select.innerHTML=seasons.map(s=>{
    const count=(s.episodes||[]).length;
    const label=displaySeasonLabel(s);
    return '<option value="season:'+Number(s.number)+'" '+(!detailSelectedWorkKey&&Number(s.number)===Number(detailSelectedSeason)?'selected':'')+'>'+esc(label)+(count?' · '+count+' episodes':'')+'</option>';
  }).join('')+
  (detailSpecials.length?'<optgroup label="Specials">'+detailSpecials.map(work=>optionForWork(work,'special')).join('')+'</optgroup>':'')+
  (detailFilms.length?'<optgroup label="Films">'+detailFilms.map(work=>optionForWork(work,'film')).join('')+'</optgroup>':'');
  const selectedWork=detailSelectedWorkKey
    ?[...detailSpecials,...detailFilms].find(work=>detailSelectedWorkKey===((detailFilms.includes(work)?'film:':'special:')+(work.key||((work.provider||'anilist')+':'+work.id))))
    :null;
  if(selectedWork){
    const kind=detailFilms.includes(selectedWork)?'Film':'Special';
    const meta=[selectedWork.format,selectedWork.year,selectedWork.episodes?selectedWork.episodes+' episodes':'',selectedWork.runtime?selectedWork.runtime+' minutes':''].filter(Boolean).join(' · ');
    const description=selectedWork.overview||selectedWork.description||'No synopsis is available for this entry yet.';
    const date=selectedWork.air_date||selectedWork.start_date||'';
    status.textContent=kind+' details'+(meta?' · '+meta:'');
    const specialCount=kind==='Special'?Math.max(0,Number(selectedWork.episodes)||0):0;
    const workKey=contentWorkKey(selectedWork);
    const progress=contentWorkProgress(currentItem,workKey);
    const editable=!detailEpisodeReadOnly&&anime.some(entry=>String(entry.id)===String(currentItem.id));
    if(specialCount>0){
      const episodeTitles=Array.isArray(selectedWork.episodeTitles)?selectedWork.episodeTitles:[];
      const episodeDates=Array.isArray(selectedWork.episodeDates)?selectedWork.episodeDates:[];
      const watchedEpisodes=new Set(progress.watchedEpisodes||[]);
      const completed=watchedEpisodes.size>=specialCount;
      list.innerHTML='<div class="detail-special-episodes">'+Array.from({length:specialCount},(_,index)=>{
        const episodeNumber=String(index+1),isWatched=watchedEpisodes.has(episodeNumber);
        const episodeDate=episodeDates[index]||'';
        const episodeTitle=episodeTitles[index]||('Episode '+(index+1));
        const body='<span class="detail-episode-mark">'+(isWatched?'✓':index+1)+'</span><span class="detail-episode-copy"><strong>Episode '+(index+1)+': '+esc(episodeTitle)+'</strong>'+(episodeDate?'<small>'+esc(episodeDate)+'</small>':'')+'</span><span class="detail-episode-state">'+(isWatched?'Watched':'Mark watched')+'</span>';
        return editable?'<button type="button" class="detail-episode detail-episode-button '+(isWatched?'is-watched':'')+'" data-content-work-episode="'+esc(workKey)+'" data-content-episode="'+episodeNumber+'" aria-pressed="'+isWatched+'">'+body+'</button>':'<article class="detail-episode '+(isWatched?'is-watched':'')+'">'+body+'</article>';
      }).join('')+'</div><p class="detail-work-progress">'+watchedEpisodes.size+' of '+specialCount+' episodes watched'+(completed?' · Complete':'')+'</p>'+(description?'<p class="detail-special-overview">'+esc(description)+'</p>':'')+(selectedWork.url?'<small><a href="'+esc(selectedWork.url)+'" target="_blank" rel="noopener noreferrer">Source details ↗</a></small>':'');
    }else{
      const isWatched=!!progress.watched;
      const body='<span class="detail-episode-mark">'+(isWatched?'✓':'○')+'</span><span class="detail-episode-copy"><strong>'+esc(selectedWork.title||kind)+'</strong>'+(date?'<small>'+esc(date)+'</small>':'')+'<p>'+esc(description)+'</p></span><span class="detail-episode-state">'+(isWatched?'Watched':'Mark watched')+'</span>';
      list.innerHTML=(editable?'<button type="button" class="detail-episode detail-episode-button '+(isWatched?'is-watched':'')+'" data-content-work-toggle="'+esc(workKey)+'" aria-pressed="'+isWatched+'">'+body+'</button>':'<article class="detail-episode '+(isWatched?'is-watched':'')+'">'+body+'</article>')+(selectedWork.url?'<small><a href="'+esc(selectedWork.url)+'" target="_blank" rel="noopener noreferrer">Source details ↗</a></small>':'');
    }
    renderDetailProgressSummary(currentItem);
    return;
  }
  if(!seasons.length){
    const firstWork=detailSpecials[0]||detailFilms[0];
    if(firstWork){detailSelectedWorkKey=(detailSpecials.includes(firstWork)?'special:':'film:')+(firstWork.key||((firstWork.provider||'anilist')+':'+firstWork.id));renderDetailEpisodeList();return;}
    list.innerHTML='<p class="detail-empty">The episode guide is not available for this title yet.</p>';
    status.textContent='No episode guide available';
    return;
  }
  const chosen=seasons.find(s=>Number(s.number)===Number(detailSelectedSeason))||seasons[0];
  detailSelectedSeason=Number(chosen.number);
  const item=window.__animeHubDetailItem||{},watched=detailWatchedSet(item,detailEpisodeGuide);
  const all=seasons.filter(s=>Number(s.number)>0).flatMap(s=>(s.episodes||[]).map(ep=>({season:Number(s.number),episode:Number(ep.number)})));
  const next=all.find(ep=>!watched.has(ep.season+':'+ep.episode));
  const episodes=chosen.episodes||[],total=all.length,done=watched.size;
  status.textContent=done+' of '+total+' episodes watched'+(total?' · '+Math.round(done/total*100)+'% complete':'')+(next?' · Next: S'+next.season+' E'+next.episode:'');
  list.innerHTML=episodes.length?episodes.map(ep=>{
    const key=chosen.number+':'+ep.number,isWatched=watched.has(key),isCurrent=!!next&&next.season===Number(chosen.number)&&next.episode===Number(ep.number);
    const content='<span class="detail-episode-mark">'+(isWatched?'✓':isCurrent?'▶':'○')+'</span><span class="detail-episode-copy"><strong>Episode '+Number(ep.number)+': '+esc(ep.name||('Episode '+ep.number))+'</strong>'+(ep.air_date?'<small>'+esc(ep.air_date)+'</small>':'')+(ep.overview?'<p>'+esc(ep.overview)+'</p>':'')+'</span><span class="detail-episode-state">'+(isWatched?'Watched':isCurrent?'Current episode':'Mark watched')+'</span>';
    return detailEpisodeReadOnly?'<article class="detail-episode '+(isWatched?'is-watched':'')+(isCurrent?' is-current':'')+'">'+content+'</article>':'<button type="button" class="detail-episode detail-episode-button '+(isWatched?'is-watched':'')+(isCurrent?' is-current':'')+'" data-detail-toggle-episode="'+key+'" aria-pressed="'+isWatched+'">'+content+'</button>';
  }).join(''):'<p class="detail-empty">No episodes are listed for this season.</p>';
  renderDetailProgressSummary(item);
}
function toggleDetailEpisode(key){
  if(detailEpisodeReadOnly||!detailEpisodeGuide?.seasons?.length)return;
  const source=window.__animeHubDetailItem||{},target=anime.find(a=>String(a.id)===String(source.id));
  if(!target){toast('This anime is not in your editable collection');return;}
  const watched=detailWatchedSet(target,detailEpisodeGuide);
  const nextWatched=!watched.has(key);
  if(nextWatched)watched.add(key);else watched.delete(key);
  const tvEpisodeStates=normalizeTvEpisodeStates(target);
  // Materialize legacy progress before recording a change, then timestamp the
  // changed episode (including an explicit false state) to prevent stale merges.
  watched.forEach(watchedKey=>{if(!tvEpisodeStates[watchedKey])tvEpisodeStates[watchedKey]={watched:true,updatedAt:0};});
  tvEpisodeStates[String(key)]={watched:nextWatched,updatedAt:Date.now()};
  const all=(detailEpisodeGuide.seasons||[]).filter(s=>Number(s.number)>0).flatMap(s=>(s.episodes||[]).map(ep=>({season:Number(s.number),episode:Number(ep.number)})));
  const next=all.find(ep=>!watched.has(ep.season+':'+ep.episode));
  const seasons=detailEpisodeGuide.seasons.map(s=>{
    const eps=(s.episodes||[]).map(ep=>Number(ep.number));
    let contiguous=0;
    for(const number of eps){if(watched.has(Number(s.number)+':'+number))contiguous++;else break;}
    return {number:Number(s.number),episode:contiguous,total:eps.length};
  });
  const current=next?seasons.find(s=>s.number===next.season):seasons[seasons.length-1];
  Object.assign(target,{episodeGuide:detailEpisodeGuide,tvEpisodeStates,watchedEpisodes:Object.entries(tvEpisodeStates).filter(([,state])=>state&&state.watched).map(([episodeKey])=>String(episodeKey)),seasons,currentSeason:current?.number||1,episode:current?.episode||0,total:current?.total||0,status:!next&&all.length?'completed':(watched.size?'watching':target.status==='completed'?'watching':target.status)});
  window.__animeHubDetailItem=target;
  persist();
  renderDetailEpisodeList();
  toast(!next&&all.length?'All episodes watched · marked completed':watched.has(key)?'Episode marked watched':'Episode marked unwatched');
}

function toggleContentWorkProgress(key,episodeNumber=null){
  if(detailEpisodeReadOnly)return;
  const source=window.__animeHubDetailItem||{};
  const target=anime.find(entry=>String(entry.id)===String(source.id));
  if(!target){toast('Add this anime to your library before tracking extras');return;}
  const work=[...detailSpecials,...detailFilms].find(entry=>contentWorkKey(entry)===String(key));
  if(!work)return;
  const current=contentWorkProgress(target,key);
  const now=Date.now();
  const next={...current,provider:work.provider||'',providerId:String(work.id??''),format:work.format||'',title:work.title||''};
  if(episodeNumber!==null){
    const episode=String(episodeNumber),episodeStates={...(next.episodeStates||{})};
    const wasWatched=!!episodeStates[episode]?.watched;
    episodeStates[episode]={watched:!wasWatched,updatedAt:now};
    next.episodeStates=episodeStates;
    next.watchedEpisodes=Object.entries(episodeStates).filter(([,state])=>state&&state.watched).map(([id])=>String(id));
    next.watched=Number(work.episodes)>0&&next.watchedEpisodes.length>=Number(work.episodes);
  }else{
    next.watched=!next.watched;
    next.watchedUpdatedAt=now;
  }
  target.contentProgress=normalizeContentProgress(target.contentProgress);
  target.contentProgress.works[String(key)]=next;
  window.__animeHubDetailItem=target;
  persist();
  renderDetailEpisodeList();
  toast(episodeNumber!==null?(next.watched?'Special completed':'Special episode progress updated'):(next.watched?'Marked watched':'Marked unwatched'));
}
function normalizeAnimeSeasonGuide(item,data){
  if(!Array.isArray(data?.seasons))return data;
  const specials=[];
  const seasons=data.seasons
    .filter(season=>Number.isInteger(Number(season.number))&&Number(season.number)>=0)
    .flatMap(season=>{
      const number=Number(season.number);
      const episodes=(Array.isArray(season.episodes)?season.episodes:[])
        .filter(episode=>Number(episode.number)>0)
        .sort((a,b)=>Number(a.number)-Number(b.number))
        .map(episode=>({...episode,number:Number(episode.number)}));
      if(number===0){
        episodes.forEach(episode=>specials.push({
          id:Number(episode.id)||Number(episode.number),
          key:'tmdb:'+String(episode.id||episode.number),
          provider:'tmdb',
          title:String(episode.name||('Special '+episode.number)),
          format:'SPECIAL',
          year:String(episode.air_date||'').slice(0,4),
          air_date:episode.air_date||'',
          overview:episode.overview||'',
          episodeNumber:Number(episode.number),
          still_path:episode.still_path||null,
          runtime:episode.runtime||null,
          relation_label:'TMDB special'
        }));
        return [];
      }
      return [{
        ...season,
        number,
        name:String(season.name||('Season '+number)),
        episodes
      }];
    })
    .sort((a,b)=>a.number-b.number);
  return {...data,number_of_seasons:seasons.length,seasons,specials};
}
async function openAnimeDetails(item,options={}){
  if(!item)return;
  // Public/read-only detail views must remain tied to the viewed profile,
  // even when the same anime also exists in the signed-in user's collection.
  const savedEntry=options.readOnly?null:findAnimeDuplicate(item);
  const alreadySaved=!!savedEntry;
  if(savedEntry)item=savedEntry;
  detailFilms=[];
  detailSpecials=[];
  detailSelectedWorkKey="";
  if(!options.readOnly&&!item.catalogue?.providerId&&cloudClient){
    try{
      const matches=new Map();
      for(const term of artworkSearchTerms(item).slice(0,3)){
        const {data,error}=await cloudClient.functions.invoke('tmdb-search',{body:{query:term}});
        if(error)throw error;
        (data?.results||[]).filter(result=>(Array.isArray(result.genre_ids)&&result.genre_ids.includes(16))||result.original_language==='ja'||(Array.isArray(result.origin_country)&&result.origin_country.includes('JP'))).forEach(result=>matches.set(String(result.media_type)+':'+String(result.id),result));
      }
      const match=[...matches.values()].map(result=>({result,score:scoreArtworkMatch(item,result)})).filter(entry=>entry.score>=90).sort((x,y)=>y.score-x.score)[0]?.result;
      if(match){
        const enriched={...item,catalogue:{provider:'tmdb',providerId:String(match.id),mediaType:match.media_type,title:match.title||item.title,originalTitle:match.original_title||'',overview:match.overview||'',poster_path:match.poster_path||null,backdrop_path:match.backdrop_path||null,release_date:match.release_date||'',genre_ids:match.genre_ids||[],vote_average:match.vote_average??null,aliases:[]}};
        if(!enriched.poster&&match.poster_path)enriched.poster='https://image.tmdb.org/t/p/w500'+match.poster_path;
        // Cache the matched catalogue identity on the saved entry so future detail
        // opens do not need to repeat title matching. Read-only catalogue/profile
        // views must never write into the signed-in user's collection.
        if(savedEntry&&!options.readOnly){
          const liveTarget=anime.find(entry=>String(entry.id)===String(savedEntry.id));
          if(liveTarget){
            const previousCatalogue=JSON.stringify(liveTarget.catalogue||null);
            liveTarget.catalogue={...(liveTarget.catalogue||{}),...enriched.catalogue};
            const previousPoster=liveTarget.poster||'';
            if(!liveTarget.poster&&enriched.poster)liveTarget.poster=enriched.poster;
            if(previousCatalogue!==JSON.stringify(liveTarget.catalogue)||previousPoster!==liveTarget.poster)persist();
            item=liveTarget;
            return openAnimeDetails(liveTarget,options);
          }
        }
        return openAnimeDetails(enriched,options);
      }
    }catch(error){console.warn('Automatic anime detail lookup failed:',error);}
  }
  window.__animeHubDetailItem=item;
  detailEpisodeReadOnly=!!options.readOnly;
  detailEpisodeGuide=item.episodeGuide||null;
  detailSpecials=Array.isArray(detailEpisodeGuide?.specials)?detailEpisodeGuide.specials:[];
  detailSelectedSeason=Number.isFinite(Number(item.currentSeason))?Number(item.currentSeason):(Number(item.seasons?.[0]?.number)||1);
  const catalogue=item.catalogue||{};
  const title=esc(item.title||catalogue.title||'Anime details');
  const poster=/^https?:\/\//i.test(item.poster||'')?item.poster:(catalogue.poster_path?'https://image.tmdb.org/t/p/w500'+catalogue.poster_path:'');
  const backdrop=catalogue.backdrop_path?'https://image.tmdb.org/t/p/w1280'+catalogue.backdrop_path:'';
  const release=String(catalogue.release_date||'').slice(0,4);
  const rating=Number(catalogue.vote_average)>0?Number(catalogue.vote_average).toFixed(1)+'/10':'';
  const genres=animeGenreNames(item).join(' · ');
  const progress=detailProgress(item);
  const guideTotal=detailEpisodeGuide?.seasons?.reduce((n,s)=>n+(s.episodes||[]).length,0)||0;
  const hasExplicitTvProgress=!!Object.keys(item.tvEpisodeStates||{}).length||!!(Array.isArray(item.watchedEpisodes)&&item.watchedEpisodes.length);const watchedCount=detailEpisodeGuide?.seasons?.length?detailWatchedSet(item,detailEpisodeGuide).size:(Array.isArray(item.watchedEpisodes)?item.watchedEpisodes.length:0);
  $('animeDetailsContent').innerHTML=
    '<div class="anime-detail-hero" style="background-image:linear-gradient(90deg,#100e18 0%,#100e18e8 48%,#100e1840 100%)"><button type="button" class="anime-detail-close" id="closeAnimeDetailsTop" aria-label="Close anime details" title="Close">×</button>'+
      (poster?'<img class="anime-detail-poster" data-anime-artwork data-anime-artwork-id="'+esc(item.id||'')+'" data-artwork-fallback-class="anime-detail-poster detail-poster-fallback" data-artwork-fallback-label="✦" src="'+esc(poster)+'" alt="'+title+' poster" decoding="async">':'<div class="anime-detail-poster detail-poster-fallback">✦</div>')+
      '<div class="anime-detail-heading"><div class="eyebrow">ANIME DETAILS</div><h2 id="animeDetailsTitle">'+title+'</h2><div class="detail-facts">'+[release,rating?'★ '+rating:'',genres].filter(Boolean).map(x=>'<span>'+esc(x)+'</span>').join('')+'</div><span class="detail-status">'+esc(statusName(item.status))+'</span></div>'+
    '</div>'+
'    <div class="anime-detail-actions detail-actions-top">'+(alreadySaved?'<button type="button" class="subtle-button" disabled>✓ Already in my library</button><button type="button" class="primary-button" id="detailEditButton">Edit my entry</button>':(options.owner==='This member'?'<button type="button" class="subtle-button" disabled>Viewing collection</button>':'<button type="button" class="primary-button" id="detailAddButton">＋ Add to my library</button>'))+'</div>'+
    '<nav class="detail-quick-nav" aria-label="Anime details sections"><button type="button" data-detail-jump="detailAbout">Overview</button><button type="button" data-detail-jump="detailProgress">Progress</button><button type="button" data-detail-jump="detailSeasonsSection">Episodes</button><button type="button" data-detail-jump="franchiseOrderSection">Watch order</button><button type="button" data-detail-jump="franchiseSection">Franchise</button></nav>'+
    '<section class="anime-detail-section" id="detailAbout"><div class="detail-section-kicker">OVERVIEW</div><h3>About this anime</h3><p id="animeDetailSynopsis" class="detail-synopsis">'+esc(catalogue.overview||'A synopsis has not been added to this entry yet.')+'</p><button type="button" class="detail-more-button" id="detailSynopsisToggle" hidden>Read more</button></section>'+
    '<section class="anime-detail-section" id="animeTrailerSection"><h3>Trailer</h3><div id="animeTrailerContent" class="anime-trailer-content"><p class="detail-empty">Checking for an official trailer…</p></div></section>'+
    '<section class="anime-detail-section" id="detailProgress"><div class="detail-section-kicker">YOUR ACTIVITY</div><h3>'+ (options.owner?esc(options.owner)+'’s progress':(options.readOnly?'Catalogue information':'Your progress'))+'</h3><div class="detail-progress-grid" id="detailProgressGrid"><div><small>STATUS</small><strong>'+esc(statusName(item.status))+'</strong></div><div><small>CURRENT POSITION</small><strong>'+(item.status==='completed'?'Completed':item.status==='watchlist'||progress.episode===0?'Season '+progress.season+' · Not started':'Season '+progress.season+' · Episode '+progress.episode)+'</strong></div><div><small>WATCHED</small><strong>'+(guideTotal?(hasExplicitTvProgress?watchedCount:progress.episode)+' / '+guideTotal+' episodes':(progress.episode+(progress.total?' / '+progress.total:''))+' episodes')+'</strong></div></div>'+(item.note&&!options.readOnly?'<p class="detail-personal-note"><b>Personal note:</b> '+esc(item.note)+'</p>':'')+'</section>'+
    (alreadySaved||options.owner==='This member'||Number(item.personalRating)>0||String(item.review||'').trim()?'<section class="anime-detail-section personal-review-section" id="detailPersonalReview"><div class="detail-section-kicker">PERSONAL TAKE</div><h3>'+(options.owner?'Their rating & review':'My rating & review')+'</h3><div id="personalReviewContent"></div></section>':'')+
    '<section class="anime-detail-section" id="detailSeasonsSection"><div class="detail-section-kicker">EPISODE GUIDE</div><div class="detail-section-heading"><div><h3>Seasons, specials & films</h3><p id="detailEpisodeStatus">Loading episode guide…</p></div><select id="detailSeasonSelect" aria-label="Choose season"></select></div><div id="detailEpisodeList" class="detail-episode-list"><p class="detail-empty">Preparing episode guide…</p></div></section>'+
    '<section class="anime-detail-section" id="franchiseOrderSection"><h3>Franchise watch order</h3><p class="detail-related-note" id="franchiseOrderNote">Preparing recommended, chronological and release-date viewing orders…</p><div class="franchise-order-tabs"><button type="button" data-franchise-order="recommended" class="is-active">Recommended</button><button type="button" data-franchise-order="chronological">Chronological</button><button type="button" data-franchise-order="release">Release order</button></div><div id="franchiseOrderList" class="franchise-order-list"><p class="detail-empty">Checking franchise connections…</p></div></section>'+
    '<section class="anime-detail-section" id="franchiseSection"><h3>Franchise & related anime</h3><p class="detail-related-note">Related series, sequels, prequels, spin-offs and specials.</p><div id="franchiseList" class="related-movies-list"><p class="detail-empty">Checking related anime…</p></div></section>'+
    '<div class="anime-detail-actions detail-actions-bottom"><button type="button" class="subtle-button" id="closeAnimeDetails">Close</button></div>';
  $('animeDetailsDialog').showModal();
  if(backdrop){
    const hero=$('animeDetailsContent').querySelector('.anime-detail-hero');
    const probe=new Image();
    probe.onload=()=>{if(hero?.isConnected)hero.style.backgroundImage='linear-gradient(90deg,#100e18 0%,#100e18e8 48%,#100e1840 100%),url("'+backdrop.replace(/["\\]/g,'')+'")';};
    probe.onerror=()=>{if(hero?.isConnected)hero.style.backgroundImage='linear-gradient(90deg,#100e18 0%,#100e18e8 48%,#100e1840 100%)';};
    probe.src=backdrop;
  }
  const synopsisToggle=$('detailSynopsisToggle');if(synopsisToggle)synopsisToggle.hidden=String(catalogue.overview||'').length<260;
  $('closeAnimeDetails').addEventListener('click',()=>$('animeDetailsDialog').close());
  $('closeAnimeDetailsTop').addEventListener('click',()=>$('animeDetailsDialog').close());
  let editingPersonalReview=!(Number(item.personalRating)>0||String(item.review||'').trim());
  const renderPersonalReview=()=>{
    const root=$('personalReviewContent');if(!root)return;
    const personalRating=Number(item.personalRating)||0;
    const personalReview=String(item.review||'').trim();
    if(options.readOnly){
      root.innerHTML=(personalRating?'<div class="personal-review-score">★ '+personalRating.toFixed(1)+' <span>/ 5</span></div>':'')+(personalReview?'<blockquote class="personal-review-quote">'+esc(personalReview)+'</blockquote>':'<p class="detail-empty">No written review yet.</p>');
      return;
    }
    if(!editingPersonalReview&&(personalRating||personalReview)){
      root.innerHTML=(personalRating?'<div class="personal-review-score">★ '+personalRating.toFixed(1)+' <span>/ 5</span></div>':'')+(personalReview?'<blockquote class="personal-review-quote">'+esc(personalReview)+'</blockquote>':'<p class="detail-empty">No written review added.</p>')+'<div class="personal-review-actions"><button type="button" class="primary-button" id="editPersonalReview">Edit</button><button type="button" class="subtle-button" id="removePersonalReview">Remove</button></div>';
      $('editPersonalReview').addEventListener('click',()=>{editingPersonalReview=true;renderPersonalReview();});
      $('removePersonalReview').addEventListener('click',()=>{
        const target=anime.find(entry=>String(entry.id)===String(item.id));
        if(!target){toast('This anime is no longer in your collection');return;}
        delete target.personalRating;delete target.review;
        item=target;window.__animeHubDetailItem=target;editingPersonalReview=true;persist();renderPersonalReview();toast('Your rating and review have been removed');
      });
      return;
    }
    const optionsHtml=['<option value="">Not rated</option>',...Array.from({length:10},(_,index)=>{const score=(index+1)/2;return '<option value="'+score+'" '+(personalRating===score?'selected':'')+'>'+score.toFixed(1)+' / 5 stars</option>';})].join('');
    root.innerHTML='<label class="personal-review-label" for="personalRatingSelect">Your rating</label><select id="personalRatingSelect" class="personal-review-select">'+optionsHtml+'</select><label class="personal-review-label" for="personalReviewText">Your review <span>Optional · up to 1,500 characters</span></label><textarea id="personalReviewText" class="personal-review-text" maxlength="1500" placeholder="What did you think of this anime?">'+esc(personalReview)+'</textarea><div class="personal-review-actions"><button type="button" class="primary-button" id="savePersonalReview">Save rating & review</button>'+(personalRating||personalReview?'<button type="button" class="subtle-button" id="cancelPersonalReview">Cancel</button>':'')+'</div>';
    $('savePersonalReview').addEventListener('click',()=>{
      const target=anime.find(entry=>String(entry.id)===String(item.id));
      if(!target){toast('This anime is no longer in your collection');return;}
      const score=Number($('personalRatingSelect').value)||0;
      const reviewText=$('personalReviewText').value.trim();
      if(score)target.personalRating=score;else delete target.personalRating;
      if(reviewText)target.review=reviewText;else delete target.review;
      item=target;window.__animeHubDetailItem=target;editingPersonalReview=false;persist();renderPersonalReview();toast('Your rating and review have been saved');
    });
    const cancel=$('cancelPersonalReview');
    if(cancel)cancel.addEventListener('click',()=>{editingPersonalReview=false;renderPersonalReview();});
  };
  renderPersonalReview();
  if(alreadySaved)$('detailEditButton').addEventListener('click',()=>{$('animeDetailsDialog').close();openForm(item);});
  else if(options.owner!=='This member')$('detailAddButton').addEventListener('click',async()=>{const added=await addCatalogueEntry(item);if(added){$('animeDetailsDialog').close();openAnimeDetails(added,{readOnly:false});}});
  if(catalogue.provider==='tmdb'&&catalogue.providerId&&cloudClient){
    try{
      let {data,error}=await cloudClient.functions.invoke('tmdb-search',{body:{action:'details',media_type:catalogue.mediaType==='movie'?'movie':'tv',id:Number(catalogue.providerId)}});
      if(error)throw error;
      const trailer=(data?.videos||[]).find(video=>video.site==='YouTube'&&video.type==='Trailer'&&video.official)||(data?.videos||[]).find(video=>video.site==='YouTube'&&video.type==='Trailer')||(data?.videos||[]).find(video=>video.site==='YouTube'&&video.type==='Teaser');
      const trailerArea=$('animeTrailerContent');
      if(trailerArea){
        if(trailer&&/^[A-Za-z0-9_-]{6,20}$/.test(trailer.key)){
          trailerArea.innerHTML='<div class="anime-trailer-frame"><iframe src="https://www.youtube-nocookie.com/embed/'+trailer.key+'" title="'+esc(trailer.name||'Anime trailer')+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><div class="anime-trailer-caption"><span>'+esc(trailer.name||'Official trailer')+'</span><a href="https://www.youtube.com/watch?v='+trailer.key+'" target="_blank" rel="noopener noreferrer">Watch on YouTube ↗</a></div>';
        }else{
          const searchUrl='https://www.youtube.com/results?search_query='+encodeURIComponent((item.title||catalogue.title||'anime')+' official trailer');
          trailerArea.innerHTML='<p class="detail-empty">No verified trailer is listed for this anime yet.</p><a class="anime-trailer-search" href="'+searchUrl+'" target="_blank" rel="noopener noreferrer">Search YouTube for a trailer ↗</a>';
        }
      }
      if(Array.isArray(data?.seasons)){data=normalizeAnimeSeasonGuide(item,data);detailSpecials=data.specials||[];}
      // Keep catalogue facts with the saved anime instead of showing them only
      // for this modal session. The existing JSONB collection needs no migration.
      if(!detailEpisodeReadOnly){
        const liveTarget=anime.find(entry=>String(entry.id)===String(item.id));
        if(liveTarget){
          const previousCatalogue=JSON.stringify(liveTarget.catalogue||null);
          const cachedCatalogue={...(liveTarget.catalogue||{})};
          if(data?.overview)cachedCatalogue.overview=data.overview;
          if(data?.backdrop_path)cachedCatalogue.backdrop_path=data.backdrop_path;
          if(data?.poster_path)cachedCatalogue.poster_path=data.poster_path;
          const releaseDate=data?.first_air_date||data?.release_date;
          if(releaseDate)cachedCatalogue.release_date=releaseDate;
          if(Array.isArray(data?.genres)&&data.genres.length)cachedCatalogue.genre_ids=data.genres.map(genre=>Number(genre.id)).filter(Number.isFinite);
          if(Number(data?.vote_average)>0)cachedCatalogue.vote_average=Number(data.vote_average);
          liveTarget.catalogue=cachedCatalogue;
          if(!liveTarget.poster&&data?.poster_path)liveTarget.poster='https://image.tmdb.org/t/p/w500'+data.poster_path;
          if(previousCatalogue!==JSON.stringify(cachedCatalogue)){
            window.__animeHubDetailItem=liveTarget;
            item=liveTarget;
            persist();
          }
        }
      }
      if(catalogue.mediaType==='movie'){
        $('detailSeasonsSection').hidden=true;
      }else if(Array.isArray(data?.seasons)){
        detailEpisodeGuide=data;
        const liveTarget=anime.find(entry=>String(entry.id)===String(item.id));
        if(!detailEpisodeReadOnly&&liveTarget){
          const priorWatched=detailWatchedSet(liveTarget,data);
          const refreshedSeasons=data.seasons.map(season=>{
            const numbers=(season.episodes||[]).map(ep=>Number(ep.number));
            let contiguous=0;
            for(const number of numbers){if(priorWatched.has(Number(season.number)+':'+number))contiguous++;else break;}
            return {number:Number(season.number),episode:contiguous,total:numbers.length||Number(season.episode_count)||0};
          });
          const currentNumber=Number(liveTarget.currentSeason);
          const current=refreshedSeasons.find(season=>season.number>0&&season.number===currentNumber)||refreshedSeasons.find(season=>season.number>0&&season.episode<season.total)||refreshedSeasons.find(season=>season.number>0)||refreshedSeasons[0];
          const oldGuide=JSON.stringify(liveTarget.episodeGuide||null);
          const oldSeasons=JSON.stringify(liveTarget.seasons||[]);
          const oldCatalogue=JSON.stringify(liveTarget.catalogue||null);
          const migratedWatched=Array.from(priorWatched);
          const watchedChanged=JSON.stringify(liveTarget.watchedEpisodes||[])!==JSON.stringify(migratedWatched);
          liveTarget.watchedEpisodes=migratedWatched;
          liveTarget.episodeGuide=data;
          liveTarget.catalogue={...catalogue};
          liveTarget.seasons=refreshedSeasons;
          if(current){liveTarget.currentSeason=current.number;liveTarget.episode=current.episode;liveTarget.total=current.total;}
          window.__animeHubDetailItem=liveTarget;
          if(watchedChanged||oldGuide!==JSON.stringify(data)||oldSeasons!==JSON.stringify(refreshedSeasons)||oldCatalogue!==JSON.stringify(liveTarget.catalogue))persist();
          const nextEpisode=data.seasons.filter(season=>Number(season.number)>0).flatMap(season=>(season.episodes||[]).map(ep=>({season:Number(season.number),episode:Number(ep.number)}))).find(ep=>!priorWatched.has(ep.season+':'+ep.episode));
          if(nextEpisode)detailSelectedSeason=nextEpisode.season;
          else if(!data.seasons.some(season=>Number(season.number)===Number(detailSelectedSeason)))detailSelectedSeason=Number(data.seasons[0]?.number)||1;
        }
        renderDetailEpisodeList();
      }
      const franchiseSection=$('franchiseSection'),franchiseList=$('franchiseList');
      if(franchiseSection&&franchiseList){
        franchiseSection.hidden=false;
        franchiseList.innerHTML='<p class="detail-empty">Checking franchise connections…</p>';
        try{
          const titleCandidates=[catalogue.title,item.title,catalogue.originalTitle,...(Array.isArray(item.aliases)?item.aliases:[]),...(Array.isArray(catalogue.aliases)?catalogue.aliases:[])].filter((value,index,array)=>typeof value==='string'&&value.trim()&&array.indexOf(value)===index).slice(0,5);
          const {data:franchiseData,error:franchiseError}=await cloudClient.functions.invoke('tmdb-search',{body:{action:'franchise',anilist_id:Number(item.anilistId)||undefined,titles:titleCandidates}});
          if(franchiseError)throw franchiseError;
          const franchiseRelationTypes=new Set(['PREQUEL','SEQUEL','SIDE_STORY','SPIN_OFF','SUMMARY','FULL_STORY','COMPILATION','PARENT','OTHER','ALTERNATIVE','ADAPTATION']);
          const relations=(Array.isArray(franchiseData?.relations)?franchiseData.relations:[]).filter(work=>franchiseRelationTypes.has(String(work?.relation||'').toUpperCase()));
          renderFranchiseOrders({...franchiseData,relations});
          const films=relations.filter(work=>String(work.format||'').toUpperCase()==='MOVIE');
          const specials=relations.filter(work=>['SPECIAL','OVA','ONA'].includes(String(work.format||'').toUpperCase()));
          const relatedAnime=dedupeCatalogueWorks(relations.filter(work=>!['MOVIE','SPECIAL','OVA','ONA','MUSIC'].includes(String(work.format||'').toUpperCase())));
          const renderWork=work=>{
            const poster=work.poster||'';
            const meta=[work.year,work.format,work.episodes?work.episodes+' episodes':''].filter(Boolean).join(' · ');
            return '<div class="franchise-work-card"><button type="button" class="related-movie-card franchise-open" data-franchise-id="'+Number(work.id)+'" data-franchise-title="'+esc(work.title||'Related anime')+'" data-franchise-romaji="'+esc(work.romaji||'')+'" data-franchise-poster="'+esc(poster)+'"><span class="related-movie-poster">'+(poster?'<img src="'+esc(poster)+'" alt="" loading="lazy">':'<span>ANIME</span>')+'</span><span class="related-movie-copy"><strong>'+esc(work.title||'Related anime')+'</strong><small>'+esc(work.relation_label||'Related work')+(meta?' · '+esc(meta):'')+'</small></span><span class="related-movie-open">View</span></button>'+(work.url?'<a class="franchise-external-link" href="'+esc(work.url)+'" target="_blank" rel="noopener noreferrer">'+(work.provider==='jikan'?'MyAnimeList details ↗':work.provider==='kitsu'?'Kitsu details ↗':'AniList details ↗')+'</a>':'')+'</div>';
          };
          detailFilms=franchiseData?.matched?dedupeCatalogueWorks(films.map(work=>({...work,key:work.key||(work.provider||'anilist')+':'+work.id,provider:work.provider||'anilist'}))):[];
          if(franchiseData?.matched){
            const mergedSpecials=dedupeCatalogueWorks([...detailSpecials,...specials.map(work=>({...work,key:work.key||(work.provider||'anilist')+':'+work.id,provider:work.provider||'anilist'}))]);
            detailSpecials=mergedSpecials;
            const isTqq=/quintessential quintuplets|go toubun|gotoubun|5 toubun/i.test(titleCandidates.join(' '));
            if(isTqq){
              // Keep the released two-part specials playable exactly once. Preserve
              // an existing provider key so previously saved episode progress survives.
              detailSpecials=detailSpecials.filter(work=>!/shinsaku ova/i.test(String(work.title||'')));
              const canonicalizeSpecial=(work,key,title,year,date,episodeTitles,overview)=>{
                work.title=title;work.year=year;work.episodes=2;work.episodeTitles=episodeTitles;
                work.episodeDates=[date,date];work.format='SPECIAL';work.air_date=work.air_date||date;
                if(!work.key){work.key=key;work.provider='animehub';}
                if(!work.overview)work.overview=overview;
              };
              const summerMatches=detailSpecials.filter(work=>catalogueWorkYear(work)===2023&&/quintuplet|gotoubun|summer break/i.test(String(work.title||'')));
              const summer=summerMatches[0];
              detailSpecials=detailSpecials.filter(work=>!summerMatches.slice(1).includes(work));
              if(summer){
                canonicalizeSpecial(summer,'tqq:special:summer-break-2023','The Quintessential Quintuplets Specials · Summer Break','2023','2023-09-02',['No Coincidences in This Summer Break (Part 1)','No Coincidences in This Summer Break (Part 2)'],'A two-part summer vacation story adapting manga chapters that were skipped in the earlier anime.');
              }else{
                detailSpecials.push({id:0,key:'tqq:special:summer-break-2023',provider:'animehub',title:'The Quintessential Quintuplets Specials · Summer Break',format:'SPECIAL',year:'2023',air_date:'2023-09-02',episodes:2,episodeTitles:['No Coincidences in This Summer Break (Part 1)','No Coincidences in This Summer Break (Part 2)'],episodeDates:['2023-09-02','2023-09-09'],overview:'A two-part summer vacation story adapting manga chapters that were skipped in the earlier anime.'});
              }
              const honeymoonMatches=detailSpecials.filter(work=>catalogueWorkYear(work)===2024&&/honeymoon/i.test(String(work.title||'')));
              const honeymoon=honeymoonMatches[0];
              detailSpecials=detailSpecials.filter(work=>!honeymoonMatches.slice(1).includes(work));
              if(honeymoon){
                canonicalizeSpecial(honeymoon,'tqq:special:honeymoon-2024','The Quintessential Quintuplets Specials 2 · Honeymoon','2024','2024-12-24',['Honeymoon Special (Part 1)','Honeymoon Special (Part 2)'],'A two-part honeymoon story following Futaro and the five sisters on a trip to Hawaii.');
              }else{
                detailSpecials.push({id:0,key:'tqq:special:honeymoon-2024',provider:'animehub',title:'The Quintessential Quintuplets Specials 2 · Honeymoon',format:'SPECIAL',year:'2024',air_date:'2024-12-24',episodes:2,episodeTitles:['Honeymoon Special (Part 1)','Honeymoon Special (Part 2)'],episodeDates:['2024-12-24','2024-12-24'],overview:'A two-part honeymoon story following Futaro and the five sisters on a trip to Hawaii.'});
              }
            }
            detailSpecials=dedupeCatalogueWorks(detailSpecials);
          }
          renderDetailEpisodeList();
          if(franchiseData?.matched&&relatedAnime.length){franchiseList.innerHTML=relatedAnime.map(renderWork).join('');}
          else franchiseList.innerHTML='<p class="detail-empty">No verified related anime is listed for this title yet.</p>';
        }catch(franchiseError){
          console.warn('Could not load anime franchise relationships:',franchiseError);
          franchiseList.innerHTML='<p class="detail-empty">Franchise information could not be loaded right now. Please try again later.</p>';
          renderFranchiseOrders(null);
        }
      }
      if(data?.overview&&!catalogue.overview)$('animeDetailSynopsis').textContent=data.overview;
      const detailGenres=animeGenreNames(item,data);
      if(detailGenres.length){const fact=$('animeDetailsContent').querySelector('.detail-facts');if(fact&&!fact.textContent.includes(detailGenres.join(' · '))){const span=document.createElement('span');span.textContent=detailGenres.join(' · ');fact.append(span);}}
      if(data?.first_air_date&&!release){const fact=$('animeDetailsContent').querySelector('.detail-facts');if(fact){const span=document.createElement('span');span.textContent=data.first_air_date.slice(0,4);fact.prepend(span);}}
      if(Number(data?.vote_average)>0&&!rating){const fact=$('animeDetailsContent').querySelector('.detail-facts');if(fact){const span=document.createElement('span');span.textContent='★ '+Number(data.vote_average).toFixed(1)+'/10';fact.append(span);}}

    }catch(error){
      console.warn('Could not load anime catalogue details and trailer:',error);
      const trailerArea=$('animeTrailerContent');
      if(trailerArea&&trailerArea.textContent.includes('Checking for an official trailer')){const searchUrl='https://www.youtube.com/results?search_query='+encodeURIComponent((item.title||catalogue.title||'anime')+' official trailer');trailerArea.innerHTML='<p class="detail-empty">Trailer information could not be loaded right now.</p><a class="anime-trailer-search" href="'+searchUrl+'" target="_blank" rel="noopener noreferrer">Search YouTube for a trailer ↗</a>';}
      if(!$('detailEpisodeStatus').textContent||$('detailEpisodeStatus').textContent==='Loading episode guide…')$('detailEpisodeStatus').textContent='Episode information could not be loaded right now.';
    }
  }else if(catalogue.mediaType==='movie'){
    $('detailEpisodeStatus').textContent='This catalogue entry is a movie and has no seasons.';
    const searchUrl='https://www.youtube.com/results?search_query='+encodeURIComponent((item.title||catalogue.title||'anime')+' official trailer');
    $('animeTrailerContent').innerHTML='<p class="detail-empty">No verified trailer is listed for this anime movie yet.</p><a class="anime-trailer-search" href="'+searchUrl+'" target="_blank" rel="noopener noreferrer">Search YouTube for a trailer ↗</a>';
  }else{
    if(!detailEpisodeGuide?.seasons?.length)$('detailEpisodeStatus').textContent='No saved episode guide yet. The owner can load one from Edit anime.';
    const searchUrl='https://www.youtube.com/results?search_query='+encodeURIComponent((item.title||catalogue.title||'anime')+' official trailer');
    $('animeTrailerContent').innerHTML='<p class="detail-empty">No verified trailer is linked to this entry yet.</p><a class="anime-trailer-search" href="'+searchUrl+'" target="_blank" rel="noopener noreferrer">Search YouTube for a trailer ↗</a>';
  }
  renderDetailEpisodeList();
}
document.addEventListener('click',e=>{
  const target=e.target instanceof Element?e.target:e.target?.parentElement;
  const jump=target?.closest('[data-detail-jump]');
  if(jump){const section=$(jump.dataset.detailJump);if(section){if(['franchiseOrderSection','franchiseSection'].includes(section.id))section.hidden=false;if(!section.hidden)section.scrollIntoView({behavior:'smooth',block:'start'});}return;}
  if(target?.closest('#detailSynopsisToggle')){
    const synopsis=$('animeDetailSynopsis'),button=$('detailSynopsisToggle');if(!synopsis||!button)return;
    const expanded=synopsis.classList.toggle('is-expanded');button.textContent=expanded?'Show less':'Read more';return;
  }
},true);
document.addEventListener('click',e=>{const target=e.target instanceof Element?e.target:e.target?.parentElement;const tab=target?.closest('[data-franchise-order]');if(!tab)return;e.preventDefault();franchiseOrderMode=tab.getAttribute('data-franchise-order')||'recommended';document.querySelectorAll('[data-franchise-order]').forEach(button=>button.classList.toggle('is-active',button===tab));renderFranchiseOrderView();},true);
document.addEventListener('change',e=>{const target=e.target instanceof Element?e.target:null;if(!target||target.id!=='detailSeasonSelect')return;const value=String(target.value||'');if(value.startsWith('film:')||value.startsWith('special:')){detailSelectedWorkKey=value;renderDetailEpisodeList();return;}detailSelectedWorkKey='';detailSelectedSeason=Number(value.replace(/^season:/,''))||1;renderDetailEpisodeList();},true);
document.addEventListener('click',e=>{const target=e.target instanceof Element?e.target:e.target?.parentElement;const franchiseButton=target?.closest('[data-franchise-id]');if(franchiseButton){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();const id=franchiseButton.getAttribute('data-franchise-id');const title=franchiseButton.getAttribute('data-franchise-title')||'Related anime';const aliases=[franchiseButton.getAttribute('data-franchise-romaji')||''];const poster=franchiseButton.getAttribute('data-franchise-poster')||'';openAnimeDetails({id:'franchise-'+id,title,aliases,status:'interested',poster},{readOnly:true,owner:'Franchise relationship'});return;}const workEpisode=target?.closest('#detailEpisodeList button[data-content-work-episode]');if(workEpisode){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();toggleContentWorkProgress(workEpisode.getAttribute('data-content-work-episode'),workEpisode.getAttribute('data-content-episode'));return;}const workToggle=target?.closest('#detailEpisodeList button[data-content-work-toggle]');if(workToggle){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();toggleContentWorkProgress(workToggle.getAttribute('data-content-work-toggle'));return;}const button=target?.closest('#detailEpisodeList button[data-detail-toggle-episode]');if(!button)return;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();toggleDetailEpisode(button.getAttribute('data-detail-toggle-episode'));},true);

function card(a){const s=activeSeason(a),guide=a.episodeGuide,watched=Array.isArray(a.watchedEpisodes)?a.watchedEpisodes:[],allEpisodes=guide?.seasons?.flatMap(x=>x.episodes||[])||[],total=allEpisodes.length,done=total?detailWatchedSet(a,guide).size:watched.length,pct=total?Math.min(100,Math.round(done/total*100)):(s.total?Math.min(100,Math.round(s.episode/s.total*100)):0);const progressLabel=total?done+' / '+total+' eps':('S'+s.number+' · EP '+s.episode+(s.total?' / '+s.total:''));const fallback=esc(String(a.title||'Anime').slice(0,2).toUpperCase());const poster=a.poster?'<img loading="lazy" decoding="async" data-anime-artwork data-anime-artwork-id="'+esc(a.id)+'" data-artwork-fallback-class="poster-placeholder" data-artwork-fallback-label="'+fallback+'" src="'+esc(a.poster)+'" alt="'+esc(a.title)+' poster">':'<div class="poster-placeholder">'+fallback+'</div>';return '<article class="anime-card anime-card-clickable" data-details="'+esc(a.id)+'" tabindex="0" role="button" aria-label="View details for '+esc(a.title)+'"><div class="poster">'+poster+'<span class="status-tag">'+statusName(a.status)+'</span>'+(a.favourite?'<span class="favourite">♥</span>':'')+'</div><div class="card-info"><h3 title="'+esc(a.title)+'">'+esc(a.title)+'</h3><div class="card-meta"><span>'+(a.status==='watchlist'?(a.priority||'Unranked'):a.status==='interested'?'Interested':progressLabel)+'</span><span>'+(total||s.total?pct+'%':'')+'</span></div>'+(a.status!=='watchlist'&&a.status!=='interested'?'<div class="progress"><span style="width:'+pct+'%"></span></div>':'')+'<div class="card-actions"><button class="mini-button" data-edit="'+a.id+'">Edit</button>'+(a.status==='watching'?'<button class="mini-button" data-ep="'+a.id+'">+ Episode</button>':'')+'</div></div></article>';}
function grid(id,items){$(id).innerHTML=items.length?items.map(card).join(''):'<div class="muted-empty">Nothing here yet.</div>';}
function syncPublicLanding(){
  const showLanding=publicLandingVisible&&!activeCloudUser&&currentView==='home'&&!new URLSearchParams(location.search).get('profile');
  const landing=$('publicLanding'),shell=document.querySelector('.app-shell'),mobileNav=document.querySelector('.mobile-nav');
  if(landing)landing.hidden=!showLanding;
  if(shell)shell.hidden=showLanding;
  if(mobileNav)mobileNav.hidden=showLanding;
}
function openWorkspaceAuth(mode='signin'){
  // Keep the visitor in the current workspace while opening credentials.
  workspaceAuthRequested=true;
  publicLandingManuallyDismissed=true;
  publicLandingVisible=false;
  const panel=$('authPanel'),main=document.querySelector('.app-shell .main'),banner=$('workspaceBanner');
  if(panel&&main&&panel.parentElement!==main)main.insertBefore(panel,banner||main.firstChild);
  document.body.classList.remove('landing-auth-mode');
  if(panel)panel.hidden=false;
  if($('guestSignInBtn'))$('guestSignInBtn').hidden=true;
  setAuthMessage(mode==='signup'?'Create your free MUGENATE account to sync your collection across devices.':'Welcome back. Sign in to access your MUGENATE collection.');
  syncPublicLanding();
  if(panel)panel.scrollIntoView({behavior:'smooth',block:'start'});
}
function openLandingAuth(mode){
  landingAuthRequested=true;
  publicLandingManuallyDismissed=true;
  publicLandingVisible=true;
  currentView='home';
  const panel=$('authPanel');
  // Reveal credentials before rendering/hiding the workspace. If another
  // render step fails, the sign-in form must still remain visible.
  if(panel&&panel.parentElement!==document.body)document.body.insertBefore(panel,document.querySelector('.app-shell'));
  document.body.classList.add('landing-auth-mode');
  if(panel){
    panel.hidden=false;
    $('guestSignInBtn').hidden=true;
    setAuthMessage(mode==='signup'?'Create your free MUGENATE account to sync your collection across devices.':'Welcome back. Sign in to access your MUGENATE collection.');
  }
  render();
  if(panel)setTimeout(()=>$('authEmail')?.focus({preventScroll:true}),350);
}
function closeLandingAuth(){
  const wasWorkspaceAuth=workspaceAuthRequested;
  const panel=$('authPanel'),main=document.querySelector('.app-shell .main'),banner=$('workspaceBanner');
  if(main&&panel&&panel.parentElement===document.body)main.insertBefore(panel,banner||main.firstChild);
  document.body.classList.remove('landing-auth-mode');
  if(panel)panel.hidden=true;
  if($('guestSignInBtn'))$('guestSignInBtn').hidden=false;
  landingAuthRequested=false;
  workspaceAuthRequested=false;
  publicLandingManuallyDismissed=false;
  publicLandingVisible=!wasWorkspaceAuth;
  syncPublicLanding();
}
function render(){syncPublicLanding();document.body.dataset.hubView=currentView;const discoverMode=currentView==='discover',settingsMode=currentView==='settings',feedbackMode=currentView==='feedback',staffMode=currentView==='staff'&&(!window.animeHubRoleAccess||['owner','admin','developer','moderator'].includes(window.animeHubRoleAccess.role));$('discoverSection').hidden=!discoverMode;$('settingsPage').hidden=!settingsMode;$('feedbackSection').hidden=!feedbackMode;$('staffDashboard').hidden=!staffMode;$('ownerPanel').hidden=!window.animeHubOwnerRoleActive||currentView!=='home';$('welcome').hidden=discoverMode||settingsMode||feedbackMode||staffMode;document.querySelectorAll('.stats-grid,.main>.content-section').forEach(el=>el.hidden=discoverMode||settingsMode||feedbackMode||staffMode);const watching=anime.filter(a=>a.status==='watching'),watchlist=anime.filter(a=>a.status==='watchlist'),completed=anime.filter(a=>a.status==='completed'),favs=anime.filter(a=>a.favourite);$('statTotal').textContent=anime.length;$('statWatching').textContent=watching.length;$('statCompleted').textContent=completed.length;$('statFavourites').textContent=favs.length;grid('continueGrid',watching.slice(0,4));grid('watchlistGrid',watchlist.slice(0,4));let list=anime;if(currentView==='watching')list=watching;if(currentView==='watchlist')list=watchlist;if(currentView==='completed')list=completed;if(currentView==='favourites')list=favs;if(currentView==='interested')list=anime.filter(a=>a.status==='interested');if(currentView==='all'||currentView==='home'){const q=$('searchInput').value.toLowerCase(),f=$('statusFilter').value;list=anime.filter(a=>a.title.toLowerCase().includes(q)&&(f==='all'||a.status===f));}$('allGrid').innerHTML=list.length?list.map(card).join(''):'';$('emptyState').hidden=!!list.length;if(!list.length){const isTrulyEmpty=anime.length===0;const heading=$('emptyState').querySelector('h3');const copy=$('emptyState').querySelector('p');const add=$('emptyAddBtn');if(heading)heading.textContent=isTrulyEmpty?'Your anime universe starts here.':'No anime found in this view.';if(copy)copy.textContent=isTrulyEmpty?(activeCloudUser?'Add an anime you already love, or discover something new and start tracking your episodes.':'No account needed to get started. Add an anime, track your episodes and build your collection on this device. You can create an account later to sync it across devices.'):'Try another search or status filter, or add a new title to your collection.';if(add)add.textContent=isTrulyEmpty?'＋ Add your first anime':'＋ Add anime';}$('libraryTitle').textContent=({all:'All anime',watching:'Currently watching',watchlist:'Your watchlist',completed:'Completed anime',favourites:'Your favourites',interested:'Interested anime'})[currentView]||'Your library';$('librarySection').style.display=currentView==='home'?'none':'block';$('continueSection').style.display=currentView==='home'?'block':'none';document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));document.querySelectorAll('.mobile-nav a[href*="view="]').forEach(link=>{const match=link.getAttribute('href').match(/[?&]view=([^&]+)/);link.classList.toggle('active',!!match&&decodeURIComponent(match[1])===currentView);});$('pageCrumb').textContent=currentView==='discover'?'DISCOVER':currentView.toUpperCase();const settingsEmail=$('settingsAccountEmail'),settingsUsername=$('settingsAccountUsername');if(settingsEmail)settingsEmail.textContent=$('signedInEmail')?.textContent||'Not signed in';if(settingsUsername)settingsUsername.textContent=currentProfile?.username?'@'+currentProfile.username:'—';}
function view(v){publicLandingManuallyDismissed=true;publicLandingVisible=false;currentView=v;if($('signedInProfileBanner'))$('signedInProfileBanner').hidden=!currentProfile?.banner_url||v!=='home';if(v==='all'){$('searchInput').value='';$('statusFilter').value='all';}render();if(v==='discover'){if(!discoverItems.length&&!discoverLoading)loadDiscover(true);$('discoverSection').scrollIntoView({behavior:'smooth',block:'start'});}else if(v==='settings')$('settingsPage').scrollIntoView({behavior:'smooth',block:'start'});else if(v==='feedback'){ $('feedbackSection').scrollIntoView({behavior:'smooth',block:'start'}); window.loadAnimeHubFeedback?.(); }else if(v==='staff')$('staffDashboard').scrollIntoView({behavior:'smooth',block:'start'});else if(v!=='home')$('librarySection').scrollIntoView({behavior:'smooth',block:'start'});else window.scrollTo({top:0,behavior:'smooth'});}
// Handle primary navigation in-app so GitHub Pages and mobile browsers do not
// reload into a stale cached landing view when a guest opens Discover.
function navigateHubView(nextView, updateAddress=true){
  if(updateAddress){
    const url=new URL(location.href);
    url.searchParams.set('view',nextView);
    history.pushState({animeHubView:nextView},'',url.pathname+url.search+url.hash);
  }
  // Keep the app shell and mobile navigation in sync for every route,
  // including returning home from Discover on mobile browsers.
  publicLandingVisible=false;
  const landing=$('publicLanding');
  const shell=document.querySelector('.app-shell');
  const mobileNav=document.querySelector('.mobile-nav');
  if(landing)landing.hidden=true;
  if(shell)shell.hidden=false;
  if(mobileNav)mobileNav.hidden=false;
  view(nextView);
}
document.addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target:event.target?.parentElement;
  if(!target)return;
  const landingAction=target.closest('#publicLanding [data-landing-action]');
  if(landingAction){
    event.preventDefault();event.stopImmediatePropagation();
    const action=landingAction.dataset.landingAction;
    if(action==='explore'){publicLandingVisible=false;view('discover');}
    else openLandingAuth(action==='signup'?'signup':'signin');
    return;
  }
  const settingsTrigger=target.closest('[data-view="settings"]');
  if(settingsTrigger){event.preventDefault();event.stopImmediatePropagation();navigateHubView('settings');return;}
  const brand=target.closest('.mobile-brand,.sidebar > .brand');
  if(brand){
    event.preventDefault();
    event.stopImmediatePropagation();
    // Use a clean home navigation instead of relying on an in-page route
    // transition, which can fail to repaint correctly on mobile Safari.
    location.assign(new URL('./?view=home',location.href).href);
    return;
  }
  const welcomeDiscover=target.closest('#exploreBtn');
  if(welcomeDiscover){event.preventDefault();event.stopImmediatePropagation();const destination=new URL('./?view=discover',location.href);location.assign(destination.href);return;}
  const discoverLink=target.closest('#publicLanding a[href*="view=discover"]');
  if(discoverLink){event.preventDefault();event.stopImmediatePropagation();navigateHubView('discover');}
},true);
window.addEventListener('popstate',()=>{
  const next=new URLSearchParams(location.search).get('view')||'home';
  if(['home','watching','watchlist','completed','all','discover','settings','feedback','staff'].includes(next))view(next);
});
// Bind Settings section tabs directly as well as through delegation. This
// keeps the controls responsive on mobile browsers where an ancestor handler
// can intercept a delegated click before it reaches the document listener.
document.querySelectorAll('.settings-tab[data-settings-panel]').forEach(tab=>{
  tab.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    const key=tab.dataset.settingsPanel;
    document.querySelectorAll('[data-settings-panel]').forEach(item=>item.classList.toggle('active',item===tab));
    document.querySelectorAll('[data-settings-section]').forEach(panel=>{
      const active=panel.dataset.settingsSection===key;
      panel.hidden=!active;
      panel.classList.toggle('active',active);
    });
    if(key==='archive')renderArchivedAnime();
    if(key==='appearance'){
      const status=$('settingsThemeStatus');
      if(status)status.textContent='Loading your saved appearance…';
      window.loadSettingsTheme().catch(error=>{if(status)status.textContent='Could not load appearance settings: '+error.message;});
    }
  });
});
document.addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target:null;
  if(!target)return;
  const tab=target.closest('[data-settings-panel]');
  if(tab){
    const key=tab.dataset.settingsPanel;
    if(key==='archive')renderArchivedAnime();
    if(key==='appearance')window.loadSettingsTheme().catch(error=>{const status=$('settingsThemeStatus');if(status)status.textContent='Could not load appearance settings: '+error.message;});
    document.querySelectorAll('[data-settings-panel]').forEach(item=>item.classList.toggle('active',item===tab));
    document.querySelectorAll('[data-settings-section]').forEach(panel=>{const active=panel.dataset.settingsSection===key;panel.hidden=!active;panel.classList.toggle('active',active);});
    return;
  }
  if(target.closest('#settingsSignOutBtn')){$('signOutBtn')?.click();return;}
  if(target.closest('#settingsPasswordBtn')){toast('Use “Forgot password?” on the sign-in screen to reset your password.');return;}
});
function seasonText(a){return a.seasons.map(s=>'S'+s.number+':'+s.episode+'/'+(s.total||'?')).join('\n');}
function openForm(a){editorAnimeRef=a||null;$('animeForm').reset();$('animeId').value=a?.id??'';$('modalTitle').textContent=a?'Edit anime':'Add anime';$('animeTitle').value=a?.title||'';selectedCatalogueItem=a?.catalogue?.provider==='tmdb'?{...a.catalogue,title:a.title}:null;editorEpisodeGuide=a?.episodeGuide||null;editorWatchedEpisodes=a?.episodeGuide?.seasons?.length?detailWatchedSet(a,a.episodeGuide):new Set(Array.isArray(a?.watchedEpisodes)?a.watchedEpisodes:[]);editorSelectedSeason=Number(a?.currentSeason)||1;$('catalogueResults').replaceChildren();$('catalogueSearchStatus').textContent=selectedCatalogueItem?'TMDB artwork linked · search again to replace it':'Search the catalogue to add official artwork and details';$('animeStatus').value=a?.status||'watching';$('animePriority').value=a?.priority||'';$('animeEpisode').value=a?.episode??0;$('animeTotal').value=a?.total||'';$('animePoster').value=a?.poster||'';$('animeNote').value=a?.note||'';$('animeFavourite').checked=!!a?.favourite;$('seasonData').value=a?seasonText(a):'S1:0/?';$('deleteAnimeBtn').hidden=!a;setDeleteStatus('');$('animeDialog').showModal();}
function renderEpisodeTracker(){const status=$('episodeTrackerStatus'),panel=$('episodeTrackerList'),select=$('episodeSeasonSelect');if(!editorEpisodeGuide?.seasons?.length){status.textContent='Load official seasons and episodes from the anime catalogue.';select.innerHTML='';panel.innerHTML='';return;}const seasons=editorEpisodeGuide.seasons;select.innerHTML=seasons.map(s=>'<option value="'+Number(s.number)+'" '+(Number(s.number)===Number(editorSelectedSeason)?'selected':'')+'>'+esc(displaySeasonLabel(s))+'</option>').join('');const chosen=seasons.find(s=>Number(s.number)===Number(editorSelectedSeason))||seasons[0];editorSelectedSeason=Number(chosen.number);const episodes=chosen.episodes||[];const all=seasons.flatMap(s=>s.episodes||[]);const done=editorWatchedEpisodes.size;status.textContent=done+' of '+all.length+' episodes watched · '+(all.length?Math.round(done/all.length*100):0)+'% complete';panel.innerHTML=episodes.length?episodes.map(ep=>{const key=chosen.number+':'+ep.number,checked=editorWatchedEpisodes.has(key);return '<button type="button" class="episode-row '+(checked?'watched':'')+'" data-toggle-episode="'+key+'"><span class="episode-check">'+(checked?'✓':'○')+'</span><span class="episode-copy"><strong>EP '+Number(ep.number)+': '+esc(ep.name||('Episode '+ep.number))+'</strong>'+(ep.air_date?'<small>'+esc(ep.air_date)+'</small>':'')+'</span><span class="episode-state">'+(checked?'Watched':'Mark watched')+'</span></button>';}).join(''):'<p class="episode-empty">No episode list is available for this season.</p>';}
async function loadEpisodeGuide(){const catalogue=selectedCatalogueItem||anime.find(x=>x.id===$('animeId').value)?.catalogue;if(!catalogue?.providerId){toast('Search and select this anime in the catalogue first');return;}if(catalogue.mediaType==='movie'){toast('This catalogue entry is a movie, so it has no season list');return;}const button=$('loadEpisodeGuideBtn');button.disabled=true;$('episodeTrackerStatus').textContent='Loading seasons and episodes…';try{const {data,error}=await cloudClient.functions.invoke('tmdb-search',{body:{action:'details',media_type:'tv',id:Number(catalogue.providerId)}});if(error)throw error;if(!data?.seasons?.length)throw new Error('No season information was returned');editorEpisodeGuide=data;const firstIncomplete=data.seasons.find(s=>(s.episodes||[]).some(ep=>!editorWatchedEpisodes.has(s.number+':'+ep.number)));editorSelectedSeason=Number(firstIncomplete?.number||data.seasons[0].number);renderEpisodeTracker();toast('Season and episode list loaded');}catch(error){console.error('Episode guide load failed',error);let detail=error?.message||'Please try again';try{const response=error?.context;if(response&&typeof response.clone==='function'){const payload=await response.clone().json();if(payload?.error)detail=payload.error+(payload.upstreamStatus?' (TMDB '+payload.upstreamStatus+')':'');}}catch{}$('episodeTrackerStatus').textContent='Could not load episodes: '+detail;}finally{button.disabled=false;}}
$('loadEpisodeGuideBtn').addEventListener('click',loadEpisodeGuide);
$('episodeSeasonSelect').addEventListener('change',e=>{editorSelectedSeason=Number(e.target.value)||1;renderEpisodeTracker();});
document.addEventListener('click',e=>{const target=e.target instanceof Element?e.target:null;const button=target?.closest('#episodeTrackerList [data-toggle-episode]');if(!button)return;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();const key=button.getAttribute('data-toggle-episode');if(editorWatchedEpisodes.has(key))editorWatchedEpisodes.delete(key);else editorWatchedEpisodes.add(key);renderEpisodeTracker();},true);
function parseSeasons(text,episode,total){const rows=String(text||'').split(/\n|,/).map(x=>x.trim()).filter(Boolean),out=[];for(const row of rows){const m=row.match(/^S?(\d+)\s*:\s*(\d+)\s*\/\s*(\d+|\?)$/i);if(m)out.push({number:Number(m[1]),episode:Number(m[2]),total:m[3]==='?'?0:Number(m[3])});}if(!out.length)out.push({number:1,episode:Number(episode)||0,total:Number(total)||0});return out.sort((a,b)=>a.number-b.number);}
function toast(msg){const t=$('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600);}
document.addEventListener('keydown',e=>{if(e.key!=='Enter'&&e.key!==' ')return;if(e.target.closest('button,a,input,select,textarea'))return;const card=e.target.closest('[data-details],[data-public-details]');if(!card)return;e.preventDefault();if(card.hasAttribute('data-public-details'))openAnimeDetails(publicAnimeCollection[Number(card.dataset.publicDetails)],{readOnly:true,owner:'This member'});else openAnimeDetails(anime.find(a=>String(a.id)===card.dataset.details),{readOnly:false});});
document.addEventListener('click',e=>{const target=e.target instanceof Element?e.target:e.target?.parentElement;if(!target)return;const v=target.closest('[data-view]');if(v)view(v.dataset.view);const edit=target.closest('[data-edit]');if(edit){openForm(anime.find(a=>String(a.id)===String(edit.dataset.edit)));return;}const publicDetails=target.closest('[data-public-details]');if(publicDetails){openAnimeDetails(publicAnimeCollection[Number(publicDetails.dataset.publicDetails)],{readOnly:true,owner:'This member'});return;}const details=target.closest('[data-details]');if(details&&!target.closest('button')){openAnimeDetails(anime.find(a=>String(a.id)===details.dataset.details),{readOnly:false});return;}const ep=target.closest('[data-ep]');if(ep){const a=anime.find(x=>x.id===ep.dataset.ep);if(!a)return;if(a.episodeGuide?.seasons?.length){const guide=a.episodeGuide,watched=detailWatchedSet(a,guide),all=guide.seasons.filter(s=>Number(s.number)>0).flatMap(s=>(s.episodes||[]).map(item=>({season:Number(s.number),episode:Number(item.number)}))),next=all.find(item=>!watched.has(item.season+':'+item.episode));if(next){const key=next.season+':'+next.episode,states=normalizeTvEpisodeStates(a);watched.forEach(watchedKey=>{if(!states[watchedKey])states[watchedKey]={watched:true,updatedAt:0};});states[key]={watched:true,updatedAt:Date.now()};a.tvEpisodeStates=states;a.watchedEpisodes=Object.entries(states).filter(([,state])=>state&&state.watched).map(([episodeKey])=>String(episodeKey));const watchedAfter=new Set(watched);watchedAfter.add(key);a.seasons=guide.seasons.map(season=>{const numbers=(season.episodes||[]).map(item=>Number(item.number));let contiguous=0;for(const number of numbers){if(watchedAfter.has(Number(season.number)+':'+number))contiguous++;else break;}return {number:Number(season.number),episode:contiguous,total:numbers.length};});const following=all.find(item=>!watchedAfter.has(item.season+':'+item.episode));const current=following?a.seasons.find(season=>season.number===following.season):a.seasons[a.seasons.length-1];a.currentSeason=current?.number||next.season;a.episode=current?.episode||0;a.total=current?.total||0;if(!following){a.status='completed';toast('Completed — well done!');}else{if(a.status==='completed')a.status='watching';toast('Episode marked watched');}}else toast('All available episodes are already watched');}else{const season=activeSeason(a);season.episode++;if(season.total&&season.episode>=season.total){season.episode=season.total;const next=a.seasons.find(x=>x.number===season.number+1);if(next){a.currentSeason=next.number;toast('Season complete — moved to next season');}else{a.status='completed';toast('Completed — well done!');}}a.episode=activeSeason(a).episode;a.total=activeSeason(a).total;}persist();}});
['addTopBtn','emptyAddBtn'].forEach(id=>$(id).addEventListener('click',()=>openForm()));$('emptyDiscoverBtn').addEventListener('click',()=>view('discover'));
// Landing actions are handled once by the delegated click handler above.
document.querySelectorAll('[data-close-anime]').forEach(button=>button.addEventListener('click',()=>{$('animeDialog').close();}));
function saveAnime(e){
  if(e)e.preventDefault();
  try{
    const id=$('animeId').value,title=$('animeTitle').value.trim();
    if(!title){toast('Please enter an anime title');return;}
    let old=anime.find(x=>x.id===id)||anime.find(x=>titleKey(x.title)===titleKey(title));
    const draft={...(old||{}),title,aliases:old?.aliases||[],catalogue:selectedCatalogueItem?{...selectedCatalogueItem,provider:'tmdb'}:(old?.catalogue||null)};
    const duplicate=findAnimeDuplicate(draft,old?.id||id);
    // If an older/imported record has a different ID, edit that record instead of treating it as a new anime.
    if(!old&&duplicate)old=duplicate;
    let seasons=parseSeasons($('seasonData').value,$('animeEpisode').value,$('animeTotal').value);
    let current=seasons.find(s=>s.number===Number(old?.currentSeason))||seasons[0];
    let status=$('animeStatus').value;
    if(editorEpisodeGuide?.seasons?.length){const allEpisodes=editorEpisodeGuide.seasons.flatMap(s=>(s.episodes||[]).map(ep=>({season:Number(s.number),episode:Number(ep.number)})));seasons=editorEpisodeGuide.seasons.map(s=>({number:Number(s.number),episode:(s.episodes||[]).filter(ep=>editorWatchedEpisodes.has(s.number+':'+ep.number)).length,total:(s.episodes||[]).length}));const next=seasons.find(s=>s.episode<s.total)||seasons[seasons.length-1];current=next||seasons[0];if(allEpisodes.length&&editorWatchedEpisodes.size>=allEpisodes.length)status='completed';}
    const a={...(old||{}),id:old?.id||id||'a'+Date.now(),title,status,priority:$('animePriority').value,episode:current.episode,total:current.total,seasons,currentSeason:current.number,episodeGuide:editorEpisodeGuide||old?.episodeGuide||null,watchedEpisodes:editorEpisodeGuide?Array.from(editorWatchedEpisodes):(old?.watchedEpisodes||[]),tvEpisodeStates:editorEpisodeGuide?Object.fromEntries(editorEpisodeGuide.seasons.flatMap(season=>(season.episodes||[]).map(ep=>{const key=Number(season.number)+':'+Number(ep.number);return [key,{watched:editorWatchedEpisodes.has(key),updatedAt:Date.now()}];}))):(old?.tvEpisodeStates||{}),contentProgress:normalizeContentProgress(old?.contentProgress),poster:$('animePoster').value.trim()||(selectedCatalogueItem?.poster_path?'https://image.tmdb.org/t/p/w500'+selectedCatalogueItem.poster_path:'')||old?.poster||'',catalogue:selectedCatalogueItem?{...selectedCatalogueItem,provider:'tmdb'}:(old?.catalogue||null),note:$('animeNote').value.trim(),favourite:$('animeFavourite').checked};
    if(old)anime=anime.map(x=>x.id===old.id?a:x);else anime.unshift(a);
    persist();
    $('animeDialog').close();
    toast(old?'Anime updated':'Anime added');
  }catch(error){
    console.error('MUGENATE save failed',error);
    toast('Save failed: '+(error?.message||'check your connection and try again'));
  }
}
$('animeForm').addEventListener('submit',saveAnime);
function setDeleteStatus(message,state='busy'){
  const el=$('deleteStatus');
  if(el){el.hidden=!message;el.textContent=message;el.dataset.state=state;}
}
$('deleteAnimeBtn').textContent='Move to archive';
$('deleteAnimeBtn').addEventListener('click',async()=>{
 const button=$('deleteAnimeBtn');if(button.disabled)return;const id=String($('animeId').value??'').trim(),title=$('animeTitle').value.trim(),keys=new Set(animeIdentityKeys(editorAnimeRef||{title}));
 let selected=editorAnimeRef&&anime.includes(editorAnimeRef)?editorAnimeRef:null;if(!selected&&id)selected=anime.find(a=>String(a.id)===id)||null;if(!selected&&keys.size)selected=anime.find(a=>animeIdentityKeys(a).some(k=>keys.has(k)))||null;
 if(!selected){setDeleteStatus('Could not match this anime to your collection. Nothing was moved.','error');return;}
 if(!confirm('Move '+selected.title+' to your archive? All seasons, episodes, specials, films and watch status will be kept.'))return;
 button.disabled=true;setDeleteStatus('Saving anime and progress to your archive…','busy');
 try{await archiveAnimeEntry(selected);editorAnimeRef=null;$('animeDialog').close();render();renderArchivedAnime();setSyncStatus('Anime archived with progress preserved','ok');toast(selected.title+' moved to your archive.');}
 catch(error){console.error('MUGENATE archive failed:',error);setDeleteStatus('Archive was not completed. Your anime remains in your library. '+(error.message||'Please try again.'),'error');setSyncStatus('Archive failed · '+(error.message||'Please try again'),'error');}
 finally{button.disabled=false;}
});

function initDiscoverFilters(){const year=$('discoverYear');if(year.options.length>1)return;for(let y=new Date().getFullYear();y>=1960;y--){const option=document.createElement('option');option.value=String(y);option.textContent=String(y);year.append(option);}}
function discoverCatalogueItem(item){
  return normalize({id:'catalogue-'+String(item.id),title:item.title||item.original_title||'Anime',status:'interested',priority:'',episode:0,total:0,seasons:[{number:1,episode:0,total:0}],currentSeason:1,poster:item.poster_path?'https://image.tmdb.org/t/p/w500'+item.poster_path:'',note:'',favourite:false,catalogue:{provider:'tmdb',providerId:String(item.id),mediaType:item.media_type==='movie'?'movie':'tv',title:item.title||'',originalTitle:item.original_title||'',overview:item.overview||'',poster_path:item.poster_path||null,backdrop_path:item.backdrop_path||null,release_date:item.release_date||'',genre_ids:item.genre_ids||[],vote_average:item.vote_average??null,aliases:[]}});
}
function promptGuestSignIn(message='Sign in or create a free account to save anime and track your progress.'){
  setAuthMessage(message);
  const panel=$('authPanel');
  if(panel){panel.hidden=false;if($('guestSignInBtn'))$('guestSignInBtn').hidden=true;panel.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>$('authEmail')?.focus({preventScroll:true}),350);}
}
function renderDiscover(){
  const grid=$('discoverGrid');grid.replaceChildren();
  for(const item of discoverItems){
    const card=document.createElement('article');card.className='discover-card';
    const poster=document.createElement('div');poster.className='discover-poster-frame';
    const showPosterFallback=()=>{poster.replaceChildren();const fallback=document.createElement('div');fallback.className='discover-no-poster';fallback.textContent='✦';poster.append(fallback);};
    if(item.poster_path){
      const image=document.createElement('img');image.loading='lazy';image.alt=(item.title||'Anime')+' poster';image.src='https://image.tmdb.org/t/p/w342'+item.poster_path;
      image.addEventListener('error',showPosterFallback,{once:true});poster.append(image);
    }else showPosterFallback();
    const body=document.createElement('div');body.className='discover-card-body';
    const title=document.createElement('h3');title.textContent=item.title||'Untitled anime';
    const meta=document.createElement('div');meta.className='discover-card-meta';meta.textContent=(item.release_date||'').slice(0,4)+' · '+(item.vote_average?'★ '+Number(item.vote_average).toFixed(1):'Not rated');
    const synopsis=document.createElement('p');synopsis.textContent=item.overview||'No synopsis available.';
    const actions=document.createElement('div');actions.className='discover-card-actions';
    const details=document.createElement('button');details.type='button';details.className='mini-button';details.textContent='View details';details.addEventListener('click',()=>openAnimeDetails(discoverCatalogueItem(item),{readOnly:true,owner:'Anime catalogue'}));
    const add=document.createElement('button');add.type='button';add.className='mini-button';const candidate=discoverCatalogueItem(item),existing=findAnimeDuplicate(candidate),archived=findArchivedAnimeDuplicate(candidate);add.textContent=existing?'In your library':archived?'↶ Restore from archive':'＋ Add to library';add.disabled=!!existing;add.addEventListener('click',()=>addDiscoverAnime(item));
    actions.append(details,add);body.append(title,meta,synopsis,actions);card.append(poster,body);grid.append(card);
  }
  if(discoverLoading){if(!discoverItems.length){for(let i=0;i<4;i++){const skeleton=document.createElement('article');skeleton.className='discover-card mugenate-skeleton-card';skeleton.setAttribute('aria-hidden','true');skeleton.innerHTML='<div class="discover-poster-frame mugenate-skeleton-block"></div><div class="discover-card-body"><i class="mugenate-skeleton-line wide"></i><i class="mugenate-skeleton-line short"></i><i class="mugenate-skeleton-line"></i><i class="mugenate-skeleton-line"></i></div>';grid.append(skeleton);}}const loader=document.createElement('div');loader.innerHTML=mugenateLoadingMarkup('discover','discover-inline-loader');grid.append(loader.firstElementChild);}
  $('discoverEmpty').hidden=discoverItems.length>0;$('discoverResultsMeta').textContent=discoverLoading?(discoverPage>1?'Loading more anime…':'Finding anime…'):discoverItems.length+' anime shown'+(discoverHasMore?' · more available':'');$('discoverLoadMoreBtn').hidden=!discoverHasMore;$('discoverLoadMoreBtn').disabled=discoverLoading;
}
async function loadDiscover(reset=false){
  if(discoverLoading&&!reset)return;
  if(reset){discoverRequestToken++;discoverLoading=false;discoverPage=1;discoverItems=[];discoverHasMore=true;}
  if(!discoverHasMore)return;
  // The Supabase SDK is loaded asynchronously. Wait for its ready event instead
  // of reporting an empty catalogue when Discover is opened before it is ready.
  if(!cloudClient){
    if(window.supabase?.createClient)startCloud();
    if(!cloudClient){
      $('discoverResultsMeta').textContent='Connecting to the anime catalogue…';
      $('discoverEmpty').hidden=true;
      $('discoverLoadMoreBtn').disabled=true;
      if(!discoverWaitingForClient){
        discoverWaitingForClient=true;
        window.addEventListener('animehub-supabase-ready',()=>{
          discoverWaitingForClient=false;
          if(currentView==='discover'){
            if(!cloudClient&&window.supabase?.createClient)startCloud();
            if(cloudClient)loadDiscover(true);
          }
        },{once:true});
      }
      return;
    }
  }
  discoverLoading=true;const token=++discoverRequestToken;$('discoverResultsMeta').textContent=reset?'Finding anime…':'Loading more anime…';$('discoverLoadMoreBtn').disabled=true;renderDiscover();$('discoverResultsMeta').textContent=reset?'Finding anime…':'Loading more anime…';
  try{
    const query=$('discoverSearch').value.trim();
    const body={action:'discover',query,genre:$('discoverGenre').value,studio:$('discoverStudio').value.trim(),year:$('discoverYear').value,sort:$('discoverSort').value,page:discoverPage};
    const {data,error}=await cloudClient.functions.invoke('tmdb-search',{body});if(error)throw error;if(token!==discoverRequestToken)return;
    const results=Array.isArray(data?.results)?data.results:[];const seen=new Set(discoverItems.map(item=>String(item.id)));discoverItems.push(...results.filter(item=>!seen.has(String(item.id))));
    discoverHasMore=Boolean(data?.has_more)&&results.length>0;discoverPage++;$('discoverResultsTitle').textContent=$('discoverStudio').value.trim()?'Anime from '+$('discoverStudio').value.trim():(query?'Search results for “'+query+'”':'Popular anime');renderDiscover();
    $('discoverResultsMeta').textContent=discoverItems.length?discoverItems.length+' anime shown'+(discoverHasMore?' · more available':''):'No anime found. Try another title or clear a filter.';
    $('discoverEmpty').hidden=discoverItems.length>0;
  }catch(error){console.error('MUGENATE Discover:',error);$('discoverResultsMeta').textContent=error.message||'The catalogue is temporarily unavailable.';$('discoverEmpty').hidden=true;}
  finally{if(token===discoverRequestToken){discoverLoading=false;$('discoverGrid').querySelector('.discover-inline-loader')?.remove();$('discoverLoadMoreBtn').disabled=!discoverHasMore;}}
}
async function addCatalogueEntry(item){
  const hasCatalogueId=!!item.catalogue?.providerId||!!(item.id&&!String(item.id).startsWith('franchise-'));
  const catalogue=item.catalogue?.provider==='tmdb'?item.catalogue:(hasCatalogueId?{provider:'tmdb',providerId:String(item.id),mediaType:item.media_type==='movie'?'movie':'tv',title:item.title||item.name,originalTitle:item.original_title||'',overview:item.overview||'',poster_path:item.poster_path||null,backdrop_path:item.backdrop_path||null,release_date:item.release_date||'',genre_ids:item.genre_ids||[],vote_average:item.vote_average??null,aliases:[]}:null);
  const candidate={title:item.title||item.name||catalogue?.title,catalogue};
  const existing=findAnimeDuplicate(candidate);
  if(existing){toast('That anime is already in your library.');return null;}
  const archived=findArchivedAnimeDuplicate(candidate);
  if(archived){try{return await restoreArchivedAnime(archived,candidate);}catch(error){toast('Restore failed: '+(error.message||'Please try again.'));return null;}}
  const title=candidate.title||'Untitled anime';
  const entry=normalize({id:'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,7),title,status:'watchlist',priority:'',episode:0,total:0,seasons:[{number:1,episode:0,total:0}],currentSeason:1,poster:item.poster||(catalogue?.poster_path?'https://image.tmdb.org/t/p/w500'+catalogue.poster_path:''),note:'',favourite:false,catalogue});
  anime.push(entry);persist();toast(title+' added to your watchlist'+(!activeCloudUser?' · saved on this device only. Sign in later to transfer it to your account.':'.'));
  return entry;
}
async function addDiscoverAnime(item){const entry=await addCatalogueEntry({...item,title:item.title||item.name});if(entry)renderDiscover();
}
$('discoverSearchBtn').addEventListener('click',()=>loadDiscover(true));$('discoverSearch').addEventListener('keydown',e=>{if(e.key==='Enter')loadDiscover(true);});$('discoverGenre').addEventListener('change',()=>{if($('discoverGenre').value.startsWith('anime:'))$('discoverSearch').value='';loadDiscover(true);});$('discoverStudio').addEventListener('keydown',e=>{if(e.key==='Enter')loadDiscover(true);});$('discoverYear').addEventListener('change',()=>loadDiscover(true));$('discoverSort').addEventListener('change',()=>loadDiscover(true));$('discoverResetBtn').addEventListener('click',()=>{$('discoverSearch').value='';$('discoverStudio').value='';$('discoverGenre').value='';$('discoverYear').value='';$('discoverSort').value='popularity.desc';loadDiscover(true);});$('discoverLoadMoreBtn').addEventListener('click',()=>loadDiscover(false));initDiscoverFilters();

$('searchInput').addEventListener('input',render);$('statusFilter').addEventListener('change',render);$('exportBtn').addEventListener('click',exportData);
function exportData(){const blob=new Blob([JSON.stringify({app:'MUGENATE',version:3,workspace,anime,archivedAnime},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=workspace==='test'?'mugenate-test-collection.json':'mugenate-collection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('importInput').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
  const data=JSON.parse(await file.text()),incoming=Array.isArray(data)?data:data.anime,incomingArchive=Array.isArray(data?.archivedAnime)?data.archivedAnime.map(normalize):[];
  if(!Array.isArray(incoming))throw new Error('This file does not contain a valid MUGENATE collection.');
  if(workspace==='live'&&!activeCloudUser){toast('Please sign in before importing into an account');return;}
  const unique=new Map();
  for(const item of incoming.map(normalize)){const keys=animeIdentityKeys(item),existingKey=keys.find(key=>unique.has(key));if(existingKey)continue;for(const key of keys)unique.set(key,item);}
  const importedAnime=[...new Set(unique.values())];
  if(incomingArchive.length){
   const archiveMap=new Map(archivedAnime.map(item=>[String(item.id),item]));
   incomingArchive.forEach(item=>{if(!importedAnime.some(active=>String(active.id)===String(item.id)))archiveMap.set(String(item.id),item);});
   const nextArchive=[...archiveMap.values()];
   if(workspace==='live'&&activeCloudUser){
    const rows=nextArchive.map(item=>({user_id:activeCloudUser.id,id:String(item.id),data:item,archived_at:item.archivedAt||new Date().toISOString(),updated_at:new Date().toISOString()}));
    if(rows.length){const {error}=await cloudClient.from('anime_archive').upsert(rows,{onConflict:'user_id,id'});if(error)throw error;}
    const {data:verified,error:verifyError}=await cloudClient.from('anime_archive').select('id').eq('user_id',activeCloudUser.id);
    if(verifyError)throw verifyError;
    const ids=new Set((verified||[]).map(row=>String(row.id)));if(nextArchive.some(item=>!ids.has(String(item.id))))throw new Error('Archive import could not be verified.');
   }
   archivedAnime=nextArchive;persistArchiveLocal();
  }
  // Only replace the active collection after the archive portion has succeeded.
  // A failed cloud archive upload must not leave a half-imported local library.
  anime=importedAnime;persist();
  toast('Collection imported · duplicates removed'+(incomingArchive.length?' · archive included':''));
 }catch(error){toast('Import failed: '+(error.message||'Please check the file and try again.'));}
 e.target.value='';
});
// Legacy AniList artwork requests are disabled. New catalogue providers will be connected through the MUGENATE search system.
// Check for a newer app shell whenever the installed app is opened. The worker uses skipWaiting(),
// so an update can take control immediately; reload once so the page picks up the new HTML/JS/CSS.
if('serviceWorker'in navigator&&location.protocol.startsWith('http')){
 const hadController=Boolean(navigator.serviceWorker.controller);
 let reloadingForWorkerUpdate=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(!hadController||reloadingForWorkerUpdate)return;
  reloadingForWorkerUpdate=true;
  window.location.reload();
 });
 navigator.serviceWorker.register('./sw.js')
  .then(registration=>registration.update())
  .catch(()=>{});
}
render();


// Keep the mobile navigation active on both the main app and public profiles.
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  const link = target?.closest('.mobile-nav a[href]');
  if (!link) return;
  event.preventDefault();
  window.location.assign(link.href);
}, true);

// Supabase cloud accounts and collection sync
async function startCloud() {
  if (cloudClient) return;
  if (!window.supabase || !window.supabase.createClient) {
    const status = document.getElementById('syncStatus');
    if (status) status.textContent = 'Cloud sign-in is unavailable right now. Your local collection still works.';
    return;
  }
const SUPABASE_URL = 'https://gswuhgedweyeutuhnezv.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Xq5vozu1hLfFNshVhgsUuQ_WAeQ6wfe';
const cloud = cloudClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
window.animeHubCloud = cloud;
// Expose authentication immediately; later optional setup must not block sign-in.
window.animeHubAuthenticate = authenticate;

// Attach authentication controls immediately. An unrelated profile or workspace setup error
// must not leave the visible sign-in form with inert buttons.
$('guestSignInBtn').addEventListener('click', () => openWorkspaceAuth('signin'));
$('landingAuthBackBtn')?.addEventListener('click', closeLandingAuth);
// Sign-in click handling is delegated at document level so it remains responsive
// even if cloud initialisation is delayed or fails.
$('signUpBtn').addEventListener('click', () => authenticate('signup'));
$('authForm').addEventListener('submit', e => e.preventDefault());
$('resendConfirmationBtn').addEventListener('click', resendSignupConfirmation);
$('backFromConfirmationBtn').addEventListener('click', () => {
  $('emailConfirmationPanel').hidden = true;
  $('authForm').hidden = false;
  $('authEmail').value = pendingConfirmationEmail || $('authEmail').value;
  $('authPassword').value = '';
  setAuthMessage('Sign in once your email address has been confirmed.');
});
$('forgotPasswordBtn').addEventListener('click', () => {
  $('authForm').hidden = true;
  $('passwordRecoveryRequest').hidden = false;
  $('passwordRecoveryEmail').value = $('authEmail').value.trim();
  $('passwordRecoveryRequestMessage').textContent = '';
  $('passwordRecoveryEmail').focus();
});
$('passwordRecoveryRequestForm').addEventListener('submit', e => { e.preventDefault(); requestPasswordRecovery(); });
$('cancelPasswordRecoveryBtn').addEventListener('click', () => {
  $('passwordRecoveryRequest').hidden = true;
  $('authForm').hidden = false;
  $('passwordRecoveryRequestMessage').textContent = '';
});
$('passwordUpdateForm').addEventListener('submit', e => { e.preventDefault(); updateRecoveredPassword(); });
$('signOutBtn').addEventListener('click', async () => {
  const button = $('signOutBtn');
  button.disabled = true;
  setSyncStatus('Signing out…', 'busy');
  try {
    const { error } = await cloud.auth.signOut();
    if (error) throw error;
  } catch (error) {
    setSyncStatus('Sign-out failed: ' + (error.message || 'Please try again.'), 'error');
  } finally {
    // The signed-in panel is hidden after a successful sign-out, but this
    // control can become visible again on the next sign-in. Always reset it.
    button.disabled = false;
  }
});
function handleAuthRedirectError() {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const errorCode = query.get('error_code') || hash.get('error_code') || '';
  const errorName = query.get('error') || hash.get('error') || '';
  const description = query.get('error_description') || hash.get('error_description') || '';
  if (!errorCode && !errorName && !description) return false;

  const expired = /expired|invalid|otp_expired/i.test([errorCode, errorName, description].join(' '));
  const message = expired
    ? 'That email link has expired or is no longer valid. Return to sign in and choose “Forgot password?” to request a fresh reset link. If you were confirming a new account, try signing in with that email and MUGENATE will offer to resend the confirmation link.'
    : 'We could not complete that email link. It may have already been used or may no longer be valid. Sign in or request a fresh link and try again.';

  // Keep normal app routing parameters, but remove one-time auth error details
  // so a refresh does not repeatedly display the same stale callback message.
  ['error', 'error_code', 'error_description'].forEach(key => {
    query.delete(key);
    hash.delete(key);
  });
  const cleanQuery = query.toString();
  const cleanHash = hash.toString();
  history.replaceState(history.state, '', location.pathname + (cleanQuery ? '?' + cleanQuery : '') + (cleanHash ? '#' + cleanHash : ''));

  passwordRecoveryActive = false;
  workspaceAuthRequested = true;
  $('authPanel').hidden = false;
  $('authForm').hidden = false;
  $('authSignedIn').hidden = true;
  $('emailConfirmationPanel').hidden = true;
  $('passwordRecoveryRequest').hidden = true;
  $('passwordUpdatePanel').hidden = true;
  $('authPassword').value = '';
  setAuthMessage(message);
  return true;
}
function friendlyAuthError(error, mode) {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  if (/invalid_login_credentials|invalid_credentials|user_not_found/.test(code) || /invalid login credentials|invalid email or password/.test(message)) {
    return 'That email and password combination was not recognised. Check your details or use “Forgot password?”.';
  }
  if (/email_not_confirmed/.test(code) || /email not confirmed/.test(message)) {
    return 'Please confirm your email address before signing in.';
  }
  if (/rate_limit|over_email_send_rate_limit|too_many_requests/.test(code) || /rate limit|too many requests/.test(message)) {
    return 'Too many attempts in a short time. Please wait a little while before trying again.';
  }
  if (/weak_password/.test(code) || /password.*(weak|pwned)/.test(message)) {
    return 'Choose a stronger password that you have not used elsewhere.';
  }
  if (/fetch|network|failed to connect|load failed/.test(message)) {
    return 'MUGENATE could not reach the sign-in service. Check your connection and try again.';
  }
  return mode === 'signup'
    ? 'We could not create the account just now. Please check your details and try again shortly.'
    : 'We could not sign you in just now. Please check your details and try again.';
}

handleAuthRedirectError();
cloud.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    passwordRecoveryActive = true;
    $('authForm').hidden = true;
    $('authSignedIn').hidden = true;
    $('passwordRecoveryRequest').hidden = true;
    $('passwordUpdatePanel').hidden = false;
    $('passwordUpdateMessage').textContent = 'Choose a new password for your MUGENATE account.';
  }
  // Token refreshes do not change the signed-in account and must not reload its library.
  if (event === 'TOKEN_REFRESHED') return;
  const signature = session?.user?.id
    ? String(session.user.id) + ':' + String(session.access_token || '')
    : 'signed-out';
  if (signature === lastAuthSessionSignature && event !== 'PASSWORD_RECOVERY') return;
  lastAuthSessionSignature = signature;
  // Supabase's INITIAL_SESSION event is the single source of truth for startup state.
  // Keep getSession only as a diagnostic so it cannot process the same session twice.
  setTimeout(() => handleAuthSession(session), 0);
});
cloud.auth.getSession().then(({ error }) => {
  if (error) setSyncStatus('Authentication error: ' + error.message, 'error');
});


const requestedPublicProfile = new URLSearchParams(location.search).get('profile');
if(requestedPublicProfile) {
  document.querySelector('.app-shell').hidden = true;
  const mobileNav = document.querySelector('.mobile-nav');
  if (mobileNav) mobileNav.hidden = true;
  $('publicProfilePage').hidden = false;
  async function loadPublicProfile() {
    const status = $('publicProfileStatus');
    status.innerHTML = mugenateLoadingMarkup('profile','public-profile-inline-loader')+'<div class="public-profile-skeleton" aria-hidden="true"><i class="mugenate-skeleton-block profile-skeleton-banner"></i><i class="mugenate-skeleton-block profile-skeleton-avatar"></i><i class="mugenate-skeleton-line wide"></i><i class="mugenate-skeleton-line short"></i><div class="profile-skeleton-grid"><i class="mugenate-skeleton-block"></i><i class="mugenate-skeleton-block"></i><i class="mugenate-skeleton-block"></i></div></div>';
    try {
      const {data,error} = await cloud.rpc('get_public_anime_profile',{p_username:requestedPublicProfile});
      if(error) throw error;
      if(!data) {
        status.innerHTML = '<div class="public-profile-empty"><div class="eyebrow">PROFILE UNAVAILABLE</div><h1>This profile cannot be found</h1><p>It may not exist, or its owner may have made it private.</p></div>';
        return;
      }
      const {data:founderStatus,error:founderStatusError}=await cloud.rpc('get_public_founding_member_status',{p_username:requestedPublicProfile});
      if(founderStatusError) throw founderStatusError;
      const isFoundingMember=founderStatus?.is_founding_member===true;
      const {data:betaAwards,error:betaAwardsError}=await cloud.rpc('get_public_anime_beta_awards',{p_username:requestedPublicProfile});
      if(betaAwardsError) throw betaAwardsError;
      const {data:publicStaffRole,error:publicStaffRoleError}=await cloud.rpc('get_public_anime_staff_role',{p_username:requestedPublicProfile});
      if(publicStaffRoleError) console.warn('Public staff identity unavailable:',publicStaffRoleError);
      const betaTierLabels={bronze:'BRONZE BETA',silver:'SILVER BETA',gold:'GOLD BETA',platinum:'PLATINUM BETA'};
      const betaBadgeMarkup=(Array.isArray(betaAwards)?betaAwards:[]).map(item=>betaTierLabels[item.tier]?'<span class="beta-award-badge beta-award-'+item.tier+'">'+betaTierLabels[item.tier]+'</span>':'').join('');
      const staffRoleLabels={owner:'OWNER',admin:'ADMINISTRATOR',developer:'DEVELOPER',moderator:'MODERATOR'};
      const safeStaffRole=staffRoleLabels[publicStaffRole]?publicStaffRole:null;
      const staffRoleMarkup=safeStaffRole?'<span class="public-staff-role public-staff-'+safeStaffRole+'">'+staffRoleLabels[safeStaffRole]+'</span>':'';
      const safeProfileImageUrl = value => {
        try {
          const url = new URL(String(value||''));
          return url.protocol === 'https:' ? url.href : '';
        } catch (_) { return ''; }
      };
      const avatar = safeProfileImageUrl(data.avatar_url);
      const displayName = esc(data.display_name||data.username||'Anime Fan');
      const username = esc(data.username||requestedPublicProfile);
      const bio = esc(data.bio||'');
      const animeList = Array.isArray(data.anime) ? data.anime.filter(item=>item&&typeof item==='object') : [];
      const featuredList = Array.isArray(data.featured_anime)
        ? data.featured_anime.filter(item=>item&&typeof item==='object').slice(0,3)
        : [];
      const collectionIsPublic = data.collection_public === true;
      publicAnimeCollection=[...animeList,...featuredList.filter(item=>!animeList.some(entry=>entry.id===item.id))];
      const themeKey=HUB_THEMES.includes(data.theme_key)?data.theme_key:'midnight';
      applyHubTheme(themeKey,data.theme_settings);
      const completedCount=animeList.filter(a=>a.status==='completed').length;
      const watchingCount=animeList.filter(a=>a.status==='watching').length;
      const watchlistCount=animeList.filter(a=>a.status==='watchlist').length;
      const favouriteCount=animeList.filter(a=>a.favourite).length;
      const episodeCount=animeList.reduce((sum,a)=>sum+(Array.isArray(a.watchedEpisodes)?a.watchedEpisodes.length:(Array.isArray(a.seasons)?a.seasons.reduce((n,s)=>n+Number(s.episode||0),0):Number(a.episode||0))),0);
      const hero = $('publicProfileHero');
      const bannerUrl = safeProfileImageUrl(data.banner_url);
      const hasBanner = Boolean(bannerUrl);
      const bannerX = Math.max(0,Math.min(100,Number(data.banner_position_x??50)||50));
      const bannerY = Math.max(0,Math.min(100,Number(data.banner_position_y??50)||50));
      const bannerZoom = Math.max(1,Math.min(3,Number(data.banner_zoom??1)||1));
      hero.className='public-profile-hero theme-'+themeKey+(hasBanner?' has-custom-banner':'')+(isFoundingMember?' is-founding-member':'')+(safeStaffRole?' is-staff-'+safeStaffRole:'')+(!animeList.length&&!featuredList.length?' is-empty':'');
      if(themeKey==='custom'){
        const selected=sanitizeHubThemeSettings(data.theme_settings);
        const accent=HUB_THEME_PALETTES.accents[selected.accent];
        const bg=HUB_THEME_PALETTES.backgrounds[selected.background];
        const panels=HUB_THEME_PALETTES.panels[selected.panel];
        hero.style.setProperty('--profile-accent',accent.accent);
        hero.style.setProperty('--profile-theme-glow',`radial-gradient(ellipse at 90% 0%,${accent.accent}33,transparent 48%),linear-gradient(140deg,${bg.bg}cc,${panels.panel}cc)`);
      }else{
        hero.style.removeProperty('--profile-accent');
        hero.style.removeProperty('--profile-theme-glow');
      }
      hero.style.setProperty('--profile-banner-image',hasBanner?'url("'+bannerUrl.replace(/["\\\\]/g,'')+'")':'none');
      hero.style.setProperty('--profile-banner-x',bannerX+'%');
      hero.style.setProperty('--profile-banner-y',bannerY+'%');
      hero.style.setProperty('--profile-banner-zoom',String(bannerZoom));
      const stats = collectionIsPublic && animeList.length
        ? '<div class="public-profile-stats"><div><strong>'+animeList.length+'</strong><span>IN COLLECTION</span></div><div><strong>'+watchingCount+'</strong><span>WATCHING</span></div><div><strong>'+completedCount+'</strong><span>COMPLETED</span></div><div><strong>'+watchlistCount+'</strong><span>WATCHLIST</span></div><div><strong>'+favouriteCount+'</strong><span>FAVOURITES</span></div><div><strong>'+episodeCount.toLocaleString()+'</strong><span>EPISODES WATCHED</span></div></div>'
        : '';
      const profileIntro = !collectionIsPublic
        ? '<div class="public-profile-note"><span class="public-profile-note-mark">✦</span><div><strong>This member keeps their collection private</strong><p>You can still explore any anime they have chosen to feature here.</p></div></div>'
        : (!animeList.length&&!featuredList.length
          ? '<div class="public-profile-note"><span class="public-profile-note-mark">✦</span><div><strong>A new anime journey starts here</strong><p>This profile is ready to grow. Check back later to see the titles, favourites and milestones they add.</p></div></div>'
          : '');
      hero.innerHTML = '<div class="public-profile-identity">'+(avatar?'<img class="public-profile-avatar" src="'+esc(avatar)+'" alt="'+displayName+' avatar">':'<div class="public-profile-avatar public-profile-avatar-fallback" aria-hidden="true">✦</div>')+'<div class="public-profile-names"><div class="eyebrow">'+(safeStaffRole?'MUGENATE '+staffRoleLabels[safeStaffRole]:'MUGENATE MEMBER')+'</div>'+(isFoundingMember?'<span class="founding-member-badge"><span aria-hidden="true">✦</span> FOUNDING MEMBER</span>':'')+'<h1>'+displayName+'</h1><p class="public-profile-username">@'+username+staffRoleMarkup+'</p>'+(betaBadgeMarkup?'<div class="beta-award-badges" aria-label="Beta recognition">'+betaBadgeMarkup+'</div>':'')+'</div></div>'+(bio?'<p class="public-profile-bio">'+bio+'</p>':'')+stats+profileIntro;
      if(featuredList.length) {
        $('publicFeaturedSection').hidden=false;
        $('publicFeaturedGrid').innerHTML=featuredList.map(renderPublicAnimeCard).join('');
      }
      if(collectionIsPublic) {
        $('publicCollectionSection').hidden=false;
        $('publicCollectionTitle').textContent=displayName+"'s collection";
        $('publicCollectionSummary').textContent=animeList.length ? 'A look at the anime in this collection.' : 'A personal anime collection will appear here as this member adds their favourites.';
        const sections=Array.isArray(data.collection_sections)&&data.collection_sections.length?data.collection_sections:['all'];
        const sectionDefs=[
          {key:'all',label:'All anime',items:animeList},
          {key:'watching',label:'Currently watching',items:animeList.filter(item=>item.status==='watching')},
          {key:'completed',label:'Completed',items:animeList.filter(item=>item.status==='completed')},
          {key:'watchlist',label:'Watchlist',items:animeList.filter(item=>item.status==='watchlist')},
          {key:'favourites',label:'Favourites',items:animeList.filter(item=>item.favourite)}
        ];
        const visibleGroups=sections.map(key=>{
          const section=sectionDefs.find(item=>item.key===key);
          if(!section||!section.items.length)return '';
          return '<section class="public-collection-group"><h3><span>'+section.label+'</span><small>'+section.items.length+' '+(section.items.length===1?'TITLE':'TITLES')+'</small></h3><div class="anime-grid">'+section.items.map(renderPublicAnimeCard).join('')+'</div></section>';
        }).join('');
        $('publicAnimeGrid').innerHTML=visibleGroups||(animeList.length
          ?'<div class="public-collection-empty"><div class="public-empty-mark">✦</div><div class="eyebrow">COLLECTION SECTIONS</div><h3>No titles in these sections yet</h3><p>This member has chosen which parts of their collection to show. There are no anime to display in the selected sections right now.</p></div>'
          :'<div class="public-collection-empty public-collection-empty-welcome"><div class="public-empty-mark">✦</div><div class="eyebrow">THE FIRST EPISODE</div><h3>Every great anime journey starts somewhere</h3><p>This collection is waiting for its first title. Check back soon to discover what this member watches, loves and recommends.</p><a class="subtle-button" href="./">Explore MUGENATE</a></div>');
      }
    } catch(error) {
      console.error('Public MUGENATE profile:',error);
      status.innerHTML='<div class="public-profile-empty"><div class="eyebrow">COULD NOT LOAD PROFILE</div><h1>Something went wrong</h1><p>Please refresh the page and try again.</p></div>';
    }
  }
  function formatPublicAnimeTitle(value) {
    const original=String(value||'Untitled anime').trim();
    if(!original || original!==original.toLocaleUpperCase())return original;
    const stylized=new Set(['SPY×FAMILY','BOFURI','FLCL','AKIRA']);
    if(stylized.has(original))return original;
    return original.toLocaleLowerCase().replace(/(^|[\s:—-])([\p{L}])/gu,(_,prefix,letter)=>prefix+letter.toLocaleUpperCase());
  }
  function renderPublicAnimeCard(item) {
    const displayTitle=formatPublicAnimeTitle(item.title||'Untitled anime');
    const title=esc(displayTitle);
    const storedTitle=esc(item.title||'Untitled anime');
    const fallback=title.slice(0,2).toUpperCase();const poster=/^https?:\/\//i.test(item.poster||'')?'<img loading="lazy" decoding="async" data-anime-artwork data-anime-artwork-id="'+esc(item.id||'')+'" data-artwork-fallback-class="poster-placeholder" data-artwork-fallback-label="'+fallback+'" src="'+esc(item.poster)+'" alt="'+title+' poster">':'<div class="poster-placeholder">'+fallback+'</div>';
    const guideTotal=item.episodeGuide?.seasons?.reduce((n,s)=>n+(Array.isArray(s.episodes)?s.episodes.length:0),0)||0;
    const watched=guideTotal?detailWatchedSet(item,item.episodeGuide).size:(Array.isArray(item.watchedEpisodes)?item.watchedEpisodes.length:0);
    const progress=guideTotal?watched+' / '+guideTotal+' episodes':(item.episode?'Episode '+Number(item.episode):'');
    const rating=Number(item.catalogue?.vote_average||item.rating)>0?'★ '+Number(item.catalogue?.vote_average||item.rating).toFixed(1):'';
    const personalRating=Number(item.personalRating)>0?'★ '+Number(item.personalRating).toFixed(1)+'/5':'';
    const genres=animeGenreNames(item).slice(0,3).join(' · ');
    return '<article class="anime-card public-anime-card anime-card-clickable" data-public-details="'+publicAnimeCollection.indexOf(item)+'" data-public-title="'+storedTitle+'" tabindex="0" role="button" aria-label="View details for '+title+'"><div class="poster">'+poster+'<span class="status-tag">'+esc(statusName(item.status))+'</span>'+(item.favourite?'<span class="favourite">♥</span>':'')+'</div><div class="card-info"><h3 title="'+title+'">'+title+'</h3><div class="card-meta"><span>'+esc(item.status==='watchlist'?(item.priority||'Plan to watch'):progress||statusName(item.status))+'</span>'+(rating?'<span class="public-anime-rating">'+esc(rating)+'</span>':'')+(personalRating?'<span class="public-anime-rating personal-card-rating" title="Member rating">'+esc(personalRating)+'</span>':'')+'</div>'+(genres?'<small class="public-anime-genres">'+esc(genres)+'</small>':'')+'</div></article>';
  }
  const publicProfileRoot=$('publicProfilePage');
  if(publicProfileRoot&&!publicProfileRoot.dataset.detailClicksBound){
    publicProfileRoot.dataset.detailClicksBound='true';
    publicProfileRoot.addEventListener('click',event=>{
      const card=event.target instanceof Element?event.target.closest('[data-public-details]'):null;
      if(!card||!publicProfileRoot.contains(card))return;
      const item=publicAnimeCollection[Number(card.dataset.publicDetails)]||publicAnimeCollection.find(entry=>titleKey(entry.title)===titleKey(card.dataset.publicTitle));
      if(!item)return;
      event.preventDefault();
      event.stopPropagation();
      openAnimeDetails(item,{readOnly:true,owner:'This member'});
    },true);
    publicProfileRoot.addEventListener('keydown',event=>{
      if(event.key!=='Enter'&&event.key!==' ')return;
      const card=event.target instanceof Element?event.target.closest('[data-public-details]'):null;
      if(!card||!publicProfileRoot.contains(card))return;
      const item=publicAnimeCollection[Number(card.dataset.publicDetails)]||publicAnimeCollection.find(entry=>titleKey(entry.title)===titleKey(card.dataset.publicTitle));
      if(!item)return;
      event.preventDefault();
      event.stopPropagation();
      openAnimeDetails(item,{readOnly:true,owner:'This member'});
    },true);
  }
  loadPublicProfile();
  return;
}


let selectedProfileAvatar = null;
let profileAvatarPreviewUrl = null;
let profileAvatarPositionX = 50;
let profileAvatarPositionY = 50;
let profileAvatarZoom = 1;
let profileAvatarDragState = null;
let profileAvatarCropChanged = false;
let selectedProfileBanner = null;
let profileBannerPreviewUrl = null;
let clearProfileBanner = false;
let profileBannerPositionX = 50;
let profileBannerPositionY = 50;
let profileBannerZoom = 1;
let bannerDragState = null;
let profileAnimeChoices = [];
const profileStatus = message => { const el=$('profileStatus'); if(el) el.textContent=message; };
function applyProfileAvatarCrop(){
  const preview=$('profileAvatarPreview');
  const stage=$('profileAvatarStage');
  if(!preview||!stage)return;
  $('profileAvatarZoom').value=String(profileAvatarZoom);
  $('profileAvatarZoomValue').textContent=Math.round(profileAvatarZoom*100)+'%';
  if(!preview.complete||!preview.naturalWidth){
    preview.addEventListener('load',applyProfileAvatarCrop,{once:true});
    return;
  }
  const size=Math.max(1,stage.clientWidth);
  const scale=Math.max(size/preview.naturalWidth,size/preview.naturalHeight)*profileAvatarZoom;
  const sourceWidth=size/scale,sourceHeight=size/scale;
  const maxX=Math.max(0,preview.naturalWidth-sourceWidth),maxY=Math.max(0,preview.naturalHeight-sourceHeight);
  const sx=maxX*(profileAvatarPositionX/100),sy=maxY*(profileAvatarPositionY/100);
  preview.style.position='absolute';
  preview.style.left='0';
  preview.style.top='0';
  preview.style.width=(preview.naturalWidth*scale)+'px';
  preview.style.height=(preview.naturalHeight*scale)+'px';
  preview.style.maxWidth='none';
  preview.style.objectFit='fill';
  preview.style.objectPosition='0 0';
  preview.style.transformOrigin='top left';
  preview.style.transform='translate('+(-sx*scale)+'px,'+(-sy*scale)+'px)';
}
function showProfileAvatar(url, editable=false) {
  const preview=$('profileAvatarPreview');
  const editor=$('profileAvatarEditor');
  if(!preview||!editor)return;
  if(url){
    preview.src=url;preview.hidden=false;editor.hidden=!editable;
    if(editable)applyProfileAvatarCrop();
    else preview.style.transform='none';
  }else{
    preview.removeAttribute('src');preview.hidden=true;editor.hidden=true;
  }
}
async function loadExistingProfileAvatarForCrop(url){
  if(profileAvatarPreviewUrl){URL.revokeObjectURL(profileAvatarPreviewUrl);profileAvatarPreviewUrl=null;}
  selectedProfileAvatar=null;
  if(!url){showProfileAvatar('',false);return true;}
  try{
    const response=await fetch(url,{mode:'cors',cache:'no-store'});
    if(!response.ok)throw new Error('Could not load the saved profile picture.');
    const blob=await response.blob();
    const supportedType=['image/jpeg','image/png','image/webp','image/gif'].includes(blob.type)?blob.type:'image/jpeg';
    const extension=supportedType==='image/png'?'png':supportedType==='image/webp'?'webp':supportedType==='image/gif'?'gif':'jpg';
    selectedProfileAvatar=new File([blob],'profile-avatar.'+extension,{type:supportedType});
    profileAvatarCropChanged=false;
    profileAvatarPositionX=50;profileAvatarPositionY=50;profileAvatarZoom=1.15;
    profileAvatarPreviewUrl=URL.createObjectURL(selectedProfileAvatar);
    showProfileAvatar(profileAvatarPreviewUrl,true);
    return true;
  }catch(error){
    selectedProfileAvatar=null;
    showProfileAvatar(url,false);
    return false;
  }
}
async function createCroppedProfileAvatar(file){
  const image=await new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('That image could not be opened. Please choose another image.'));};
    img.src=url;
  });
  const size=512;
  const scale=Math.max(size/image.naturalWidth,size/image.naturalHeight)*profileAvatarZoom;
  const sourceWidth=size/scale,sourceHeight=size/scale;
  const maxX=Math.max(0,image.naturalWidth-sourceWidth),maxY=Math.max(0,image.naturalHeight-sourceHeight);
  const sx=maxX*(profileAvatarPositionX/100),sy=maxY*(profileAvatarPositionY/100);
  const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Your browser could not prepare the profile picture.');
  context.drawImage(image,sx,sy,sourceWidth,sourceHeight,0,0,size,size);
  const outputType=file.type==='image/png'?'image/png':file.type==='image/webp'?'image/webp':'image/jpeg';
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,outputType,0.92));
  if(!blob)throw new Error('Could not create the cropped profile picture. Please try another image.');
  return blob;
}
$('profileAvatarZoom').addEventListener('input',e=>{
  profileAvatarZoom=Math.max(1,Math.min(3,Number(e.target.value)||1));
  profileAvatarCropChanged=true;applyProfileAvatarCrop();
  profileStatus('Profile picture crop adjusted. Save your profile to keep it.');
});
$('resetProfileAvatarCropBtn').addEventListener('click',()=>{
  profileAvatarPositionX=50;profileAvatarPositionY=50;profileAvatarZoom=1.15;
  profileAvatarCropChanged=true;applyProfileAvatarCrop();
  profileStatus('Profile picture crop reset. Save your profile to keep it.');
});
$('profileAvatarStage').addEventListener('pointerdown',e=>{
  if(!selectedProfileAvatar||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
  e.preventDefault();
  const stage=e.currentTarget;
  try{stage.setPointerCapture(e.pointerId);}catch{}
  profileAvatarDragState={pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,originX:profileAvatarPositionX,originY:profileAvatarPositionY,width:stage.clientWidth,height:stage.clientHeight,stage};
  stage.classList.add('is-dragging');
});
window.addEventListener('pointermove',e=>{
  if(!profileAvatarDragState||profileAvatarDragState.pointerId!==e.pointerId)return;
  e.preventDefault();
  const dx=(e.clientX-profileAvatarDragState.startX)/Math.max(1,profileAvatarDragState.width)*100;
  const dy=(e.clientY-profileAvatarDragState.startY)/Math.max(1,profileAvatarDragState.height)*100;
  profileAvatarPositionX=Math.max(0,Math.min(100,profileAvatarDragState.originX-dx));
  profileAvatarPositionY=Math.max(0,Math.min(100,profileAvatarDragState.originY-dy));
  profileAvatarCropChanged=true;applyProfileAvatarCrop();
},{passive:false});
const endProfileAvatarDrag=e=>{
  if(!profileAvatarDragState||profileAvatarDragState.pointerId!==e.pointerId)return;
  profileAvatarDragState.stage?.classList.remove('is-dragging');
  profileAvatarDragState=null;
};
window.addEventListener('pointerup',endProfileAvatarDrag);
window.addEventListener('pointercancel',endProfileAvatarDrag);
function applyProfileBannerCrop(){
  const preview=$('profileBannerPreview');
  if(!preview)return;
  preview.style.objectPosition=profileBannerPositionX+'% '+profileBannerPositionY+'%';
  preview.style.transform='scale('+profileBannerZoom+')';
  $('profileBannerZoom').value=String(profileBannerZoom);
  $('profileBannerZoomValue').textContent=Math.round(profileBannerZoom*100)+'%';
}
function showProfileBanner(url) {
  const preview=$('profileBannerPreview');
  const editor=$('profileBannerEditor');
  if(!preview||!editor)return;
  if(url){preview.src=url;editor.hidden=false;applyProfileBannerCrop();}
  else{preview.removeAttribute('src');editor.hidden=true;}
}
function setProfileBannerPosition(x,y){
  profileBannerPositionX=Math.max(0,Math.min(100,x));
  profileBannerPositionY=Math.max(0,Math.min(100,y));
  applyProfileBannerCrop();
}
$('profileBannerZoom').addEventListener('input',e=>{
  profileBannerZoom=Math.max(1,Math.min(3,Number(e.target.value)||1));
  applyProfileBannerCrop();
  profileStatus('Banner crop adjusted. Save your profile to keep it.');
});
$('resetProfileBannerPositionBtn').addEventListener('click',()=>{
  setProfileBannerPosition(50,50);profileBannerZoom=1;applyProfileBannerCrop();
  profileStatus('Banner position reset. Save your profile to keep it.');
});
$('profileBannerStage').addEventListener('pointerdown',e=>{
  if(!selectedProfileBanner&&!currentProfile?.banner_url)return;
  const stage=e.currentTarget;stage.setPointerCapture(e.pointerId);
  bannerDragState={pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,originX:profileBannerPositionX,originY:profileBannerPositionY,width:stage.clientWidth,height:stage.clientHeight};
});
$('profileBannerStage').addEventListener('pointermove',e=>{
  if(!bannerDragState||bannerDragState.pointerId!==e.pointerId)return;
  const dx=(e.clientX-bannerDragState.startX)/Math.max(1,bannerDragState.width)*100;
  const dy=(e.clientY-bannerDragState.startY)/Math.max(1,bannerDragState.height)*100;
  setProfileBannerPosition(bannerDragState.originX-dx,bannerDragState.originY-dy);
});
const endBannerDrag=e=>{if(bannerDragState&&bannerDragState.pointerId===e.pointerId)bannerDragState=null;};
$('profileBannerStage').addEventListener('pointerup',endBannerDrag);
$('profileBannerStage').addEventListener('pointercancel',endBannerDrag);
async function loadFeaturedAnimeChoices(selectedIds=[]) {
  const container=$('profileFeaturedChoices');
  if(!container||!cloudUser)return;
  container.innerHTML='<p class="profile-featured-empty">Loading your anime…</p>';
  const {data,error}=await cloud.from('anime_entries').select('id,data').eq('user_id',cloudUser.id).limit(500);
  if(error)throw error;
  profileAnimeChoices=(data||[]).map(row=>({id:String(row.id),title:String(row.data?.title||'Untitled anime')})).sort((x,y)=>x.title.localeCompare(y.title));
  const selected=new Set(Array.isArray(selectedIds)?selectedIds.map(String):[]);
  container.innerHTML=profileAnimeChoices.length?profileAnimeChoices.map(item=>'<label class="profile-featured-choice"><input type="checkbox" value="'+esc(item.id)+'" '+(selected.has(item.id)?'checked':'')+'><span>'+esc(item.title)+'</span></label>').join(''):'<p class="profile-featured-empty">Add anime to your collection first, then you can feature up to 3 here.</p>';
  updateFeaturedAnimeCount();
}
function updateFeaturedAnimeCount(){
  const count=$('profileFeaturedChoices')?.querySelectorAll('input:checked').length||0;
  const output=$('profileFeaturedCount');
  if(output)output.textContent=count+' of 3 selected';
}
const PROFILE_SECTION_OPTIONS=[
  {key:'all',label:'All anime'},
  {key:'watching',label:'Currently watching'},
  {key:'completed',label:'Completed'},
  {key:'watchlist',label:'Watchlist'},
  {key:'favourites',label:'Favourites'}
];
function getProfileSectionOrder(){
  const root=$('profileSectionChoices');
  if(!root)return ['all'];
  const order=[...root.querySelectorAll('.profile-section-row')].filter(row=>row.querySelector('input').checked).map(row=>row.dataset.section);
  return order.length?order:['all'];
}
function renderProfileSectionChoices(saved=['all']){
  const root=$('profileSectionChoices');
  if(!root)return;
  let order=Array.isArray(saved)?saved.filter(key=>PROFILE_SECTION_OPTIONS.some(item=>item.key===key)):[];
  if(!order.length)order=['all'];
  if(order.includes('all'))order=['all'];
  const fullOrder=[...order,...PROFILE_SECTION_OPTIONS.map(item=>item.key).filter(key=>!order.includes(key))];
  root.innerHTML=fullOrder.map(key=>{
    const item=PROFILE_SECTION_OPTIONS.find(option=>option.key===key);
    return '<div class="profile-section-row" data-section="'+key+'"><label><input type="checkbox" '+(order.includes(key)?'checked':'')+'><span>'+item.label+'</span></label><div class="profile-section-move"><button type="button" data-move="-1" aria-label="Move '+item.label+' up">↑</button><button type="button" data-move="1" aria-label="Move '+item.label+' down">↓</button></div></div>';
  }).join('');
}
$('profileSectionChoices').addEventListener('change',e=>{
  if(!e.target.matches('input[type="checkbox"]'))return;
  const row=e.target.closest('.profile-section-row');
  if(row?.dataset.section==='all'&&e.target.checked){
    renderProfileSectionChoices(['all']);return;
  }
  if(e.target.checked&&$('profileSectionChoices').querySelector('[data-section="all"] input:checked')){
    renderProfileSectionChoices([row.dataset.section]);return;
  }
  if(!$('profileSectionChoices').querySelector('input:checked')){
    renderProfileSectionChoices(['all']);return;
  }
});
$('profileSectionChoices').addEventListener('click',e=>{
  const button=e.target.closest('button[data-move]');
  if(!button)return;
  const row=button.closest('.profile-section-row');
  const direction=Number(button.dataset.move);
  const sibling=direction<0?row.previousElementSibling:row.nextElementSibling;
  if(!sibling)return;
  if(direction<0)row.parentNode.insertBefore(row,sibling);
  else row.parentNode.insertBefore(sibling,row);
});
$('profileFeaturedChoices').addEventListener('change',e=>{
  if(!e.target.matches('input[type="checkbox"]'))return;
  const checked=$('profileFeaturedChoices').querySelectorAll('input:checked');
  if(checked.length>3){e.target.checked=false;profileStatus('You can feature up to 3 anime.');}
  updateFeaturedAnimeCount();
});
$('profileBannerFile').addEventListener('change',e=>{
  const file=e.target.files?.[0]||null;
  selectedProfileBanner=null;
  clearProfileBanner=false;
  if(profileBannerPreviewUrl){URL.revokeObjectURL(profileBannerPreviewUrl);profileBannerPreviewUrl=null;}
  if(!file){showProfileBanner(currentProfile?.banner_url||'');return;}
  if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){e.target.value='';profileStatus('Choose a JPG, PNG, WEBP or GIF banner.');return;}
  if(file.size>5*1024*1024){e.target.value='';profileStatus('That banner is too large. The maximum size is 5 MB.');return;}
  selectedProfileBanner=file;
  profileBannerPreviewUrl=URL.createObjectURL(file);
  showProfileBanner(profileBannerPreviewUrl);
  profileStatus('Banner selected. Save your profile to upload it.');
});
$('removeProfileBannerBtn').addEventListener('click',()=>{
  selectedProfileBanner=null;clearProfileBanner=true;$('profileBannerFile').value='';
  if(profileBannerPreviewUrl){URL.revokeObjectURL(profileBannerPreviewUrl);profileBannerPreviewUrl=null;}
  showProfileBanner('');
  profileBannerPositionX=50;profileBannerPositionY=50;profileBannerZoom=1;applyProfileBannerCrop();
  profileStatus('Custom banner will be removed when you save.');
});
function updateSignedInProfile(data) {
  const username=$('signedInUsername');
  const avatar=$('signedInAvatar');
  const sidebarUsername=$('sidebarProfileUsername');
  const sidebarAvatar=$('sidebarProfileAvatar');
  const fallback=$('sidebarAvatarFallback');
  const accountName=data?.username ? '@'+data.username : 'Your account';
  if(username) username.textContent=data?.username ? '@'+data.username : 'Your profile';
  if(avatar){
    if(data?.avatar_url){avatar.src=data.avatar_url;avatar.hidden=false;}
    else{avatar.removeAttribute('src');avatar.hidden=true;}
  }
  if(sidebarUsername) sidebarUsername.textContent=accountName;
  const sidebarMeta=document.querySelector('.profile-chip-copy small');
  if(sidebarMeta) sidebarMeta.textContent=data?.founding_member?'FOUNDING MEMBER · PERSONAL COLLECTION':'Personal collection';
  if(sidebarMeta) sidebarMeta.classList.toggle('founding-member-label',!!data?.founding_member);
  if(sidebarAvatar){
    if(data?.avatar_url){sidebarAvatar.src=data.avatar_url;sidebarAvatar.hidden=false;}
    else{sidebarAvatar.removeAttribute('src');sidebarAvatar.hidden=true;}
  }
  if(fallback) fallback.hidden=!!data?.avatar_url;
  const banner=$('signedInProfileBanner');
  const homeAvatar=$('homeProfileAvatar');
  const homeAvatarFallback=$('homeProfileAvatarFallback');
  const homeName=$('homeProfileDisplayName');
  const homeUsername=$('homeProfileUsername');
  const homeBio=$('homeProfileBio');
  const bannerUrl=typeof data?.banner_url==='string'&&(data.banner_url.startsWith('https://')||data.banner_url.startsWith('http://'))?data.banner_url:'';
  if(banner){
    banner.hidden=!bannerUrl||currentView!=='home';
    banner.style.setProperty('--home-banner-image',bannerUrl?'url("'+bannerUrl.replace(/["\\\\]/g,'')+'")':'none');
    banner.style.setProperty('--home-banner-x',(Number(data?.banner_position_x??50))+'%');
    banner.style.setProperty('--home-banner-y',(Number(data?.banner_position_y??50))+'%');
    banner.style.setProperty('--home-banner-zoom',String(Math.max(1,Math.min(3,Number(data?.banner_zoom??1)))));
  }
  if(homeAvatar){if(data?.avatar_url){homeAvatar.src=data.avatar_url;homeAvatar.hidden=false;}else{homeAvatar.removeAttribute('src');homeAvatar.hidden=true;}}
  if(homeAvatarFallback) homeAvatarFallback.hidden=!!data?.avatar_url;
  if(homeName) homeName.textContent=data?.display_name||data?.username||'Your profile';
  if(homeUsername) homeUsername.textContent=data?.username?'@'+data.username:'';
  if(homeBio){homeBio.textContent=data?.bio||'';homeBio.hidden=!data?.bio;}
}
const DESKTOP_BACKDROP_KEY='mugenate-desktop-backdrop-v1';
const DESKTOP_BACKDROP_DEFAULTS={style:'infinity-glow',intensity:'balanced',motion:'off',follow_theme:true};
function sanitizeDesktopBackdrop(value={}){
  const input=value&&typeof value==='object'?value:{};
  return {
    style:['infinity-glow','midnight-texture','infinite-flow','starlight','geometric','aurora'].includes(input.style)?input.style:'infinity-glow',
    intensity:['subtle','balanced','vibrant'].includes(input.intensity)?input.intensity:'balanced',
    motion:input.motion==='gentle'?'gentle':'off',
    follow_theme:input.follow_theme!==false
  };
}
function applyDesktopBackdrop(value={}){
  const settings=sanitizeDesktopBackdrop(value),root=document.documentElement;
  root.dataset.hubBackdrop=settings.style;
  root.dataset.hubBackdropIntensity=settings.intensity;
  root.dataset.hubBackdropMotion=settings.motion;
  root.dataset.hubBackdropTheme=settings.follow_theme?'theme':'fixed';
  return settings;
}
function readDesktopBackdropLocal(){
  try{return sanitizeDesktopBackdrop(JSON.parse(localStorage.getItem(DESKTOP_BACKDROP_KEY)||'null')||{});}
  catch{return {...DESKTOP_BACKDROP_DEFAULTS};}
}
function syncDesktopBackdropPreview(value={}){
  const settings=sanitizeDesktopBackdrop(value),preview=$('desktopBackdropPreview');
  if(!preview)return;
  preview.dataset.style=settings.style;
  preview.dataset.intensity=settings.intensity;
  preview.dataset.theme=settings.follow_theme?'theme':'fixed';
}
function setDesktopBackdropControls(value={}){
  const settings=sanitizeDesktopBackdrop(value);
  const style=$('desktopBackdropStyle'),intensity=$('desktopBackdropIntensity'),motion=$('desktopBackdropMotion'),follow=$('desktopBackdropFollowTheme');
  if(style)style.value=settings.style;if(intensity)intensity.value=settings.intensity;if(motion)motion.value=settings.motion;if(follow)follow.checked=settings.follow_theme;
  applyDesktopBackdrop(settings);
  syncDesktopBackdropPreview(settings);
}
function readDesktopBackdropControls(){
  return sanitizeDesktopBackdrop({style:$('desktopBackdropStyle')?.value,intensity:$('desktopBackdropIntensity')?.value,motion:$('desktopBackdropMotion')?.value,follow_theme:$('desktopBackdropFollowTheme')?.checked});
}
async function loadDesktopBackdropPreference(saved){
  let value=saved;
  if(!cloudUser)value=readDesktopBackdropLocal();
  setDesktopBackdropControls(value||DESKTOP_BACKDROP_DEFAULTS);
  const status=$('desktopBackdropStatus');
  if(status)status.textContent=cloudUser?'Your desktop backdrop preference is synced to your account.':'Your desktop backdrop is saved on this device until you sign in.';
}
function previewDesktopBackdrop(){
  const settings=readDesktopBackdropControls();
  applyDesktopBackdrop(settings);
  syncDesktopBackdropPreview(settings);
  const status=$('desktopBackdropStatus');if(status)status.textContent='Previewing desktop backdrop — save to keep it.';
}
async function saveDesktopBackdrop(){
  const settings=readDesktopBackdropControls(),button=$('saveDesktopBackdropBtn'),status=$('desktopBackdropStatus');
  if(button)button.disabled=true;if(status)status.textContent='Saving desktop backdrop…';
  try{
    if(cloudUser){
      const {data,error}=await cloud.from('profiles').update({desktop_backdrop_preferences:settings}).eq('id',cloudUser.id).select('desktop_backdrop_preferences').single();
      if(error)throw error;
      currentProfile={...currentProfile,...data};
      if(status)status.textContent='Desktop backdrop saved and synced to your account.';
    }else{
      localStorage.setItem(DESKTOP_BACKDROP_KEY,JSON.stringify(settings));
      if(status)status.textContent='Desktop backdrop saved on this device.';
    }
    applyDesktopBackdrop(settings);
  }catch(error){if(status)status.textContent='Could not save desktop backdrop: '+error.message;}
  finally{if(button)button.disabled=false;}
}
function resetDesktopBackdrop(){
  setDesktopBackdropControls(DESKTOP_BACKDROP_DEFAULTS);
  const status=$('desktopBackdropStatus');if(status)status.textContent='MUGENATE default preview — save to apply it permanently.';
}
document.querySelectorAll('#desktopBackdropStyle,#desktopBackdropIntensity,#desktopBackdropMotion,#desktopBackdropFollowTheme').forEach(control=>control?.addEventListener('change',previewDesktopBackdrop));
$('saveDesktopBackdropBtn')?.addEventListener('click',saveDesktopBackdrop);
$('resetDesktopBackdropBtn')?.addEventListener('click',resetDesktopBackdrop);
applyDesktopBackdrop(readDesktopBackdropLocal());
function readProfileThemeSettings(){
  const read=name=>document.querySelector('input[name="'+name+'"]:checked')?.value||'';
  return sanitizeHubThemeSettings({background:read('profileBackground'),panel:read('profilePanel'),accent:read('profileAccent')});
}
function readSettingsThemeSettings(){
  const read=name=>document.querySelector('input[name="'+name+'"]:checked')?.value||'';
  return sanitizeHubThemeSettings({background:read('settingsBackground'),panel:read('settingsPanel'),accent:read('settingsAccent')});
}
function setThemeControls(prefix,theme,settings){
  const names={theme:prefix+'Theme',background:prefix+'Background',panel:prefix+'Panel',accent:prefix+'Accent'};
  document.querySelectorAll('input[name="'+names.theme+'"]').forEach(input=>input.checked=input.value===(theme||'midnight'));
  const safe=sanitizeHubThemeSettings(settings);
  for(const key of ['background','panel','accent'])document.querySelectorAll('input[name="'+names[key]+'"]').forEach(input=>input.checked=input.value===safe[key]);
  const controls=$(prefix==='profile'?'profileThemeCustomControls':'settingsThemeCustomControls');
  if(controls)controls.hidden=(theme||'midnight')!=='custom';
}
function previewSettingsTheme(){
  const theme=document.querySelector('input[name="settingsTheme"]:checked')?.value||'midnight';
  const settings=readSettingsThemeSettings();
  $('settingsThemeCustomControls').hidden=theme!=='custom';
  applyHubTheme(theme,settings);
  renderProfileThemePreview(theme,settings,'settingsThemePreview');
  const status=$('settingsThemeStatus');if(status)status.textContent='Previewing changes — save to keep them.';
}
function restoreSettingsTheme(){
  const saved=cloudUser
    ?{theme_key:currentProfile?.theme_key||'midnight',theme_settings:sanitizeHubThemeSettings(currentProfile?.theme_settings)}
    :readSavedGuestTheme();
  setThemeControls('settings',saved.theme_key,saved.theme_settings);applyHubTheme(saved.theme_key,saved.theme_settings);renderProfileThemePreview(saved.theme_key,saved.theme_settings,'settingsThemePreview');
  const status=$('settingsThemeStatus');if(status)status.textContent=cloudUser?'Your saved appearance is restored.':'Your device appearance is restored.';
}
window.loadSettingsTheme=async function loadSettingsTheme(){
  if(!cloudUser){
    const saved=readSavedGuestTheme();
    await loadDesktopBackdropPreference(readDesktopBackdropLocal());
    setThemeControls('settings',saved.theme_key,saved.theme_settings);
    applyHubTheme(saved.theme_key,saved.theme_settings);
    renderProfileThemePreview(saved.theme_key,saved.theme_settings,'settingsThemePreview');
    const status=$('settingsThemeStatus');if(status)status.textContent='Your appearance is saved on this device.';
    const loading=getLoadingPersonality();const choice=document.querySelector('input[name="loadingPersonality"][value="'+loading+'"]');if(choice)choice.checked=true;
    return;
  }
  const {data,error}=await cloud.from('profiles').select('theme_key,theme_settings,desktop_backdrop_preferences').eq('id',cloudUser.id).single();
  if(error)throw error;
  currentProfile={...currentProfile,...data};await loadDesktopBackdropPreference(data.desktop_backdrop_preferences);setThemeControls('settings',data.theme_key||'midnight',data.theme_settings);
  const loading=getLoadingPersonality();const choice=document.querySelector('input[name="loadingPersonality"][value="'+loading+'"]');if(choice)choice.checked=true;
  renderProfileThemePreview(data.theme_key||'midnight',data.theme_settings,'settingsThemePreview');
  const status=$('settingsThemeStatus');if(status)status.textContent='Your saved appearance is up to date.';
};
async function saveSettingsTheme(){
  const theme_key=document.querySelector('input[name="settingsTheme"]:checked')?.value||'midnight',theme_settings=readSettingsThemeSettings();
  const button=$('saveSettingsThemeBtn'),status=$('settingsThemeStatus');button.disabled=true;if(status)status.textContent='Saving appearance…';
  if(!cloudUser){
    try{
      const saved=saveGuestTheme(theme_key,theme_settings);
      applyHubTheme(saved.theme_key,saved.theme_settings);
      setThemeControls('profile',saved.theme_key,saved.theme_settings);
      renderProfileThemePreview(saved.theme_key,saved.theme_settings,'settingsThemePreview');
      if(status)status.textContent='Appearance saved on this device.';
    }catch(error){if(status)status.textContent='Could not save appearance: '+error.message;}
    finally{button.disabled=false;}
    return;
  }
  try{
    const {data,error}=await cloud.from('profiles').update({theme_key,theme_settings}).eq('id',cloudUser.id).select('theme_key,theme_settings').single();
    if(error)throw error;
    currentProfile={...currentProfile,...data};applyHubTheme(data.theme_key,data.theme_settings);
    setThemeControls('profile',data.theme_key,data.theme_settings);
    renderProfileThemePreview(data.theme_key,data.theme_settings,'profileThemePreview');renderProfileThemePreview(data.theme_key,data.theme_settings,'settingsThemePreview');
    if(status)status.textContent='Appearance saved successfully.';
  }catch(error){if(status)status.textContent='Could not save appearance: '+error.message;}
  finally{button.disabled=false;}
}
function renderProfileThemePreview(theme,settings,previewId='profileThemePreview'){
  const preview=$(previewId);if(!preview)return;
  const safe=sanitizeHubThemeSettings(settings);
  const bg=theme==='custom'?HUB_THEME_PALETTES.backgrounds[safe.background]:null;
  const panels=theme==='custom'?HUB_THEME_PALETTES.panels[safe.panel]:null;
  const accent=theme==='custom'?HUB_THEME_PALETTES.accents[safe.accent]:null;
  preview.className='profile-theme-preview';
  preview.style.setProperty('--preview-bg',bg?.bg||'var(--bg)');
  preview.style.setProperty('--preview-panel',panels?.panel||'var(--panel)');
  preview.style.setProperty('--preview-panel2',panels?.panel2||'var(--panel2)');
  preview.style.setProperty('--preview-accent',accent?.accent||'var(--hub-accent)');
  preview.style.setProperty('--preview-line',panels?.line||'var(--line)');
}
function previewSelectedProfileTheme(){
  const theme=document.querySelector('input[name="profileTheme"]:checked')?.value||'midnight';
  const settings=readProfileThemeSettings();
  $('profileThemeCustomControls').hidden=theme!=='custom';
  applyHubTheme(theme,settings);renderProfileThemePreview(theme,settings);
}
document.querySelectorAll('input[name="profileTheme"],input[name="profileBackground"],input[name="profilePanel"],input[name="profileAccent"]').forEach(input=>input.addEventListener('change',previewSelectedProfileTheme));
document.querySelectorAll('input[name="settingsTheme"],input[name="settingsBackground"],input[name="settingsPanel"],input[name="settingsAccent"]').forEach(input=>input.addEventListener('change',previewSettingsTheme));
document.querySelectorAll('input[name="loadingPersonality"]').forEach(input=>input.addEventListener('change',()=>{const value=setLoadingPersonality(input.value);const status=$('loadingPersonalityStatus');if(status)status.textContent=({immersive:'Immersive loading is selected.',minimal:'Minimal loading is selected.',reduced:'Reduced-motion loading is selected.'})[value];}));
$('resetSettingsThemeBtn')?.addEventListener('click',restoreSettingsTheme);
$('saveSettingsThemeBtn')?.addEventListener('click',saveSettingsTheme);
$('resetProfileThemeBtn')?.addEventListener('click',()=>{
  document.querySelector('input[name="profileTheme"][value="midnight"]').checked=true;
  [['profileBackground','midnight'],['profilePanel','purple'],['profileAccent','purple']].forEach(([name,value])=>{const input=document.querySelector('input[name="'+name+'"][value="'+value+'"]');if(input)input.checked=true;});
  previewSelectedProfileTheme();
});
async function loadMyProfile() {
  if(!cloudUser) return;
  profileStatus('Loading profile…');
  const {data,error}=await cloud.from('profiles').select('username,display_name,bio,avatar_url,banner_url,banner_position_x,banner_position_y,banner_zoom,featured_anime,collection_sections,is_public,collection_public,theme_key,theme_settings,desktop_backdrop_preferences,onboarding_completed,discovery_genres').eq('id',cloudUser.id).maybeSingle();
  if(error) throw error;
  if(!data) throw new Error('Profile record not found. Please contact support.');
  const [{data:founderRecord,error:founderError},{data:founderTestRecord,error:founderTestError}]=await Promise.all([
    cloud.from('mugenate_founding_members').select('slot,awarded_at').eq('user_id',cloudUser.id).maybeSingle(),
    cloud.from('mugenate_founding_member_test_access').select('awarded_at').eq('user_id',cloudUser.id).maybeSingle()
  ]);
  if(founderError) throw founderError;
  if(founderTestError) throw founderTestError;
  data.founding_member=!!founderRecord||!!founderTestRecord;
  data.founding_member_test=!!founderTestRecord&&!founderRecord;
  data.founding_member_slot=founderRecord?.slot??null;
  data.founding_member_since=founderRecord?.awarded_at??founderTestRecord?.awarded_at??null;
  currentProfile=data;
  const founderThemeChoice=$('founderThemeChoice');
  if(founderThemeChoice) founderThemeChoice.hidden=!data.founding_member;
  applyDesktopBackdrop(data.desktop_backdrop_preferences);
  // Saved onboarding genres are preferences, not an active Discover filter.
  // Keep the genre selector on All until the user deliberately chooses one.
  applyHubTheme(data.theme_key,data.theme_settings);
  updateSignedInProfile(data);
  selectedProfileAvatar=null;
  profileAvatarPositionX=50;profileAvatarPositionY=50;profileAvatarZoom=1.15;profileAvatarCropChanged=false;
  $('profileUsername').value=data.username||'';
  $('profileDisplayName').value=data.display_name||'';
  $('profileBio').value=data.bio||'';
  document.querySelectorAll('input[name="profileTheme"]').forEach(input=>input.checked=input.value===(data.theme_key||'midnight'));
  const savedThemeSettings=sanitizeHubThemeSettings(data.theme_settings);
  setThemeControls('settings',data.theme_key||'midnight',savedThemeSettings);
  renderProfileThemePreview(data.theme_key||'midnight',savedThemeSettings,'settingsThemePreview');
  document.querySelectorAll('input[name="profileBackground"]').forEach(input=>input.checked=input.value===savedThemeSettings.background);
  document.querySelectorAll('input[name="profilePanel"]').forEach(input=>input.checked=input.value===savedThemeSettings.panel);
  document.querySelectorAll('input[name="profileAccent"]').forEach(input=>input.checked=input.value===savedThemeSettings.accent);
  $('profileThemeCustomControls').hidden=data.theme_key!=='custom';
  renderProfileThemePreview(data.theme_key||'midnight',savedThemeSettings);
  $('profileAvatarFile').value='';
  const avatarEditorReady=await loadExistingProfileAvatarForCrop(data.avatar_url||'');
  selectedProfileBanner=null;clearProfileBanner=false;$('profileBannerFile').value='';
  profileBannerPositionX=Number(data.banner_position_x??50);profileBannerPositionY=Number(data.banner_position_y??50);profileBannerZoom=Number(data.banner_zoom??1);showProfileBanner(data.banner_url||'');
  $('profilePublic').checked=!!data.is_public;
  await loadFeaturedAnimeChoices(data.featured_anime||[]);
  renderProfileSectionChoices(data.collection_sections||['all']);
  $('collectionPublic').checked=!!data.collection_public;
  $('collectionPublic').disabled=!data.is_public;
  const share=$('profileShare');
  share.hidden=!data.is_public;
  $('profileShareUrl').textContent=location.origin+location.pathname+'?profile='+encodeURIComponent(data.username);
  profileStatus(avatarEditorReady?'Profile loaded.':'Profile loaded. Choose a new picture to use the crop editor.');
}
async function saveDiscoveryOnboarding(genres){
  if(!cloudUser)throw new Error('Sign in to save your discovery preferences.');
  const safeGenres=[...new Set((genres||[]).map(Number).filter(id=>[10759,35,18,10765,9648,10751,10762,10749,80,10766,10768,37].includes(id)))];
  const {data,error}=await cloud.from('profiles').update({onboarding_completed:true,discovery_genres:safeGenres}).eq('id',cloudUser.id).select('onboarding_completed,discovery_genres').single();
  if(error)throw error;
  currentProfile={...currentProfile,...data};
  return safeGenres;
}
async function maybeShowDiscoveryOnboarding(){
  if(!cloudUser||workspace!=='live'||!currentProfile||currentProfile.onboarding_completed)return;
  if(document.getElementById('discoveryOnboarding'))return;
  const overlay=document.createElement('div');
  overlay.id='discoveryOnboarding';
  overlay.className='discovery-onboarding-backdrop';
  overlay.innerHTML=`
    <section class="discovery-onboarding" role="dialog" aria-modal="true" aria-labelledby="discoveryOnboardingTitle">
      <div class="eyebrow"><span class="eyebrow-line"></span> WELCOME TO MUGENATE</div>
      <h2 id="discoveryOnboardingTitle">Your next anime adventure starts here.</h2>
      <p class="discovery-onboarding-intro">You can jump straight in, or tell us what you enjoy and we'll help you find something to watch.</p>
      <div class="discovery-onboarding-choices">
        <button type="button" class="discovery-onboarding-choice" id="onboardingSkip">
          <span class="onboarding-choice-icon">✦</span><strong>I know what I like</strong><small>Take me straight to my MUGENATE. I’ll explore in my own time.</small><span class="onboarding-choice-action">Enter MUGENATE →</span>
        </button>
        <button type="button" class="discovery-onboarding-choice" id="onboardingPersonalise">
          <span class="onboarding-choice-icon">⌕</span><strong>Help me discover anime</strong><small>Choose a few genres and get a hand-picked starting point.</small><span class="onboarding-choice-action">Find recommendations →</span>
        </button>
      </div>
      <div class="discovery-onboarding-genres" id="onboardingGenres" hidden>
        <h3>What kind of anime do you enjoy?</h3><p>Choose as many as you like. You can change these filters whenever you explore.</p>
        <div class="onboarding-genre-grid">
          <label><input type="checkbox" value="10759"><span>Action & Adventure</span></label>
          <label><input type="checkbox" value="10749"><span>Romance</span></label>
          <label><input type="checkbox" value="35"><span>Comedy</span></label>
          <label><input type="checkbox" value="18"><span>Drama</span></label>
          <label><input type="checkbox" value="10765"><span>Fantasy & Sci-Fi</span></label>
          <label><input type="checkbox" value="9648"><span>Mystery</span></label>
          <label><input type="checkbox" value="80"><span>Crime</span></label>
          <label><input type="checkbox" value="10766"><span>Soap / Melodrama</span></label>
          <label><input type="checkbox" value="10768"><span>War & Politics</span></label>
          <label><input type="checkbox" value="37"><span>Western</span></label>
          <label><input type="checkbox" value="10751"><span>Family</span></label>
          <label><input type="checkbox" value="10762"><span>Kids</span></label>
        </div>
        <div class="onboarding-genre-actions"><button type="button" class="subtle-button" id="onboardingBack">Back</button><button type="button" class="primary-button" id="onboardingShowRecommendations">Show my recommendations →</button></div>
      </div>
      <p class="discovery-onboarding-status" id="onboardingStatus" role="status"></p>
    </section>`;
  document.body.append(overlay);
  const close=()=>overlay.remove();
  $('onboardingSkip').addEventListener('click',async()=>{
    $('onboardingSkip').disabled=true;
    try{await saveDiscoveryOnboarding([]);close();}
    catch(error){$('onboardingStatus').textContent='Could not save your choice. Please try again.';$('onboardingSkip').disabled=false;console.error('MUGENATE onboarding:',error);}
  });
  $('onboardingPersonalise').addEventListener('click',()=>{$('onboardingGenres').hidden=false;$('onboardingPersonalise').closest('.discovery-onboarding-choices').hidden=true;});
  $('onboardingBack').addEventListener('click',()=>{$('onboardingGenres').hidden=true;overlay.querySelector('.discovery-onboarding-choices').hidden=false;});
  $('onboardingShowRecommendations').addEventListener('click',async()=>{
    const button=$('onboardingShowRecommendations');
    const genres=[...overlay.querySelectorAll('.onboarding-genre-grid input:checked')].map(input=>Number(input.value));
    button.disabled=true;button.textContent='Preparing your recommendations…';
    try{
      const saved=await saveDiscoveryOnboarding(genres);
      $('discoverSearch').value='';
      $('discoverGenre').value=saved.length?String(saved[0]):'';
      $('discoverYear').value='';
      $('discoverSort').value='vote_average.desc';
      $('discoverResultsTitle').textContent='Highly rated anime to get you started';
      close();view('discover');
    }catch(error){$('onboardingStatus').textContent='Could not save your preferences. Please try again.';button.disabled=false;button.textContent='Show my recommendations →';console.error('MUGENATE onboarding:',error);}
  });
}
async function openProfileEditor(focusAppearance=false,location='account'){
  const editor=$('profileEditor');
  if(!editor)return;
  // The editor must live inside the currently visible surface. Keeping it
  // inside the account/auth panel makes it invisible when opened from Settings.
  if(location==='settings'){
    const profileSection=document.querySelector('[data-settings-section="profile"]');
    if(profileSection&&editor.parentElement!==profileSection)profileSection.append(editor);
  }else{
    const signedIn=$('authSignedIn');
    if(signedIn&&editor.parentElement!==signedIn.parentElement)signedIn.insertAdjacentElement('afterend',editor);
  }
  editor.hidden=false;
  try{
    await loadMyProfile();
    const destination=focusAppearance?editor.querySelector('.profile-theme-field'):editor;
    requestAnimationFrame(()=>destination?.scrollIntoView({behavior:'smooth',block:focusAppearance?'center':'start'}));
  }catch(e){profileStatus('Could not load profile: '+e.message);}
}
$('openProfileBtn').addEventListener('click',()=>openProfileEditor(false,'account'));
document.querySelectorAll('[data-open-profile-editor]').forEach(button=>{
  button.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    openProfileEditor(false,'settings');
  });
});
$('closeProfileBtn').addEventListener('click',()=>{$('profileEditor').hidden=true;if(currentProfile)applyHubTheme(currentProfile.theme_key,currentProfile.theme_settings);});
$('profilePublic').addEventListener('change',()=>{$('collectionPublic').disabled=!$('profilePublic').checked;if(!$('profilePublic').checked)$('collectionPublic').checked=false;});
$('profileAvatarFile').addEventListener('change',e=>{
  const file=e.target.files?.[0]||null;
  selectedProfileAvatar=null;
  if(profileAvatarPreviewUrl){URL.revokeObjectURL(profileAvatarPreviewUrl);profileAvatarPreviewUrl=null;}
  if(!file){loadExistingProfileAvatarForCrop(currentProfile?.avatar_url||'');return;}
  if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){e.target.value='';profileStatus('Choose a JPG, PNG, WEBP or GIF image.');return;}
  if(file.size>5*1024*1024){e.target.value='';profileStatus('That image is too large. The maximum size is 5 MB.');return;}
  selectedProfileAvatar=file;
  profileAvatarPositionX=50;profileAvatarPositionY=50;profileAvatarZoom=1.15;profileAvatarCropChanged=true;
  profileAvatarPreviewUrl=URL.createObjectURL(file);
  showProfileAvatar(profileAvatarPreviewUrl,true);
  profileStatus('Adjust your picture in the preview, then save your profile.');
});
$('profileUsername').addEventListener('input',()=>{
  const value=$('profileUsername').value.trim().toLowerCase();
  if(!/^[a-z0-9][a-z0-9_-]{2,19}$/.test(value))return;
  if(currentProfile&&value===currentProfile.username){profileStatus('This is your current username.');return;}
  profileStatus('Username will be checked when you save.');
});
$('profileForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!cloudUser)return;
  const username=$('profileUsername').value.trim().toLowerCase();
  const display_name=$('profileDisplayName').value.trim();
  const bio=$('profileBio').value.trim();
  const theme_key=document.querySelector('input[name="profileTheme"]:checked')?.value||'midnight';
  const theme_settings=readProfileThemeSettings();
  const featured_anime=[...$('profileFeaturedChoices').querySelectorAll('input:checked')].map(input=>input.value).slice(0,3);
  const collection_sections=getProfileSectionOrder();
  const is_public=$('profilePublic').checked;
  const collection_public=is_public&&$('collectionPublic').checked;
  if(!/^[a-z0-9][a-z0-9_-]{2,19}$/.test(username)){profileStatus('Username must be 3–20 characters and use letters, numbers, hyphens or underscores.');return;}
  $('saveProfileBtn').disabled=true;profileStatus('Checking username…');
  try{
    const {data:available,error:availabilityError}=await cloud.rpc('is_profile_username_available',{p_username:username});
    if(availabilityError)throw availabilityError;
    if(!available){profileStatus('That username is already taken. Please choose another.');$('profileUsername').focus();return;}
    let avatar_url=currentProfile?.avatar_url||'';
    if(selectedProfileAvatar&&profileAvatarCropChanged){
      profileStatus('Preparing your profile picture…');
      const croppedAvatar=await createCroppedProfileAvatar(selectedProfileAvatar);
      const extension=croppedAvatar.type==='image/png'?'png':croppedAvatar.type==='image/webp'?'webp':'jpg';
      const filePath=cloudUser.id+'/avatar-'+Date.now()+'.'+extension;
      const {error:uploadError}=await cloud.storage.from('avatars').upload(filePath,croppedAvatar,{contentType:croppedAvatar.type,upsert:false,cacheControl:'3600'});
      if(uploadError)throw uploadError;
      const {data:publicUrl}=cloud.storage.from('avatars').getPublicUrl(filePath);
      avatar_url=publicUrl.publicUrl;
    }
    let banner_url=currentProfile?.banner_url||'';
    if(selectedProfileBanner){
      profileStatus('Uploading profile banner…');
      const extension=({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif' })[selectedProfileBanner.type];
      const filePath=cloudUser.id+'/banner-'+Date.now()+'.'+extension;
      const {error:bannerUploadError}=await cloud.storage.from('avatars').upload(filePath,selectedProfileBanner,{contentType:selectedProfileBanner.type,upsert:false,cacheControl:'3600'});
      if(bannerUploadError)throw bannerUploadError;
      banner_url=cloud.storage.from('avatars').getPublicUrl(filePath).data.publicUrl;
    }else if(clearProfileBanner){banner_url='';}
    profileStatus('Saving profile…');
    const {data,error}=await cloud.from('profiles').update({username,display_name,bio,avatar_url,banner_url,banner_position_x:Math.round(profileBannerPositionX),banner_position_y:Math.round(profileBannerPositionY),banner_zoom:profileBannerZoom,featured_anime,collection_sections,is_public,collection_public,theme_key,theme_settings}).eq('id',cloudUser.id).select('username,display_name,bio,avatar_url,banner_url,banner_position_x,banner_position_y,banner_zoom,featured_anime,collection_sections,is_public,collection_public,theme_key,theme_settings').single();
    if(error)throw error;
    currentProfile=data;applyHubTheme(data.theme_key,data.theme_settings);updateSignedInProfile(data);selectedProfileBanner=null;clearProfileBanner=false;profileAvatarCropChanged=false;$('profileAvatarFile').value='';$('profileBannerFile').value='';await loadExistingProfileAvatarForCrop(data.avatar_url||'');showProfileBanner(data.banner_url||'');
    const share=$('profileShare');share.hidden=!data.is_public;
    $('profileShareUrl').textContent=location.origin+location.pathname+'?profile='+encodeURIComponent(data.username);
    profileStatus('Profile saved successfully.');
  }catch(error){
    profileStatus(error.code==='23505'?'That username is already taken. Please choose another.':error.message?.includes('is_profile_username_available')?'Username checking is not set up yet. Please run the latest profile SQL update.':'Could not save profile: '+error.message);
  }finally{$('saveProfileBtn').disabled=false;}
});
async function copyPublicProfileLink(){
  const value=$('profileShareUrl').textContent.trim();
  if(!value){profileStatus('Save a public username before sharing your profile.');return false;}
  try{
    if(navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else {
      const field=document.createElement('textarea');
      field.value=value;field.setAttribute('readonly','');field.style.position='fixed';field.style.opacity='0';
      document.body.appendChild(field);field.select();
      const copied=document.execCommand('copy');field.remove();
      if(!copied)throw new Error('Clipboard unavailable');
    }
    $('profileShareStatus').textContent='Link copied — ready to share.';
    profileStatus('Profile link copied.');
    return true;
  }catch{
    $('profileShareStatus').textContent='Copy is unavailable here. Select the link above and copy it manually.';
    profileStatus('Copy unavailable. Select and copy the profile link above.');
    return false;
  }
}
$('copyProfileLinkBtn').addEventListener('click',copyPublicProfileLink);
$('shareProfileBtn').addEventListener('click',async()=>{
  const url=$('profileShareUrl').textContent.trim();
  if(!url){profileStatus('Save a public username before sharing your profile.');return;}
  const title=(currentProfile?.display_name||currentProfile?.username||'My')+' on MUGENATE';
  const shareData={title,text:'Check out my anime profile on MUGENATE.',url};
  $('profileShareStatus').textContent='';
  if(typeof navigator.share==='function'){
    try{await navigator.share(shareData);$('profileShareStatus').textContent='Share sheet opened.';}
    catch(error){if(error?.name!=='AbortError'){$('profileShareStatus').textContent='Sharing was unavailable. You can copy your profile link instead.';}}
  }else{
    await copyPublicProfileLink();
  }
});
async function searchTmdb(query) {
  const clean = String(query || '').trim();
  if (clean.length < 2) { $('catalogueSearchStatus').textContent = 'Enter at least 2 characters.'; return; }
  $('catalogueSearchBtn').disabled = true;
  $('catalogueSearchStatus').textContent = 'Searching the TMDB catalogue…';
  $('catalogueResults').replaceChildren();
  try {
    const searchTerms = artworkSearchTerms({title:clean});
    const combined = new Map();
    for (const term of searchTerms) {
      const { data, error } = await cloud.functions.invoke('tmdb-search', { body: { query: term } });
      if (error) throw error;
      (data?.results || []).forEach(item => combined.set(String(item.media_type)+':'+String(item.id), item));
    }
    const results = [...combined.values()].filter(item =>
      (Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) ||
      item.original_language === 'ja' || (Array.isArray(item.origin_country) && item.origin_country.includes('JP'))
    ).sort((a,b)=>scoreArtworkMatch({title:clean},b)-scoreArtworkMatch({title:clean},a));
    if (!results.length) {
      $('catalogueSearchStatus').textContent = 'No animation matches found. Try an alternate or English title.';
      return;
    }
    $('catalogueSearchStatus').textContent = results.length + ' animation results · choose the correct title and artwork';
    results.forEach(item => {
      const card = document.createElement('article');
      card.className = 'catalogue-result';
      const poster = document.createElement('img');
      poster.alt = '';
      poster.loading = 'lazy';
      poster.src = item.poster_path ? 'https://image.tmdb.org/t/p/w185' + item.poster_path : '';
      if (!item.poster_path) poster.className = 'catalogue-no-poster';
      const info = document.createElement('div');
      info.className = 'catalogue-result-info';
      const title = document.createElement('strong');
      title.textContent = item.title || 'Untitled';
      const meta = document.createElement('small');
      meta.textContent = (item.media_type === 'movie' ? 'Movie' : 'Series') + (item.release_date ? ' · ' + item.release_date.slice(0,4) : '') + (item.vote_average ? ' · ★ ' + item.vote_average.toFixed(1) : '');
      const overview = document.createElement('p');
      overview.textContent = item.overview || 'No synopsis available.';
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'mini-button';
      choose.textContent = 'Use this artwork';
      choose.addEventListener('click', () => {
        selectedCatalogueItem = {
          provider:'tmdb', providerId:String(item.id), mediaType:item.media_type, title:item.title || clean,
          originalTitle:item.original_title || '', overview:item.overview || '',
          poster_path:item.poster_path || null, backdrop_path:item.backdrop_path || null,
          release_date:item.release_date || '', genre_ids:item.genre_ids || [],
          vote_average:item.vote_average ?? null, aliases:[]
        };
        $('animeTitle').value = item.title || clean;
        $('animePoster').value = item.poster_path ? 'https://image.tmdb.org/t/p/w500' + item.poster_path : '';
        $('catalogueSearchStatus').textContent = 'Artwork selected: ' + (item.title || clean) + ' · save the anime to keep it';
        $('catalogueResults').replaceChildren();
      });
      info.append(title, meta, overview, choose);
      card.append(poster, info);
      $('catalogueResults').append(card);
    });
  } catch (error) {
    console.error('MUGENATE TMDB search:', error);
    $('catalogueSearchStatus').textContent = 'Search failed: ' + (error.message || 'Please try again.');
  } finally {
    $('catalogueSearchBtn').disabled = false;
  }
}

$('catalogueSearchBtn').addEventListener('click', () => searchTmdb($('animeTitle').value));
$('animeTitle').addEventListener('input', () => {
  if (selectedCatalogueItem && titleKey($('animeTitle').value) !== titleKey(selectedCatalogueItem.title || '')) selectedCatalogueItem = null;
});
$('findArtworkBtn').addEventListener('click', async () => {
  if (!cloudUser) { toast('Sign in to enrich your collection.'); return; }
  const missing = anime.filter(item => !item.poster || failedArtworkIds.has(String(item.id))).slice(0, 40);
  if (!missing.length) { setSyncStatus('All anime already have artwork', 'ok'); toast('Every anime currently has artwork.'); return; }
  const button = $('findArtworkBtn');
  button.disabled = true;
  let updated = 0;
  let checked = 0;
  setSyncStatus('Starting artwork search · ' + missing.length + ' anime', 'busy');
  try {
    for (const entry of missing) {
      setSyncStatus('Finding artwork · checking ' + (checked + 1) + ' of ' + missing.length, 'busy');
      const combined = new Map();
      for (const term of artworkSearchTerms(entry)) {
        const { data, error } = await cloud.functions.invoke('tmdb-search', { body: { query: term } });
        if (error) throw error;
        (data?.results || []).forEach(item => combined.set(String(item.media_type)+':'+String(item.id), item));
      }
      const results = [...combined.values()].filter(item =>
        (Array.isArray(item.genre_ids) && item.genre_ids.includes(16)) ||
        item.original_language === 'ja' || (Array.isArray(item.origin_country) && item.origin_country.includes('JP'))
      );
      const match = results.map(item=>({item,score:scoreArtworkMatch(entry,item)}))
        .filter(result=>result.score>=90)
        .sort((a,b)=>b.score-a.score)[0]?.item || null;
      if (match?.poster_path) {
        entry.poster = 'https://image.tmdb.org/t/p/w500' + match.poster_path;
        failedArtworkIds.delete(String(entry.id));
        entry.catalogue = {provider:'tmdb',providerId:String(match.id),mediaType:match.media_type,originalTitle:match.original_title||'',overview:match.overview||'',poster_path:match.poster_path,backdrop_path:match.backdrop_path||null,release_date:match.release_date||'',genre_ids:match.genre_ids||[],vote_average:match.vote_average??null,aliases:[]};
        updated++;
      }
      checked++;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (updated) persist();
    const summary = 'Artwork search complete · ' + updated + ' added · ' + checked + ' checked';
    setSyncStatus(summary, 'ok');
    toast('Artwork added to ' + updated + ' of ' + checked + ' anime.');
  } catch (error) {
    console.error('MUGENATE artwork enrichment:', error);
    setSyncStatus('Artwork search stopped · ' + (error.message || 'Please try again'), 'error');
    toast('Artwork search stopped: ' + (error.message || 'Please try again.'));
  } finally {
    button.disabled = false;
  }
});
let cloudUser = null;
window.animeHubCurrentUser = null;

cloudPersistHook = () => {
  if (cloudUser && workspace === 'live') {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(syncCollectionToCloud, 500);
  }
};
async function syncCollectionToCloud() {
  if (!cloudUser || workspace !== 'live' || activeCloudUser?.id !== cloudUser.id) return;
  if (cloudDeletionInProgress) { cloudSyncPending = true; return; }
  if (cloudSyncRunning) { cloudSyncPending = true; return; }
  cloudSyncRunning = true;
  setSyncStatus('Syncing your collection…', 'busy');
  try {
    localStorage.setItem(userStorageKey(cloudUser.id), JSON.stringify(anime));
    // Never delete remote rows during a routine sync: a partial local collection
    // must not erase a previously saved cloud collection. Compare first so a normal
    // persist does not rewrite every row (and generate false activity events).
    if (anime.length) {
      const { data: existingRows, error: existingError } = await cloud.from('anime_entries')
        .select('id,data').eq('user_id', cloudUser.id);
      if (existingError) throw existingError;
      const existingById = new Map((existingRows || []).map(row => [String(row.id), stableJson(row.data)]));
      const rows = anime.map(a => ({
        user_id: cloudUser.id,
        id: String(a.id),
        data: a,
        updated_at: new Date().toISOString()
      }));
      const changedRows = rows.filter(row => existingById.get(String(row.id)) !== stableJson(row.data));
      if (changedRows.length) {
        const { error } = await cloud.from('anime_entries').upsert(changedRows, { onConflict: 'user_id,id' });
        if (error) throw error;
      }
    }
    // Read back the saved rows before reporting success.
    const { data: verified, error: verifyError } = await cloud.from('anime_entries')
      .select('id').eq('user_id', cloudUser.id);
    if (verifyError) throw verifyError;
    const verifiedIds = new Set((verified || []).map(row => String(row.id)));
    const missing = anime.filter(a => !verifiedIds.has(String(a.id)));
    if (missing.length) throw new Error('Cloud verification failed for ' + missing.length + ' anime entr' + (missing.length === 1 ? 'y' : 'ies'));
    setSyncStatus('Cloud sync saved and verified (' + anime.length + ' anime)', 'ok');
  } catch (error) {
    console.error('MUGENATE cloud sync:', error);
    setSyncStatus('Sync issue: ' + (error.message || 'Please try again'), 'error');
  } finally {
    cloudSyncRunning = false;
    if (cloudSyncPending) {
      cloudSyncPending = false;
      clearTimeout(cloudSyncTimer);
      cloudSyncTimer = setTimeout(syncCollectionToCloud, 250);
    }
  }
}
async function mergeGuestCollectionIntoAccount(){
  if(!activeCloudUser||workspace!=='live'||guestTransferRunning)return;
  const guest=load(GUEST_KEY,false).map(normalize);
  const guestArchive=loadArchiveStorage(GUEST_ARCHIVE_KEY);
  if(!guest.length&&!guestArchive.length)return;
  const targetUserId=activeCloudUser.id;
  const baseAnime=anime.map(item=>normalize(item));
  const targetAnime=baseAnime.map(item=>normalize(item));
  const targetArchive=archivedAnime.map(item=>normalize(item));
  const additions=[];
  let reconciled=0;
  guestTransferRunning=true;
  const findDuplicateIn=(candidate,items)=>{
    const pid=String(candidate?.catalogue?.providerId||''),provider=String(candidate?.catalogue?.provider||''),type=String(candidate?.catalogue?.mediaType||'');
    if(pid){const match=items.find(existing=>String(existing.catalogue?.providerId||'')===pid&&String(existing.catalogue?.provider||'')===provider&&String(existing.catalogue?.mediaType||'')===type);if(match)return match;}
    const keys=new Set(animeIdentityKeys(candidate));
    return items.find(existing=>{
      const existingPid=String(existing?.catalogue?.providerId||'');
      if(pid&&existingPid)return false;
      return animeIdentityKeys(existing).some(key=>keys.has(key));
    })||null;
  };
  try{
    guest.forEach(item=>{
      const duplicate=findDuplicateIn(item,targetAnime);
      if(duplicate){
        const index=targetAnime.findIndex(existing=>String(existing.id)===String(duplicate.id));
        if(index>=0)targetAnime[index]=mergeAnimeEntries(duplicate,item);
        reconciled++;
      }else{
        targetAnime.push(item);
        additions.push(item);
      }
    });
    if(activeCloudUser?.id!==targetUserId||workspace!=='live')throw new Error('Account changed before transfer could finish.');
    const rows=targetAnime.map(item=>({user_id:targetUserId,id:String(item.id),data:item,updated_at:new Date().toISOString()}));
    if(rows.length){const {error}=await cloudClient.from('anime_entries').upsert(rows,{onConflict:'user_id,id'});if(error)throw error;}
    if(guestArchive.length){
      const archivedRows=guestArchive.map(item=>({user_id:targetUserId,id:String(item.id),data:item,archived_at:item.archivedAt||new Date().toISOString(),updated_at:new Date().toISOString()}));
      const {error}=await cloudClient.from('anime_archive').upsert(archivedRows,{onConflict:'user_id,id'});if(error)throw error;
    }
    const [{data,error:verifyError},{data:verifiedArchive,error:archiveVerifyError}]=await Promise.all([
      cloudClient.from('anime_entries').select('id,data').eq('user_id',targetUserId),
      cloudClient.from('anime_archive').select('id,data').eq('user_id',targetUserId)
    ]);
    if(verifyError)throw verifyError;
    if(archiveVerifyError)throw archiveVerifyError;
    if(activeCloudUser?.id!==targetUserId||workspace!=='live')throw new Error('Account changed during transfer verification.');
    const verifiedRows=new Map((data||[]).map(row=>[String(row.id),row.data]));
    const verifiedArchiveRows=new Map((verifiedArchive||[]).map(row=>[String(row.id),row.data]));
    const missing=[],mismatched=[],missingArchive=[],mismatchedArchive=[];
    targetAnime.forEach(item=>{
      const id=String(item.id);
      if(!verifiedRows.has(id))missing.push(id);
      else if(stableJson(verifiedRows.get(id))!==stableJson(item))mismatched.push(id);
    });
    guestArchive.forEach(item=>{
      const id=String(item.id);
      if(!verifiedArchiveRows.has(id))missingArchive.push(id);
      else if(stableJson(verifiedArchiveRows.get(id))!==stableJson(item))mismatchedArchive.push(id);
    });
    if(missing.length||mismatched.length||missingArchive.length||mismatchedArchive.length){
      throw new Error('Cloud verification failed (library: '+missing.length+' missing / '+mismatched.length+' mismatched; archive: '+missingArchive.length+' missing / '+mismatchedArchive.length+' mismatched)');
    }
    const nextArchive=[...targetArchive.filter(item=>!guestArchive.some(g=>String(g.id)===String(item.id))),...guestArchive.filter(item=>!targetAnime.some(active=>String(active.id)===String(item.id)))];
    // Stage both local account caches before consuming guest data. If storage is
    // unavailable, the original guest keys remain available for another attempt.
    localStorage.setItem(userStorageKey(targetUserId),JSON.stringify(targetAnime));
    localStorage.setItem(userArchiveStorageKey(targetUserId),JSON.stringify(nextArchive));
    if(activeCloudUser?.id!==targetUserId||workspace!=='live')throw new Error('Account changed before the transfer could be committed locally.');
    anime=targetAnime;
    archivedAnime=nextArchive;
    localStorage.removeItem(GUEST_KEY);
    localStorage.removeItem(GUEST_ARCHIVE_KEY);
    render();
    setSyncStatus('Guest collection transferred and verified ('+additions.length+' new, '+reconciled+' reconciled)','ok');
  }catch(error){
    // Keep the in-memory account library untouched on failure. Guest source data
    // is deliberately retained until cloud and local verification both succeed.
    if(activeCloudUser?.id===targetUserId&&workspace==='live')anime=baseAnime;
    console.error('MUGENATE guest collection transfer:',error);
    setSyncStatus('Your guest collection is still saved on this device. Transfer failed: '+(error.message||'Please try again'),'error');
  }finally{
    guestTransferRunning=false;
  }
}
async function loadCloudCollection(user) {
  if (workspace !== 'live') return;
  setSyncStatus('Checking your cloud collection…', 'busy');
  setLibraryLoading(true);
  let collectionResponse;
  try{collectionResponse=await Promise.all([cloud.from('anime_entries').select('id,data').eq('user_id',user.id),cloud.from('anime_archive').select('id,data,archived_at').eq('user_id',user.id)]);}catch(error){setLibraryLoading(false);throw error;}
  const [{data,error},{data:archiveRows,error:archiveError}]=collectionResponse;
  if(error||archiveError){setLibraryLoading(false);throw error||archiveError;}
  if (workspace !== 'live'){setLibraryLoading(false);return;}
  // Only use this account's private local cache. Never merge the old shared
  // device-wide collection into an account: it is preserved separately for recovery.
  let cached = [];
  try { const saved = JSON.parse(localStorage.getItem(userStorageKey(user.id)) || 'null'); if (Array.isArray(saved)) cached = saved.map(normalize); } catch {}
  const activeIds=new Set((data||[]).map(row=>String(row.id))),archivedIds=new Set((archiveRows||[]).map(row=>String(row.id)));
  const merged = new Map(cached.filter(item=>!archivedIds.has(String(item.id))).map(item=>[String(item.id),item]));
  (data || []).forEach(row => {
    if (!row || !row.data) return;
    const id=String(row.id);
    const cloudItem=normalize(row.data);
    const cachedItem=merged.get(id);
    // Keep cloud metadata as canonical, but merge all timestamped watch progress
    // from this account's private device cache before replacing that cache. This
    // prevents offline episode checkmarks and season progress being rolled back.
    if(cachedItem){
      const reconciled=mergeAnimeEntries(cloudItem,cachedItem);
      cloudItem.seasons=reconciled.seasons;
      cloudItem.currentSeason=reconciled.currentSeason;
      cloudItem.episode=reconciled.episode;
      cloudItem.total=reconciled.total;
      cloudItem.watchedEpisodes=reconciled.watchedEpisodes;
      cloudItem.tvEpisodeStates=reconciled.tvEpisodeStates;
      cloudItem.contentProgress=reconciled.contentProgress;
      cloudItem.episodeGuide=cloudItem.episodeGuide||cachedItem.episodeGuide;
    }
    merged.set(id,cloudItem);
  });
  anime = Array.from(merged.values());
  archivedAnime=(archiveRows||[]).filter(row=>!activeIds.has(String(row.id))).map(row=>normalize({...row.data,archivedAt:row.archived_at}));
  if (activeCloudUser?.id !== user.id || workspace !== 'live'){setLibraryLoading(false);return;}
  localStorage.setItem(userStorageKey(user.id), JSON.stringify(anime));
  localStorage.setItem(userArchiveStorageKey(user.id),JSON.stringify(archivedAnime));
  render();
  setLibraryLoading(false);
  if (data && data.length) {
    await syncCollectionToCloud();
    setSyncStatus('Cloud collection loaded and verified (' + anime.length + ' anime)', 'ok');
  } else {
    // A new account starts with its own empty collection; never inherit another account's data.
    await syncCollectionToCloud();
  }
}

let ownerRoleActive = false;
const HUB_STAFF_ROLE_LABELS={owner:'Owner',admin:'Administrator',developer:'Developer',moderator:'Moderator',user:'Member'};
window.animeHubOwnerRoleActive = false;
let ownerUsersCache = [];
function updateWorkspaceAccess() {
  const allowed = !!ownerRoleActive;
  const button = $('workspaceBtn');
  const banner = $('workspaceBanner');
  if (button) {
    button.hidden = !allowed;
    button.textContent = workspace === 'test' ? '↩ Return to live collection' : '🧪 Test Mode';
  }
  if (banner) banner.hidden = !allowed || workspace !== 'test';
}

function setOwnerStatus(message, state='') {
  const el = $('ownerStatus');
  if (el) { el.textContent = message; el.dataset.state = state; }
}
function renderStaffDashboard(){
  const access=window.animeHubRoleAccess;
  const role=access?.role||'user';
  const isStaff=['owner','admin','developer','moderator'].includes(role);
  const nav=$('staffNavItem'),shortcut=$('staffWorkspaceBtn');
  if(nav)nav.hidden=!isStaff;
  if(shortcut)shortcut.hidden=!isStaff;
  if(!access){
    const signedIn=!!cloudUser;
    $('staffDashboardTitle').textContent=signedIn?'Checking staff access':'Staff sign-in required';
    $('staffDashboardDescription').textContent=signedIn?'Verifying your MUGENATE role and permissions…':'Sign in with an appointed staff account to open this workspace.';
    $('staffPermissionList').replaceChildren();
    const p=document.createElement('p');p.className='owner-muted';p.textContent=signedIn?'Your workspace will appear once your account has been checked.':'This area is reserved for appointed MUGENATE staff.';$('staffPermissionList').append(p);
    $('staffFeedbackBtn').hidden=true;$('staffQueueEmpty').hidden=false;
    return;
  }
  if(!isStaff){
    if(currentView==='staff')navigateHubView('home',false);
    return;
  }
  const titles={owner:'Owner workspace',admin:'Administrator workspace',developer:'Developer workspace',moderator:'Moderator workspace'};
  const descriptions={
    owner:'Platform-wide oversight. Your authority remains unrestricted.',
    admin:'Coordinate platform operations and review the feedback assigned to your team.',
    developer:'Technical responsibilities, diagnostics and development feedback.',
    moderator:'Community safety, reports, conduct matters and community feedback.'
  };
  $('staffDashboardTitle').textContent=titles[role]||'Staff workspace';
  $('staffDashboardDescription').textContent=descriptions[role]||'Your assigned responsibilities and tools.';
  $('staffRoleBadge').textContent=(HUB_STAFF_ROLE_LABELS[role]||'STAFF').toUpperCase();
  const list=$('staffPermissionList');list.replaceChildren();
  const permissions=Array.isArray(access.permissions)?access.permissions:[];
  if(!permissions.length){const p=document.createElement('p');p.className='owner-muted';p.textContent='No staff permissions are currently assigned.';list.append(p);}
  permissions.forEach(key=>{
    const row=document.createElement('div');row.className='staff-permission-item';
    const name=document.createElement('strong');name.textContent=key.replaceAll('.',' · ').replaceAll('_',' ');
    const detail=document.createElement('span');detail.textContent='Enabled';
    row.append(name,detail);list.append(row);
  });
  const canReview=permissions.includes('feedback.review_all')||permissions.includes('feedback.review_assigned');
  $('staffFeedbackBtn').hidden=!canReview;
  $('staffQueueEmpty').hidden=canReview;
  const canViewAccounts=permissions.includes('accounts.view');
  $('staffAccountPanel').hidden=!canViewAccounts;
  const founderAwardPanel=$('foundingMemberAwardPanel');
  if(founderAwardPanel)founderAwardPanel.hidden=role!=='owner';
  const founderTestPanel=$('foundingMemberTestPanel');
  if(founderTestPanel)founderTestPanel.hidden=role!=='owner';
  if(canViewAccounts)loadStaffAccounts();
}
$('awardFoundingMemberBtn')?.addEventListener('click',async()=>{
  if(!ownerRoleActive)return;
  const input=$('foundingMemberUsername'),button=$('awardFoundingMemberBtn'),status=$('foundingMemberAwardStatus');
  const username=String(input?.value||'').trim();
  if(!username){if(status)status.textContent='Enter the tester username first.';return;}
  button.disabled=true;if(status)status.textContent='Checking eligibility and reserving a founding place…';
  try{
    const {data,error}=await cloud.rpc('award_mugenate_founding_member',{p_username:username});
    if(error)throw error;
    if(status)status.textContent=data?.already_member?'@'+username+' is already a Founding Member (place '+data.slot+' of 12).':'Awarded Founding Member status to @'+username+' — place '+data.slot+' of 12.';
    if(input)input.value='';
  }catch(error){if(status)status.textContent='Could not award Founding Member status: '+error.message;}
  finally{button.disabled=false;}
});
$('grantFoundingMemberTestBtn')?.addEventListener('click',async()=>{
  if(!ownerRoleActive)return;
  const input=$('foundingMemberTestUsername'),button=$('grantFoundingMemberTestBtn'),status=$('foundingMemberTestStatus');
  const username=String(input?.value||'').trim();
  if(!username){if(status)status.textContent='Enter the test account username first.';return;}
  button.disabled=true;if(status)status.textContent='Enabling reversible test access…';
  try{
    const {data,error}=await cloud.rpc('set_mugenate_founding_member_test_access',{p_username:username,p_enabled:true});
    if(error)throw error;
    if(status)status.textContent='Temporary Founding Member test access enabled for @'+username+'. No permanent place used.';
  }catch(error){if(status)status.textContent='Could not enable test access: '+error.message;}
  finally{button.disabled=false;}
});
$('revokeFoundingMemberTestBtn')?.addEventListener('click',async()=>{
  if(!ownerRoleActive)return;
  const input=$('foundingMemberTestUsername'),button=$('revokeFoundingMemberTestBtn'),status=$('foundingMemberTestStatus');
  const username=String(input?.value||'').trim();
  if(!username){if(status)status.textContent='Enter the test account username first.';return;}
  button.disabled=true;if(status)status.textContent='Removing temporary test access…';
  try{
    const {data,error}=await cloud.rpc('set_mugenate_founding_member_test_access',{p_username:username,p_enabled:false});
    if(error)throw error;
    if(status)status.textContent='Temporary Founding Member test access removed from @'+username+'.';
  }catch(error){if(status)status.textContent='Could not revoke test access: '+error.message;}
  finally{button.disabled=false;}
});
async function refreshOwnerDashboard() {
  const panel=$('ownerPanel');
  if(!cloudUser){
    ownerRoleActive=false;window.animeHubOwnerRoleActive=false;window.animeHubRoleAccess=null;
    if(panel)panel.hidden=true;updateWorkspaceAccess();renderStaffDashboard();return;
  }
  const {data,error}=await cloud.rpc('anime_hub_current_role_access');
  if(error){
    ownerRoleActive=false;window.animeHubOwnerRoleActive=false;window.animeHubRoleAccess=null;
    if(panel)panel.hidden=true;updateWorkspaceAccess();renderStaffDashboard();
    console.error('MUGENATE role access check:',error);return;
  }
  window.animeHubRoleAccess=data||null;
  ownerRoleActive=data?.role==='owner';
  window.animeHubOwnerRoleActive=ownerRoleActive;
  window.dispatchEvent(new Event('animehub:role-ready'));
  if(panel)panel.hidden=!ownerRoleActive||currentView!=='home';
  updateWorkspaceAccess();renderStaffDashboard();
  if(currentView==='staff')render();
  if(ownerRoleActive)await loadOwnerUsers();
}
async function loadStaffAccounts(){
  const list=$('staffAccountList');if(!list)return;
  list.replaceChildren();
  const {data,error}=await cloud.rpc('anime_hub_staff_list_accounts');
  if(error){const p=document.createElement('p');p.className='owner-muted';p.textContent='Could not load member accounts: '+error.message;list.append(p);return;}
  const query=String($('staffAccountSearch')?.value||'').trim().toLowerCase();
  const accounts=(data||[]).filter(u=>String(u.email||'').toLowerCase().includes(query)||String(u.account_status||'active').includes(query));
  if(!accounts.length){const p=document.createElement('p');p.className='owner-muted';p.textContent=query?'No member accounts match your search.':'No member accounts found.';list.append(p);return;}
  const canManage=!!window.animeHubRoleAccess?.permissions?.includes('accounts.manage_status');
  accounts.forEach(user=>{
    const row=document.createElement('article');row.className='staff-account-row';
    const info=document.createElement('div');info.className='staff-account-info';
    const email=document.createElement('strong');email.textContent=user.email||'Member account';
    const meta=document.createElement('span');meta.textContent=(user.account_status||'active').toUpperCase()+' · Joined '+formatAccountDate(user.created_at)+' · Last sign-in '+formatAccountDate(user.last_sign_in_at);
    info.append(email,meta);
    const button=document.createElement('button');button.type='button';button.className=user.account_status==='suspended'?'primary-button':'subtle-button';
    button.textContent=user.account_status==='suspended'?'Restore member':'Suspend member';
    button.disabled=!canManage;
    button.addEventListener('click',()=>toggleStaffMemberAccess(user));
    row.append(info,button);list.append(row);
  });
}
async function toggleStaffMemberAccess(user){
  const suspended=user.account_status==='suspended';
  let reason=null;
  if(suspended){
    if(!confirm('Restore access for '+user.email+'?'))return;
  }else{
    reason=prompt('Optional reason for suspending '+user.email+':')||null;
    if(!confirm('Suspend '+user.email+'? They will lose access to their collection until restored.'))return;
  }
  try{
    const rpc=suspended?'anime_hub_restore_user':'anime_hub_suspend_user';
    const args=suspended?{target_user:user.user_id}:{target_user:user.user_id,reason};
    const {error}=await cloud.rpc(rpc,args);if(error)throw error;
    await loadStaffAccounts();
  }catch(e){alert('Could not update member access: '+e.message);}
}
$('refreshStaffAccountsBtn').addEventListener('click',loadStaffAccounts);
$('staffAccountSearch').addEventListener('input',loadStaffAccounts);
function renderStaffRoleManager(){
  const userSelect=$('staffUserSelect'),list=$('staffRoleList');
  if(!userSelect||!list)return;
  const eligible=ownerUsersCache.filter(u=>u.role!=='owner');
  const selected=userSelect.value;
  userSelect.replaceChildren();
  if(!eligible.length){
    const option=document.createElement('option');option.value='';option.textContent='No other registered accounts yet';userSelect.append(option);
  }else{
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a registered account…';userSelect.append(placeholder);
    eligible.forEach(u=>{const option=document.createElement('option');option.value=u.user_id;option.textContent=u.email||u.user_id;userSelect.append(option);});
    if(eligible.some(u=>u.user_id===selected))userSelect.value=selected;
  }
  list.replaceChildren();
  const staff=ownerUsersCache.filter(u=>['admin','developer','moderator'].includes(u.role));
  if(!staff.length){const p=document.createElement('p');p.className='owner-muted';p.textContent='All staff positions are currently vacant. You can appoint people whenever you are ready.';list.append(p);return;}
  staff.forEach(u=>{
    const row=document.createElement('div');row.className='staff-role-row';
    const info=document.createElement('div');info.className='staff-role-info';
    const email=document.createElement('strong');email.textContent=u.email||'Registered account';
    const role=document.createElement('span');role.className='account-role role-'+u.role;role.textContent=(HUB_STAFF_ROLE_LABELS[u.role]||u.role).toUpperCase();
    info.append(email,role);
    const actions=document.createElement('div');actions.className='staff-role-actions';
    const permissions=document.createElement('button');permissions.type='button';permissions.className='subtle-button';permissions.textContent='Permissions';permissions.addEventListener('click',()=>openRolePermissions(u));
    const revoke=document.createElement('button');revoke.type='button';revoke.className='danger-button';revoke.textContent='Revoke role';revoke.addEventListener('click',()=>saveStaffRole(u.user_id,'user',u.email));
    actions.append(permissions,revoke);row.append(info,actions);list.append(row);
  });
}
async function saveStaffRole(userId,role,email){
  const user=ownerUsersCache.find(u=>u.user_id===userId);
  if(!user||user.role==='owner'){setOwnerStatus('The Owner account is protected.','error');return;}
  const label=HUB_STAFF_ROLE_LABELS[role]||role;
  const action=role==='user'?'revoke staff access from':'appoint as '+label;
  if(!confirm('Are you sure you want to '+action+' '+(email||user.email)+'?'))return;
  const button=$('saveStaffRoleBtn');if(button)button.disabled=true;
  setOwnerStatus('Updating staff appointment…');
  try{
    const {error}=await cloud.rpc('anime_hub_owner_set_role',{target_user:userId,new_role:role});
    if(error)throw error;
    await loadOwnerUsers();
    setOwnerStatus((email||user.email)+' is now '+label+'.','ok');
  }catch(e){setOwnerStatus('Could not update staff appointment: '+e.message,'error');}
  finally{if(button)button.disabled=false;}
}
async function appointSelectedStaffRole(){
  const id=$('staffUserSelect').value,role=$('staffRoleSelect').value;
  if(!id){setOwnerStatus('Choose a registered account first.');return;}
  const user=ownerUsersCache.find(u=>u.user_id===id);
  if(!user||user.role==='owner'){setOwnerStatus('That account cannot be appointed.','error');return;}
  await saveStaffRole(id,role,user.email);
}
async function loadRoleAudit(){
  if(!ownerRoleActive)return;
  const list=$('roleAuditList');if(!list)return;
  list.replaceChildren();
  const [roleResult,permissionResult]=await Promise.all([
    cloud.rpc('anime_hub_owner_role_audit'),
    cloud.rpc('anime_hub_owner_permission_audit')
  ]);
  if(roleResult.error||permissionResult.error){
    const p=document.createElement('p');p.className='owner-muted';
    p.textContent='Could not load audit history: '+(roleResult.error||permissionResult.error).message;list.append(p);return;
  }
  const emailFor=id=>ownerUsersCache.find(u=>u.user_id===id)?.email||'Account';
  const events=[
    ...(roleResult.data||[]).map(item=>({...item,kind:'role',sortDate:item.created_at})),
    ...(permissionResult.data||[]).map(item=>({...item,kind:'permission',sortDate:item.created_at}))
  ].sort((a,b)=>new Date(b.sortDate)-new Date(a.sortDate)).slice(0,100);
  if(!events.length){const p=document.createElement('p');p.className='owner-muted';p.textContent='No staff appointments or individual permission changes have been made yet.';list.append(p);return;}
  events.forEach(item=>{
    const row=document.createElement('article');row.className='role-audit-row';
    const detail=document.createElement('div');detail.className='role-audit-detail';
    const title=document.createElement('strong');
    title.textContent=item.kind==='role'
      ? emailFor(item.target_user_id)+' · '+(HUB_STAFF_ROLE_LABELS[item.old_role]||item.old_role)+' → '+(HUB_STAFF_ROLE_LABELS[item.new_role]||item.new_role)
      : emailFor(item.target_user_id)+' · '+item.permission_key+' · '+(item.old_allowed===null?'default':item.old_allowed?'allowed':'restricted')+' → '+(item.new_allowed?'allowed':'restricted');
    const actor=document.createElement('span');actor.textContent='Changed by '+emailFor(item.actor_id);
    detail.append(title,actor);
    const time=document.createElement('time');time.dateTime=item.created_at||'';time.textContent=formatAccountDate(item.created_at);
    row.append(detail,time);list.append(row);
  });
}
$('refreshRoleAuditBtn').addEventListener('click',loadRoleAudit);
async function openRolePermissions(user){
  const panel=$('rolePermissionPanel');panel.hidden=false;
  $('rolePermissionTarget').textContent=(user.email||'Account')+' · '+(HUB_STAFF_ROLE_LABELS[user.role]||user.role);
  const list=$('rolePermissionList');list.replaceChildren();
  const loading=document.createElement('p');loading.className='owner-muted';loading.textContent='Loading permissions…';list.append(loading);
  const {data,error}=await cloud.rpc('anime_hub_owner_user_permissions',{target_user:user.user_id});
  if(error){list.replaceChildren();const p=document.createElement('p');p.className='owner-muted';p.textContent='Could not load permissions: '+error.message;list.append(p);return;}
  list.replaceChildren();
  (data||[]).forEach(permission=>{
    const row=document.createElement('div');row.className='role-permission-row';
    const copy=document.createElement('div');copy.className='role-permission-copy';
    const title=document.createElement('strong');title.textContent=permission.permission_key;
    const desc=document.createElement('span');desc.textContent=permission.description;
    copy.append(title,desc);
    const controls=document.createElement('div');controls.className='role-permission-controls';
    const label=document.createElement('label');label.className='role-permission-toggle';
    const input=document.createElement('input');input.type='checkbox';input.checked=!!permission.effective_allowed;
    input.addEventListener('change',async()=>{
      input.disabled=true;
      const {error:saveError}=await cloud.rpc('anime_hub_owner_set_permission',{target_user:user.user_id,permission_key:permission.permission_key,allowed:input.checked});
      if(saveError){input.checked=!input.checked;setOwnerStatus('Could not update permission: '+saveError.message,'error');}
      else setOwnerStatus('Updated '+permission.permission_key+' for '+user.email+'.','ok');
      input.disabled=false;
    });
    const textLabel=document.createElement('span');textLabel.textContent=input.checked?'Allowed':'Restricted';
    input.addEventListener('change',()=>{textLabel.textContent=input.checked?'Allowed':'Restricted';});
    label.append(input,textLabel);controls.append(label);
    if(permission.override_allowed!==null&&permission.override_allowed!==undefined){
      const reset=document.createElement('button');reset.type='button';reset.className='subtle-button';reset.textContent='Reset';
      reset.addEventListener('click',async()=>{
        reset.disabled=true;
        const {error:resetError}=await cloud.rpc('anime_hub_owner_clear_permission_override',{target_user:user.user_id,permission_key:permission.permission_key});
        if(resetError){setOwnerStatus('Could not reset permission: '+resetError.message,'error');reset.disabled=false;return;}
        await openRolePermissions(user);setOwnerStatus('Reset '+permission.permission_key+' to its role default.','ok');
      });
      controls.append(reset);
    }
    row.append(copy,controls);list.append(row);
  });
}
$('saveStaffRoleBtn').addEventListener('click',appointSelectedStaffRole);
$('closeRolePermissionPanel').addEventListener('click',()=>{$('rolePermissionPanel').hidden=true;});
$('staffFeedbackBtn').addEventListener('click',()=>navigateHubView('feedback'));
function formatAccountDate(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
function renderUserDirectory() {
  const directory = $('userDirectory');
  if (!directory) return;
  const query = ($('userSearch')?.value || '').trim().toLowerCase();
  const filtered = ownerUsersCache.filter(u =>
    String(u.email || '').toLowerCase().includes(query) ||
    String(u.role || 'user').toLowerCase().includes(query) ||
    String(u.account_status || 'active').toLowerCase().includes(query)
  );
  $('accountCount').textContent = ownerUsersCache.length + (ownerUsersCache.length === 1 ? ' ACCOUNT' : ' ACCOUNTS');
  directory.replaceChildren();
  if (!filtered.length) {
    const p = document.createElement('p');
    p.className = 'owner-muted';
    p.textContent = query ? 'No accounts match that search.' : 'No registered accounts found.';
    directory.append(p);
    return;
  }
  filtered.forEach(u => {
    const row = document.createElement('article');
    row.className = 'user-account-row';
    const main = document.createElement('div');
    main.className = 'user-account-main';
    const email = document.createElement('div');
    email.className = 'developer-email';
    email.textContent = u.email || 'Email unavailable';
    const role = document.createElement('span');
    role.className = 'account-role role-' + (u.role || 'user');
    role.textContent = (HUB_STAFF_ROLE_LABELS[u.role || 'user'] || 'Member').toUpperCase();
    const status = document.createElement('span');
    status.className = 'account-role ' + (u.account_status === 'suspended' ? 'role-suspended' : 'role-active');
    status.textContent = (u.account_status || 'active').toUpperCase();
    main.append(email, role, status);
    const meta = document.createElement('div');
    meta.className = 'user-account-meta';
    const created = document.createElement('span');
    created.textContent = 'Joined: ' + formatAccountDate(u.created_at);
    const last = document.createElement('span');
    last.textContent = 'Last sign-in: ' + formatAccountDate(u.last_sign_in_at);
    const count = document.createElement('span');
    count.textContent = 'Anime saved: ' + (u.anime_count ?? 0);
    const activity = document.createElement('span');
    activity.textContent = 'Last collection change: ' + formatAccountDate(u.last_collection_activity);
    meta.append(created, last, count, activity);
    row.append(main, meta);
    const actions = document.createElement('div');
    actions.className = 'user-account-actions';
    const activityBtn = document.createElement('button');
    activityBtn.type = 'button'; activityBtn.className = 'subtle-button';
    activityBtn.textContent = 'View activity';
    activityBtn.addEventListener('click', () => viewUserActivity(u.user_id, u.email));
    actions.append(activityBtn);
    if (u.role !== 'owner') {
      const accessBtn = document.createElement('button');
      accessBtn.type = 'button'; accessBtn.className = 'subtle-button';
      accessBtn.textContent = u.account_status === 'suspended' ? 'Restore access' : 'Suspend';
      accessBtn.addEventListener('click', () => toggleUserSuspension(u));
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button'; deleteBtn.className = 'danger-button';
      deleteBtn.textContent = 'Delete account';
      deleteBtn.addEventListener('click', () => deleteManagedUser(u));
      actions.append(accessBtn, deleteBtn);
    } else {
      const protectedLabel = document.createElement('span');
      protectedLabel.className = 'owner-protected';
      protectedLabel.textContent = 'Protected Owner account';
      actions.append(protectedLabel);
    }
    row.append(actions);
    directory.append(row);
  });
}
async function toggleUserSuspension(user) {
  if (!ownerRoleActive || user.role === 'owner') return;
  const suspended = user.account_status === 'suspended';
  const message = suspended
    ? 'Restore access for ' + user.email + '?'
    : 'Suspend ' + user.email + '? They will lose access to their MUGENATE collection until restored.';
  if (!confirm(message)) return;
  const reason = suspended ? null : (prompt('Optional suspension reason:', 'Suspended by Owner') || 'Suspended by Owner');
  setOwnerStatus((suspended ? 'Restoring ' : 'Suspending ') + user.email + '…');
  try {
    const { error } = await cloud.rpc(suspended ? 'anime_hub_restore_user' : 'anime_hub_suspend_user',
      suspended ? { target_user: user.user_id } : { target_user: user.user_id, reason });
    if (error) throw error;
    await loadOwnerUsers();
    setOwnerStatus(user.email + (suspended ? ' has been restored.' : ' has been suspended.'), 'ok');
  } catch (error) {
    setOwnerStatus('Account status change failed: ' + error.message, 'error');
  }
}
async function deleteManagedUser(user) {
  if (!ownerRoleActive || user.role === 'owner') return;
  const confirmation = prompt('PERMANENT DELETION\nThis removes ' + user.email + ', their saved anime, role and activity history.\n\nType DELETE to confirm:');
  if (confirmation !== 'DELETE') { if (confirmation !== null) toast('Deletion cancelled — confirmation did not match'); return; }
  setOwnerStatus('Permanently deleting ' + user.email + '…');
  try {
    const { error } = await cloud.rpc('anime_hub_delete_user', { target_user: user.user_id });
    if (error) throw error;
    await loadOwnerUsers();
    setOwnerStatus(user.email + ' and their linked data have been permanently deleted.', 'ok');
  } catch (error) {
    setOwnerStatus('Account deletion failed: ' + error.message, 'error');
  }
}
async function viewUserActivity(userId, email) {
  if (!ownerRoleActive) return;
  const panel = $('userActivityPanel');
  const content = $('userActivityContent');
  panel.hidden = false;
  content.textContent = 'Loading recent activity for ' + email + '…';
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  const { data, error } = await cloud.rpc('anime_hub_owner_user_activity', { target_user: userId });
  if (error) { content.textContent = 'Could not load activity: ' + error.message; return; }
  content.replaceChildren();
  if (!data?.length) { content.textContent = 'No recorded activity yet.'; return; }
  data.forEach(item => {
    const line = document.createElement('div');
    line.className = 'activity-event';
    const label = document.createElement('strong');
    label.textContent = ({
      sign_in: 'Signed in',
      anime_added: 'Added anime',
      anime_updated: 'Updated anime',
      anime_removed: 'Removed anime'
    })[item.event_type] || item.event_type;
    const details = item.details && typeof item.details === 'object' ? item.details : {};
    const animeTitle = details.anime_title || details.title || '';
    if (animeTitle) label.textContent += ': ' + String(animeTitle);
    const date = document.createElement('span');
    date.textContent = formatAccountDate(item.occurred_at || item.created_at);
    line.append(label, date);
    content.append(line);
  });
}
async function loadOwnerAnalytics() {
  if (!ownerRoleActive) return;
  const grid = $('ownerStatGrid');
  const feed = $('ownerGlobalActivity');
  if (grid) grid.textContent = 'Connecting to statistics service…';
  if (feed) feed.textContent = 'Connecting to activity service…';

  const withTimeout = (promise, label) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timed out after 15 seconds')), 15000))
  ]);

  const statsRequest = withTimeout(
    cloud.rpc('anime_hub_owner_statistics'),
    'Statistics request'
  ).then(result => ({ result }), error => ({ error }));

  const activityRequest = withTimeout(
    cloud.rpc('anime_hub_owner_recent_activity', { p_limit: window.matchMedia('(max-width: 700px)').matches ? 8 : 50 }),
    'Platform activity request'
  ).then(result => ({ result }), error => ({ error }));

  const [statsOutcome, activityOutcome] = await Promise.all([statsRequest, activityRequest]);

  if (statsOutcome.error) {
    if (grid) grid.textContent = 'Statistics error: ' + statsOutcome.error.message;
  } else {
    const statsResult = statsOutcome.result;
    if (statsResult.error) {
      if (grid) grid.textContent = 'Statistics error: ' + statsResult.error.message;
    } else if (grid) {
      const stats = Array.isArray(statsResult.data) ? statsResult.data[0] : statsResult.data;
      const cards = [
        ['TOTAL ACCOUNTS', stats?.total_accounts],
        ['ACTIVE ACCOUNTS', stats?.active_accounts],
        ['SUSPENDED', stats?.suspended_accounts],
        ['ACTIVE IN 7 DAYS', stats?.active_last_7_days],
        ['OWNERS', stats?.owner_accounts],
        ['DEVELOPERS', stats?.developer_accounts],
        ['ORDINARY USERS', stats?.ordinary_users],
        ['SIGN-INS · 7 DAYS', stats?.sign_ins_last_7_days],
        ['ANIME CHANGES · 7 DAYS', stats?.anime_changes_last_7_days],
        ['ANIME ENTRIES', stats?.total_anime_entries],
        ['ACTIVITY EVENTS', stats?.total_activity_events]
      ];
      grid.replaceChildren();
      cards.forEach(([label, value]) => {
        const card = document.createElement('article');
        card.className = 'owner-stat-card';
        const small = document.createElement('small');
        small.textContent = label;
        const number = document.createElement('strong');
        number.textContent = Number(value ?? 0).toLocaleString();
        card.append(small, number);
        grid.append(card);
      });
    }
  }

  if (activityOutcome.error) {
    if (feed) feed.textContent = 'Platform activity error: ' + activityOutcome.error.message;
  } else {
    const activityResult = activityOutcome.result;
    if (activityResult.error) {
      if (feed) feed.textContent = 'Platform activity error: ' + activityResult.error.message;
    } else if (feed) {
      feed.replaceChildren();
      const events = activityResult.data || [];
      if (!events.length) {
        feed.textContent = 'No platform activity has been recorded yet.';
      } else {
        events.forEach(item => {
          const row = document.createElement('article');
          row.className = 'owner-global-event';
          const heading = document.createElement('strong');
          const eventLabels = { sign_in:'Signed in', anime_added:'Added anime', anime_updated:'Updated anime', anime_removed:'Removed anime' };
          const details = item.details && typeof item.details === 'object' ? item.details : {};
          const animeTitle = details.anime_title || details.title || '';
          const eventLabel = eventLabels[item.event_type] || item.event_type;
          heading.textContent = (item.email || 'Unknown account') + ' · ' + eventLabel + (animeTitle ? ': ' + String(animeTitle) : '');
          const time = document.createElement('time');
          time.dateTime = item.created_at || '';
          time.textContent = formatAccountDate(item.created_at);
          row.append(heading, time);
          const description = details.description || details.anime_id;
          if (description && !animeTitle) {
            const extra = document.createElement('p');
            extra.textContent = 'Anime: ' + String(description);
            row.append(extra);
          }
          feed.append(row);
        });
      }
    }
  }
}
async function loadOwnerUsers() {
  if (!ownerRoleActive) return;
  setOwnerStatus('Loading registered accounts and permissions…', '');
  const { data, error } = await cloud.rpc('anime_hub_owner_list_users');
  if (error) {
    setOwnerStatus('Could not load users: ' + error.message + '. Run the updated User Management SQL.', 'error');
    return;
  }
  ownerUsersCache = Array.isArray(data) ? data : [];
  renderStaffRoleManager();
  const select = $('developerSelect');
  const eligible = ownerUsersCache.filter(u => u.role === 'user');
  select.replaceChildren();
  if (!eligible.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No ordinary users available';
    select.append(option);
  } else {
    const first = document.createElement('option');
    first.value = '';
    first.textContent = 'Select a user…';
    select.append(first);
    eligible.forEach(u => {
      const option = document.createElement('option');
      option.value = u.user_id;
      option.textContent = u.email;
      select.append(option);
    });
  }
  const list = $('developerList');
  const developers = ownerUsersCache.filter(u => u.role === 'developer');
  list.replaceChildren();
  if (!developers.length) {
    const p = document.createElement('p');
    p.className = 'owner-muted';
    p.textContent = 'No Developers appointed yet.';
    list.append(p);
  }
  developers.forEach(u => {
    const row = document.createElement('div');
    row.className = 'developer-row';
    const info = document.createElement('div');
    const email = document.createElement('div');
    email.className = 'developer-email';
    email.textContent = u.email;
    const role = document.createElement('div');
    role.className = 'developer-role';
    role.textContent = 'DEVELOPER';
    info.append(email, role);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'subtle-button';
    button.textContent = 'Revoke';
    button.addEventListener('click', () => revokeDeveloper(u.user_id, u.email));
    row.append(info, button);
    list.append(row);
  });
  renderUserDirectory();
  await loadOwnerAnalytics();
  await loadRoleAudit();
  setOwnerStatus('Owner permissions verified · ' + ownerUsersCache.length + ' registered accounts found', 'ok');
}
async function grantDeveloper() {
  const id=$('developerSelect').value;
  if (!id) { setOwnerStatus('Choose a registered user first.'); return; }
  const user=ownerUsersCache.find(u=>u.user_id===id);
  if (!user || user.role!=='user') { setOwnerStatus('That account is not eligible for Developer access.', 'error'); return; }
  if (!confirm('Make '+user.email+' a Developer? They will not receive Owner permissions.')) return;
  $('grantDeveloperBtn').disabled=true;setOwnerStatus('Granting Developer access…');
  try { const {error}=await cloud.rpc('grant_anime_hub_developer',{target_user:id});if(error)throw error;await loadOwnerUsers();setOwnerStatus(user.email+' is now a Developer.','ok'); }
  catch(e){setOwnerStatus('Could not grant access: '+e.message,'error');}
  finally{$('grantDeveloperBtn').disabled=false;}
}
async function revokeDeveloper(id,email) {
  if (!confirm('Revoke Developer access from '+email+'?')) return;
  setOwnerStatus('Revoking Developer access…');
  try { const {error}=await cloud.rpc('revoke_anime_hub_developer',{target_user:id});if(error)throw error;await loadOwnerUsers();setOwnerStatus('Developer access revoked for '+email+'.','ok'); }
  catch(e){setOwnerStatus('Could not revoke access: '+e.message,'error');}
}
$('grantDeveloperBtn').addEventListener('click',grantDeveloper);
$('refreshRolesBtn').addEventListener('click',loadOwnerUsers);
$('refreshUsersBtn').addEventListener('click', loadOwnerUsers);
$('refreshAnalyticsBtn').addEventListener('click', loadOwnerAnalytics);
$('refreshActivityBtn').addEventListener('click', loadOwnerAnalytics);
$('userSearch').addEventListener('input', renderUserDirectory);
$('closeActivityBtn').addEventListener('click', () => { $('userActivityPanel').hidden = true; });

let passwordRecoveryActive = false;
let pendingConfirmationEmail = '';
function authEmailRedirectUrl() {
  // GitHub Pages project sites live under the repository path.
  // Use an explicit absolute URL so redirects never resolve to the
  // account-level root when the current URL has no trailing slash.
  return 'https://n5-nate.github.io/anime-hub-v1/';
}
function showEmailConfirmation(email, message = 'Check your inbox and spam folder for the confirmation link.') {
  pendingConfirmationEmail = String(email || '').trim();
  $('authForm').hidden = true;
  $('authSignedIn').hidden = true;
  $('passwordRecoveryRequest').hidden = true;
  $('passwordUpdatePanel').hidden = true;
  $('emailConfirmationPanel').hidden = false;
  $('emailConfirmationAddress').textContent = pendingConfirmationEmail;
  $('emailConfirmationMessage').textContent = message;
  setAuthMessage('One more step: confirm your email address to finish creating your account.');
}
async function resendSignupConfirmation() {
  if (!pendingConfirmationEmail) {
    $('emailConfirmationMessage').textContent = 'Enter your email address on the sign-in screen and try creating your account again.';
    return;
  }
  const button = $('resendConfirmationBtn');
  button.disabled = true;
  $('emailConfirmationMessage').textContent = 'Sending a new confirmation link…';
  try {
    const { error } = await cloud.auth.resend({
      type: 'signup',
      email: pendingConfirmationEmail,
      options: { emailRedirectTo: authEmailRedirectUrl() }
    });
    if (error) throw error;
    $('emailConfirmationMessage').textContent = 'If this address still needs confirmation, a new link has been sent. Check your inbox and spam folder.';
  } catch (error) {
    console.error('MUGENATE confirmation resend:', error);
    $('emailConfirmationMessage').textContent = 'We could not send another link just now. Please wait a little while and try again.';
  } finally {
    button.disabled = false;
  }
}
function updateSessionWayfinding(signedIn){
  const welcomeEyebrow=$('welcome')?.querySelector('.welcome-copy .eyebrow');
  const welcomeCopy=$('welcome')?.querySelector('.welcome-copy p');
  const welcomeButton=$('exploreBtn');
  const discoverCopy=$('discoverSection')?.querySelector('.discover-hero > p');
  const collectionMode=$('collectionModeLabel');
  const emptyHeading=$('emptyState')?.querySelector('h3');
  const emptyCopy=$('emptyState')?.querySelector('p');
  if(welcomeEyebrow)welcomeEyebrow.innerHTML=signedIn?'<span class="eyebrow-line"></span> YOUR PERSONAL ANIME DATABASE':'<span class="eyebrow-line"></span> GUEST MODE · NO ACCOUNT NEEDED';
  if(welcomeCopy)welcomeCopy.textContent=signedIn?'Keep track of every story, every episode and every world you discover.':'Explore freely, build a collection saved on this device, and create an account whenever you are ready to sync across devices.';
  if(welcomeButton){welcomeButton.innerHTML=signedIn?'Explore my library <span>→</span>':'Start discovering <span>→</span>';welcomeButton.href=signedIn?'./?view=all':'./?view=discover';}
  if(discoverCopy)discoverCopy.textContent=signedIn?'Explore Japanese animation, find something new and add it to your cloud-synced collection.':'Browse without signing up. Add anime to a guest collection saved on this device, then create an account whenever you want cloud sync.';
  if(collectionMode)collectionMode.textContent=signedIn?'CLOUD COLLECTION':'GUEST COLLECTION';
  if(emptyHeading)emptyHeading.textContent=signedIn?'Your anime universe starts here.':'Your guest collection starts here.';
  if(emptyCopy)emptyCopy.textContent=signedIn?'Your library is ready for its first title. Add an anime you already love, or discover something new and start tracking your episodes.':'No account needed to get started. Add an anime, track your episodes and build your collection on this device. You can create an account later to sync it across devices.';
}
async function handleAuthSession(session) {
  cloudUser = session?.user || null;
  window.animeHubCurrentUser = cloudUser;
  window.dispatchEvent(new Event('animehub-session-updated'));
  activeCloudUser = cloudUser;
  const signedIn = !!cloudUser;
  // Read the live route, not the initial page-load route. Auth can finish
  // after a guest has already navigated from the landing page to Discover.
  const activeRouteView = new URLSearchParams(location.search).get('view');
  if(signedIn){
    const panel=$('authPanel'),main=document.querySelector('.app-shell .main'),banner=$('workspaceBanner');
    if(main&&panel&&panel.parentElement===document.body)main.insertBefore(panel,banner||main.firstChild);
    document.body.classList.remove('landing-auth-mode');
    publicLandingVisible=false;publicLandingManuallyDismissed=false;landingAuthRequested=false;workspaceAuthRequested=false;
  }
  else if(workspaceAuthRequested){publicLandingVisible=false;}
  else if(landingAuthRequested||((!activeRouteView||activeRouteView==='home')&&!publicLandingManuallyDismissed)){currentView='home';publicLandingVisible=true;}
  else publicLandingVisible=false;
  updateSessionWayfinding(signedIn);
  syncPublicLanding();
  $('authPanel').hidden = !signedIn&&!landingAuthRequested&&!workspaceAuthRequested;
  $('guestSignInBtn').hidden = signedIn;
  $('authForm').hidden = signedIn;
  $('authSignedIn').hidden = !signedIn;
  if (signedIn) $('emailConfirmationPanel').hidden = true;
  $('signedInEmail').textContent = signedIn ? cloudUser.email : '';
  if (passwordRecoveryActive && signedIn) {
    $('authForm').hidden = true;
    $('authSignedIn').hidden = true;
    $('passwordRecoveryRequest').hidden = true;
    $('passwordUpdatePanel').hidden = false;
    setAuthMessage('Choose a new password for your MUGENATE account.');
    return;
  }
  if (!signedIn) {
    if (!activeRouteView || activeRouteView==='home') { currentView='home'; publicLandingVisible=landingAuthRequested||!publicLandingManuallyDismissed; }
    else publicLandingVisible=false;
    syncPublicLanding();
    clearTimeout(cloudSyncTimer);
    cloudSyncPending = false;
    if (workspace === 'live') { anime = load(GUEST_KEY,false).map(normalize); archivedAnime=loadArchiveStorage(GUEST_ARCHIVE_KEY); render(); }
    setSyncStatus(workspace === 'test' ? 'TEST MODE · local-only · cloud sync disabled' : 'Guest collection · saved on this device only');
    setAuthMessage('You can explore and build a guest collection on this device. Sign in when you want cloud sync.');
    $('profileEditor').hidden=true; currentProfile=null; applySavedGuestTheme(); applyDesktopBackdrop(readDesktopBackdropLocal()); updateSignedInProfile(null);
    ownerRoleActive=false; window.animeHubOwnerRoleActive=false; ownerUsersCache=[]; $('ownerPanel').hidden=true; updateWorkspaceAccess();
    return;
  }
  setAuthMessage('Signed in as ' + cloudUser.email);
  try { await loadMyProfile(); } catch(profileError) { console.error('MUGENATE profile:',profileError); }
  try { await refreshOwnerDashboard(); } catch (roleError) { console.error('MUGENATE Owner dashboard:', roleError); }
  if (workspace === 'test') { setSyncStatus('TEST MODE · cloud sync disabled; live data is protected', 'busy'); return; }
  anime = [];
  render();
  try {
    await loadCloudCollection(cloudUser);
    await mergeGuestCollectionIntoAccount();
  } catch (error) {
    console.error('MUGENATE cloud load:', error);
    setSyncStatus('Could not load cloud collection: ' + (error.message || 'Please try again'), 'error');
  }
  try { await maybeShowDiscoveryOnboarding(); } catch (onboardingError) { console.error('MUGENATE first-time onboarding:', onboardingError); }
}
async function requestPasswordRecovery() {
  const email = $('passwordRecoveryEmail').value.trim();
  if (!email) { $('passwordRecoveryRequestMessage').textContent = 'Enter your account email address.'; return; }
  const button = $('sendPasswordRecoveryBtn');
  button.disabled = true;
  $('passwordRecoveryRequestMessage').textContent = 'Sending recovery email…';
  try {
    const { error } = await cloud.auth.resetPasswordForEmail(email, { redirectTo: authEmailRedirectUrl() });
    if (error) throw error;
    $('passwordRecoveryRequestMessage').textContent = 'If an account exists for that email, a password-reset link will be sent. Check your inbox and spam folder.';
  } catch (error) {
    console.error('MUGENATE password recovery request:', error);
    $('passwordRecoveryRequestMessage').textContent = 'We could not send the reset email right now. Please try again shortly.';
  } finally {
    button.disabled = false;
  }
}
async function updateRecoveredPassword() {
  const password = $('newAccountPassword').value;
  const confirmation = $('confirmAccountPassword').value;
  if (password.length < 8) { $('passwordUpdateMessage').textContent = 'Choose a password with at least 8 characters.'; return; }
  if (password !== confirmation) { $('passwordUpdateMessage').textContent = 'Those passwords do not match.'; return; }
  const button = $('saveRecoveredPasswordBtn');
  button.disabled = true;
  $('passwordUpdateMessage').textContent = 'Updating your password…';
  try {
    const { error } = await cloud.auth.updateUser({ password });
    if (error) throw error;
    passwordRecoveryActive = false;
    $('passwordUpdatePanel').hidden = true;
    $('passwordUpdateForm').reset();
    // handleAuthSession deliberately hides the signed-in panel while a recovery
    // flow is active. Restore the normal account controls after the password
    // update succeeds instead of leaving the user on an empty auth panel.
    $('authPanel').hidden = false;
    $('authForm').hidden = true;
    $('authSignedIn').hidden = false;
    $('signedInEmail').textContent = cloudUser?.email || activeCloudUser?.email || '';
    setAuthMessage('Your password has been updated successfully. You are now signed in.');
  } catch (error) {
    console.error('MUGENATE password update:', error);
    $('passwordUpdateMessage').textContent = error.message || 'We could not update your password. Please try again.';
  } finally {
    button.disabled = false;
  }
}
async function authenticate(mode) {
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  if (!email || !password) { setAuthMessage('Enter your email address and password first.'); return; }
  if (mode === 'signup' && password.length < 8) { setAuthMessage('Choose a password with at least 8 characters.'); return; }
  $('signInBtn').disabled = true;
  $('signUpBtn').disabled = true;
  setAuthMessage(mode === 'signup' ? 'Creating your account…' : 'Signing you in…');
  try {
    const result = mode === 'signup'
      ? await cloud.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: authEmailRedirectUrl() }
        })
      : await cloud.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (mode === 'signup' && !result.data.session) {
      showEmailConfirmation(email, 'A confirmation link has been requested. Open the email to verify your address. If it does not arrive, you can request another below.');
    } else if (mode === 'signup') {
      setAuthMessage('Account created. Loading your collection…');
    }
  } catch (error) {
    if (mode === 'signin' && (error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message || ''))) {
      showEmailConfirmation(email, 'This account still needs email confirmation. Check your inbox or request a fresh link below.');
    } else {
      setAuthMessage(friendlyAuthError(error, mode));
    }
  } finally {
    $('signInBtn').disabled = false;
    $('signUpBtn').disabled = false;
  }
}
$('workspaceBtn').addEventListener('click', switchWorkspace);

// Authentication listeners are registered immediately after the cloud client is created.
if(currentView==='discover') loadDiscover(true);

}
// Always acknowledge a sign-in click, even if Supabase has not initialised.
// This makes a startup problem visible instead of leaving an apparently dead button.
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target : event.target?.parentElement;
  const button = target?.closest('#signInBtn');
  if (!button) return;
  event.preventDefault();
  if (button.disabled) return;
  setAuthMessage('Signing you in…');
  if (typeof window.animeHubAuthenticate === 'function') {
    window.animeHubAuthenticate('signin');
  } else {
    setAuthMessage('Cloud sign-in is still connecting. Please wait a moment and try again.');
  }
}, true);

window.addEventListener('animehub-supabase-ready', startCloud);
if (window.supabase && window.supabase.createClient) startCloud();
window.__animeHubAppReachedEnd = true;
updateBootLoaderContext();
const mugenateBootLoader=document.getElementById('mugenateBootLoader');
if(mugenateBootLoader){mugenateBootLoader.classList.add('is-hidden');window.setTimeout(()=>mugenateBootLoader.remove(),350);}

document.addEventListener('click', event => {
  const toggle = event.target instanceof Element ? event.target.closest('[data-password-toggle]') : null;
  if (!toggle) return;
  const input = document.getElementById(toggle.dataset.passwordToggle);
  if (!input) return;
  const showing = input.type === 'password';
  input.type = showing ? 'text' : 'password';
  toggle.textContent = showing ? 'Hide' : 'Show';
  toggle.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
  toggle.setAttribute('aria-pressed', String(showing));
});
