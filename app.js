const KEY='anime-hub-library-v1';
const starter = [
 {id:'a1',title:'Alya Sometimes Hides Her Feelings in Russian',status:'completed',episode:12,total:12,priority:'',favourite:true,note:'One of my favourites.',poster:''},
 {id:'a2',title:'The Angel Next Door Spoils Me Rotten',status:'watching',episode:8,total:12,priority:'',favourite:true,note:'A slow burner with great moments.',poster:''},
 {id:'a3',title:'Frieren: Beyond Journey’s End',status:'watchlist',episode:0,total:28,priority:'Must Watch',favourite:false,note:'',poster:''},
 {id:'a4',title:'The Fragrant Flower Blooms with Dignity',status:'completed',episode:13,total:13,priority:'',favourite:true,note:'',poster:''},
 {id:'a5',title:'Hunter x Hunter',status:'watchlist',episode:0,total:148,priority:'Definitely Watch',favourite:false,note:'',poster:''},
 {id:'a6',title:'Oshi no Ko',status:'watching',episode:2,total:11,priority:'',favourite:false,note:'',poster:''},
 {id:'a7',title:'Demon Slayer',status:'completed',episode:55,total:55,priority:'',favourite:false,note:'',poster:''},
 {id:'a8',title:'Tune Into the Midnight Heart',status:'watchlist',episode:0,total:0,priority:'',favourite:false,note:'',poster:''}
];
let anime = load();
let currentView='home';
const $=id=>document.getElementById(id);
function load(){try{const saved=localStorage.getItem(KEY);return saved?JSON.parse(saved):starter.map(x=>({...x}));}catch{return starter.map(x=>({...x}));}}
function persist(){localStorage.setItem(KEY,JSON.stringify(anime));render();}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function statusName(s){return ({watching:'WATCHING',watchlist:'PLAN TO WATCH',completed:'COMPLETED',paused:'ON HOLD',dropped:'DROPPED'})[s]||s.toUpperCase();}
function card(a){const pct=a.total?Math.min(100,Math.round(a.episode/a.total*100)):0;const poster=a.poster?`<img src="${esc(a.poster)}" alt="${esc(a.title)} poster" onerror="this.remove()">`:`<div class="poster-placeholder">${esc(a.title.slice(0,2).toUpperCase())}</div>`;return `<article class="anime-card"><div class="poster">${poster}<span class="status-tag">${statusName(a.status)}</span>${a.favourite?'<span class="favourite">♥</span>':''}</div><div class="card-info"><h3 title="${esc(a.title)}">${esc(a.title)}</h3><div class="card-meta"><span>${a.status==='watchlist'?(a.priority||'Unranked'):a.total?`EP ${a.episode} / ${a.total}`:`EP ${a.episode}`}</span><span>${a.total?pct+'%':''}</span></div>${a.status!=='watchlist'?`<div class="progress"><span style="width:${pct}%"></span></div>`:''}<div class="card-actions"><button class="mini-button" data-edit="${a.id}">Edit</button>${a.status==='watching'?`<button class="mini-button" data-ep="${a.id}">+ Episode</button>`:''}</div></div></article>`;}
function grid(id,items){$(id).innerHTML=items.length?items.map(card).join(''):'<div class="muted-empty">Nothing here yet.</div>';}
function render(){const watching=anime.filter(a=>a.status==='watching'),watchlist=anime.filter(a=>a.status==='watchlist'),completed=anime.filter(a=>a.status==='completed'),favs=anime.filter(a=>a.favourite);
$('statTotal').textContent=anime.length;$('statWatching').textContent=watching.length;$('statCompleted').textContent=completed.length;$('statFavourites').textContent=favs.length;
grid('continueGrid',watching.slice(0,4));grid('watchlistGrid',watchlist.slice(0,4));
let list=anime;
if(currentView==='watching')list=watching;if(currentView==='watchlist')list=watchlist;if(currentView==='completed')list=completed;if(currentView==='favourites')list=favs;
if(currentView==='all'||currentView==='home'){const q=$('searchInput').value.toLowerCase();const f=$('statusFilter').value;list=anime.filter(a=>a.title.toLowerCase().includes(q)&&(f==='all'||a.status===f));}
$('allGrid').innerHTML=list.length?list.map(card).join(''):'';
$('emptyState').hidden=!!list.length;
$('libraryTitle').textContent=({all:'All anime',watching:'Currently watching',watchlist:'Your watchlist',completed:'Completed anime',favourites:'Your favourites'})[currentView]||'Your library';
$('librarySection').style.display=currentView==='home'?'none':'block';
$('continueSection').style.display=currentView==='home'?'block':'none';
document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));
$('pageCrumb').textContent=currentView.toUpperCase();
}
function view(v){currentView=v;render();if(v!=='home')$('librarySection').scrollIntoView({behavior:'smooth',block:'start'});else window.scrollTo({top:0,behavior:'smooth'});}
function openForm(a){$('animeForm').reset();$('animeId').value=a?.id||'';$('modalTitle').textContent=a?'Edit anime':'Add anime';$('animeTitle').value=a?.title||'';$('animeStatus').value=a?.status||'watching';$('animePriority').value=a?.priority||'';$('animeEpisode').value=a?.episode??0;$('animeTotal').value=a?.total||'';$('animePoster').value=a?.poster||'';$('animeNote').value=a?.note||'';$('animeFavourite').checked=!!a?.favourite;$('deleteAnimeBtn').hidden=!a;$('animeDialog').showModal();}
function toast(msg){const t=$('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2300);}
document.addEventListener('click',e=>{const v=e.target.closest('[data-view]');if(v)view(v.dataset.view);const edit=e.target.closest('[data-edit]');if(edit)openForm(anime.find(a=>a.id===edit.dataset.edit));const ep=e.target.closest('[data-ep]');if(ep){const a=anime.find(x=>x.id===ep.dataset.ep);a.episode++;if(a.total&&a.episode>=a.total){a.episode=a.total;a.status='completed';toast('Completed — well done!');}else toast('Episode progress updated');persist();}});
['addTopBtn','emptyAddBtn'].forEach(id=>$(id).addEventListener('click',()=>openForm()));
$('exploreBtn').addEventListener('click',()=>view('all'));
$('animeForm').addEventListener('submit',e=>{e.preventDefault();const id=$('animeId').value;const a={id:id||'a'+Date.now(),title:$('animeTitle').value.trim(),status:$('animeStatus').value,priority:$('animePriority').value,episode:Number($('animeEpisode').value)||0,total:Number($('animeTotal').value)||0,poster:$('animePoster').value.trim(),note:$('animeNote').value.trim(),favourite:$('animeFavourite').checked};if(!a.title)return;if(id)anime=anime.map(x=>x.id===id?a:x);else anime.unshift(a);$('animeDialog').close();persist();toast(id?'Anime updated':'Anime added');});
$('deleteAnimeBtn').addEventListener('click',()=>{const id=$('animeId').value;if(confirm('Delete this anime from your collection?')){anime=anime.filter(a=>a.id!==id);$('animeDialog').close();persist();toast('Anime deleted');}});
$('searchInput').addEventListener('input',render);$('statusFilter').addEventListener('change',render);
$('exportBtn').addEventListener('click',exportData);
$('shareBtn').addEventListener('click',()=>{exportData();toast('Collection exported. Sharing link sync will be added with cloud setup.');});
function exportData(){const blob=new Blob([JSON.stringify({app:'Anime Hub',version:1,anime},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='anime-hub-collection.json';a.click();URL.revokeObjectURL(url);}
$('importInput').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{const data=JSON.parse(await f.text());const incoming=Array.isArray(data)?data:data.anime;if(!Array.isArray(incoming))throw Error();anime=incoming;persist();toast('Collection imported');}catch{toast('That file is not a valid Anime Hub export');}e.target.value='';});
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();
