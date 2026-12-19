(() => {
  'use strict';
  const $fb = id => document.getElementById(id);
  const fbState = { items: [], selected: null, role: 'user', permissions: [], ownIds: new Set(), votes: new Set(), voteCounts: new Map(), commentCounts: new Map(), comments: [], events: [], authors: new Map(), loading: false };
  const fbStatus = {
    new:'New', under_review:'Under review', needs_information:'Needs information',
    awaiting_owner:'Awaiting Owner decision', approved:'Approved',
    in_development:'In development', completed:'Completed', declined:'Declined', deferred:'Deferred'
  };
  const fbCategory = {feature:'Feature idea',bug:'Bug report',community:'Community',other:'Other'};
  const fbRole = {admin:'Administrator',developer:'Developer',moderator:'Moderator'};
  const fbFinal = ['approved','in_development','completed','declined','deferred'];
  const fbDb = () => window.animeHubCloud;
  const fbUser = () => window.animeHubCurrentUser || null;
  const fbOwner = () => fbState.role === 'owner';
  const fbCanManage = post => fbOwner() || fbState.permissions.includes('feedback.review_all') || (fbState.role === post.assigned_role && fbState.permissions.includes('feedback.review_assigned'));
  const fbCanRoute = () => fbOwner() || fbState.permissions.includes('feedback.route');
  const fbText = (tag, cls, value) => { const el=document.createElement(tag); if(cls)el.className=cls; el.textContent=value ?? ''; return el; };
  const fbButton = (label, cls, action) => { const b=fbText('button',cls,label); b.type='button'; b.addEventListener('click',action); return b; };
  const fbDate = value => value ? new Date(value).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}) : '';
  const fbSetStatus = (message, error=false) => { const el=$fb('feedbackMessage'); if(el){el.textContent=message||'';el.dataset.state=error?'error':'ok';} };
  const fbEsc = value => String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fbRoleLabel = role => fbRole[role] || 'Owner';
  const fbPostStatus = status => fbStatus[status] || status;
  const fbPostSummary = post => post.body.length > 180 ? post.body.slice(0,177)+'…' : post.body;

  async function loadAnimeHubFeedback(force=false) {
    const section=$fb('feedbackSection');
    if(!section || (typeof currentView!=='undefined' && currentView!=='feedback')) return;
    const db=fbDb(), user=fbUser();
    if(!db || !user) { renderFeedbackGuest(); return; }
    if(fbState.loading && !force) return;
    fbState.loading=true;
    fbSetStatus('Loading the community feedback hub…');
    try {
      const roleResult=await db.rpc('anime_hub_current_role_access');
      if(roleResult.error)throw roleResult.error;
      fbState.role=roleResult.data?.role || 'user';
      fbState.permissions=Array.isArray(roleResult.data?.permissions)?roleResult.data.permissions:[];
      const [postsResult,myStateResult]=await Promise.all([
        db.from('anime_hub_feedback_posts').select('id,title,body,category,visibility,assigned_role,status,owner_decision_note,created_at,updated_at').order('updated_at',{ascending:false}).limit(100),
        db.rpc('anime_hub_feedback_my_state')
      ]);
      if(postsResult.error) throw postsResult.error;
      if(myStateResult.error) throw myStateResult.error;
      fbState.items=postsResult.data||[];
      fbState.ownIds=new Set(myStateResult.data?.my_post_ids||[]);
      fbState.votes=new Set(myStateResult.data?.my_vote_post_ids||[]);
      const ids=fbState.items.map(p=>p.id);
      fbState.authors=new Map();
      if(ids.length && (fbState.role==='owner' || fbState.permissions.includes('feedback.review_all') || fbState.permissions.includes('feedback.review_assigned'))){
        const authorsResult=await db.rpc('anime_hub_feedback_author_details',{p_post_ids:ids});
        if(authorsResult.error) throw authorsResult.error;
        (authorsResult.data||[]).forEach(author=>fbState.authors.set(author.post_id,author.username||''));
      }
      fbState.voteCounts=new Map(); fbState.commentCounts=new Map();
      if(ids.length){
        const [votes,comments]=await Promise.all([
          db.from('anime_hub_feedback_votes').select('post_id').in('post_id',ids),
          db.from('anime_hub_feedback_comments').select('post_id,is_internal').in('post_id',ids)
        ]);
        if(votes.error) throw votes.error;
        if(comments.error) throw comments.error;
        (votes.data||[]).forEach(v=>fbState.voteCounts.set(v.post_id,(fbState.voteCounts.get(v.post_id)||0)+1));
        (comments.data||[]).forEach(c=>{if(!c.is_internal)fbState.commentCounts.set(c.post_id,(fbState.commentCounts.get(c.post_id)||0)+1);});
      }
      renderFeedbackHub();
      fbSetStatus(fbState.items.length+' feedback '+(fbState.items.length===1?'item':'items')+' loaded.');
      if(fbState.selected && !fbState.items.some(p=>p.id===fbState.selected.id)) fbState.selected=null;
      if(fbState.selected) await openFeedbackItem(fbState.selected.id);
    } catch(error) {
      console.error('MUGENATE feedback:',error);
      fbSetStatus('Could not load feedback: '+(error.message||'Please try again.'),true);
    } finally { fbState.loading=false; }
  }

  function renderFeedbackGuest(){
    const root=$fb('feedbackHubContent'); if(!root)return;
    root.replaceChildren();
    const card=fbText('section','feedback-login-card','');
    card.append(fbText('div','eyebrow','MEMBER COMMUNITY'));
    card.append(fbText('h2','', 'Sign in to join the conversation.'));
    card.append(fbText('p','', 'The Feedback & Ideas Hub is a member space. Sign in or create an account to submit suggestions, vote, comment and follow progress.'));
    card.append(fbButton('Sign in / Create account','primary-button',()=>{$fb('guestSignInBtn')?.click();}));
    root.append(card);
    fbSetStatus('Guest browsing is available, but feedback submissions are for signed-in members.');
  }

  function renderFeedbackHub(){
    const root=$fb('feedbackHubContent'); if(!root)return;
    root.replaceChildren();
    const user=fbUser();
    if(!user){renderFeedbackGuest();return;}
    const form=document.createElement('form'); form.className='feedback-submit-card'; form.id='feedbackSubmitForm';
    const intro=document.createElement('div'); intro.className='feedback-section-heading';
    intro.append(fbText('div','eyebrow','HELP SHAPE MUGENATE'),fbText('h2','', 'Share an idea. Improve MUGENATE.'),fbText('p','', 'Your suggestions go to the staff role best placed to review them. The Owner makes every final development decision.'));
    form.append(intro);
    const fields=document.createElement('div'); fields.className='feedback-form-grid';
    const titleWrap=fbText('label','feedback-field','Title');
    const title=document.createElement('input'); title.name='title'; title.required=true; title.minLength=5; title.maxLength=120; title.placeholder='What would you like to see?'; titleWrap.append(title);
    const categoryWrap=fbText('label','feedback-field','Category');
    const category=document.createElement('select'); category.name='category';
    [['feature','Feature idea'],['bug','Bug report'],['community','Community'],['other','Other']].forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;category.append(o);}); const routingHint=fbText('small','feedback-routing-hint','Feature ideas → Administrator');
    const updateRoutingHint=()=>{routingHint.textContent=category.value==='bug'?'Bug reports → Developer':category.value==='community'?'Community matters → Moderator':'Feature and general ideas → Administrator';};
    category.addEventListener('change',updateRoutingHint);categoryWrap.append(category,routingHint);
    const bodyWrap=fbText('label','feedback-field feedback-field-wide','Tell us more');
    const body=document.createElement('textarea'); body.name='body'; body.required=true; body.minLength=20; body.maxLength=5000; body.rows=4; body.placeholder='Explain the idea, what problem it solves or how you reproduced the issue…'; bodyWrap.append(body);
    fields.append(titleWrap,categoryWrap,bodyWrap); form.append(fields);
    const footer=document.createElement('div'); footer.className='feedback-form-footer';
    const visibilityWrap=fbText('label','feedback-visibility','');
    const visibility=document.createElement('select'); visibility.name='visibility';
    [['public','Public suggestion — visible to members'],['private','Private report — visible only to you, the assigned staff role and Owner']].forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;visibility.append(o);});
    visibilityWrap.append(fbText('span','','Who can see this?'),visibility);
    const submit=fbText('button','primary-button','Submit for review'); submit.type='submit';
    footer.append(visibilityWrap,submit); form.append(footer);
    form.addEventListener('submit',submitFeedback); root.append(form);

    const board=document.createElement('section'); board.className='feedback-board';
    const boardHead=document.createElement('div'); boardHead.className='feedback-board-heading';
    const headCopy=document.createElement('div'); headCopy.append(fbText('div','eyebrow','COMMUNITY IDEAS'),fbText('h2','', 'Feedback board'),fbText('p','', 'Vote for suggestions you support and follow their progress.'));
    const tools=document.createElement('div'); tools.className='feedback-board-tools';
    const filter=document.createElement('select'); filter.id='feedbackFilter';
    [['all','All visible'],['popular','Most votes'],['mine','My submissions'],['owner','Awaiting Owner decision'],['queue','My staff queue']].forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;filter.append(o);});
    if(fbState.role==='user') filter.querySelector('option[value="queue"]').remove();
    if(!fbOwner()) filter.querySelector('option[value="owner"]').remove();
    filter.addEventListener('change',renderFeedbackList);
    tools.append(filter,fbButton('Refresh','subtle-button',()=>loadAnimeHubFeedback(true)));
    boardHead.append(headCopy,tools); board.append(boardHead);
    const list=fbText('div','feedback-list',''); list.id='feedbackList'; board.append(list); root.append(board);
    renderFeedbackList();
    const detail=fbText('section','feedback-detail',''); detail.id='feedbackDetail'; detail.hidden=true; root.append(detail);
  }

  function renderFeedbackList(){
    const list=$fb('feedbackList'); if(!list)return;
    list.replaceChildren();
    const user=fbUser(), filter=$fb('feedbackFilter')?.value||'all';
    let items=[...fbState.items];
    if(filter==='popular')items.sort((a,b)=>(fbState.voteCounts.get(b.id)||0)-(fbState.voteCounts.get(a.id)||0));
    if(filter==='mine')items=items.filter(p=>fbState.ownIds.has(p.id));
    if(filter==='owner')items=items.filter(p=>p.status==='awaiting_owner');
    if(filter==='queue')items=items.filter(p=>fbCanManage(p));
    if(!items.length){list.append(fbText('p','feedback-empty',filter==='mine'?'You have not submitted any ideas yet.':'Nothing to show here just yet.'));return;}
    items.forEach(post=>{
      const card=document.createElement('article'); card.className='feedback-card';
      const top=document.createElement('div'); top.className='feedback-card-top';
      const meta=fbText('div','feedback-card-meta',fbCategory[post.category]||'Feedback');
      meta.append(fbText('span','feedback-route-tag','To '+fbRoleLabel(post.assigned_role)));
      if(post.visibility==='private')meta.append(fbText('span','feedback-private-tag','PRIVATE'));
      top.append(meta,fbText('span','feedback-status status-'+post.status,fbPostStatus(post.status)));
      const title=fbText('button','feedback-card-title',post.title); title.type='button'; title.addEventListener('click',()=>openFeedbackItem(post.id));
      const summary=fbText('p','feedback-card-summary',fbPostSummary(post));
      const foot=document.createElement('div'); foot.className='feedback-card-footer';
      const authorName=fbState.authors.get(post.id);
      const submitter=fbState.ownIds.has(post.id)?'You':(authorName?'@'+authorName:'Member');
      const left=fbText('span','', submitter+' · '+fbDate(post.created_at));
      const right=fbText('span','', (fbState.voteCounts.get(post.id)||0)+' votes · '+(fbState.commentCounts.get(post.id)||0)+' comments');
      foot.append(left,right);
      const actions=document.createElement('div'); actions.className='feedback-card-actions';
      if(post.visibility==='public'){
        const vote=fbButton((fbState.votes.has(post.id)?'♥ Voted':'♡ Vote')+' · '+(fbState.voteCounts.get(post.id)||0),'feedback-vote-button'+(fbState.votes.has(post.id)?' is-voted':''),()=>toggleFeedbackVote(post));
        actions.append(vote);
      }
      actions.append(fbButton('View discussion →','feedback-open-button',()=>openFeedbackItem(post.id)));
      card.append(top,title,summary,foot,actions); list.append(card);
    });
  }

  async function submitFeedback(event){
    event.preventDefault();
    const form=event.currentTarget, button=form.querySelector('button[type="submit"]'), user=fbUser(), db=fbDb();
    if(!user||!db)return;
    const data=new FormData(form);
    const category=data.get('category');
    button.disabled=true;button.textContent='Submitting…';
    try{
      const {error}=await db.from('anime_hub_feedback_posts').insert({
        author_id:user.id,title:String(data.get('title')||'').trim(),body:String(data.get('body')||'').trim(),
        category,visibility:data.get('visibility'),
        assigned_role:category==='bug'?'developer':category==='community'?'moderator':'admin'
      });
      if(error)throw error;
      form.reset(); fbSetStatus('Thanks — your submission has been sent to the relevant staff queue.');
      await loadAnimeHubFeedback(true);
    }catch(error){fbSetStatus(error.message||'Your feedback could not be submitted.',true);}
    finally{button.disabled=false;button.textContent='Submit for review';}
  }

  async function toggleFeedbackVote(post){
    const db=fbDb(),user=fbUser(); if(!db||!user)return;
    try{
      if(fbState.votes.has(post.id)){
        const {error}=await db.rpc('anime_hub_feedback_remove_vote',{p_post_id:post.id});if(error)throw error;
      }else{
        const {error}=await db.from('anime_hub_feedback_votes').insert({post_id:post.id,user_id:user.id});if(error)throw error;
      }
      await loadAnimeHubFeedback(true);
    }catch(error){fbSetStatus(error.message||'Vote could not be saved.',true);}
  }

  async function openFeedbackItem(id){
    const post=fbState.items.find(p=>p.id===id); if(!post)return;
    fbState.selected=post;
    const detail=$fb('feedbackDetail'); if(!detail)return;
    detail.hidden=false;detail.replaceChildren();
    detail.append(fbText('div','eyebrow','FEEDBACK DISCUSSION'));
    const header=document.createElement('div');header.className='feedback-detail-heading';
    const copy=document.createElement('div');copy.append(fbText('h2','',post.title),fbText('p','',fbCategory[post.category]+' · To '+fbRoleLabel(post.assigned_role)+' · '+fbPostStatus(post.status)+' · '+fbDate(post.created_at)));
    header.append(copy,fbButton('Close','subtle-button',()=>{detail.hidden=true;fbState.selected=null;}));detail.append(header);
    if(fbState.authors.has(post.id)){
      const authorName=fbState.authors.get(post.id);
      detail.append(fbText('p','feedback-submitter','Submitted by '+(authorName?'@'+authorName:'Member')));
    }
    detail.append(fbText('p','feedback-detail-body',post.body));
    if(post.owner_decision_note)detail.append(fbText('p','feedback-owner-note','Owner decision: '+post.owner_decision_note));
    const db=fbDb();
    const [{data:comments,error:commentsError},{data:events,error:eventsError}]=await Promise.all([
      db.from('anime_hub_feedback_comments').select('id,post_id,body,is_internal,created_at').eq('post_id',id).order('created_at',{ascending:true}),
      db.from('anime_hub_feedback_events').select('id,event_type,from_status,to_status,note,created_at').eq('post_id',id).order('created_at',{ascending:true})
    ]);
    if(commentsError)throw commentsError;if(eventsError)throw eventsError;
    fbState.comments=comments||[];fbState.events=events||[];
    const discussion=document.createElement('section');discussion.className='feedback-discussion';
    discussion.append(fbText('h3','', 'Discussion & staff notes'));
    if(!fbState.comments.length)discussion.append(fbText('p','feedback-empty','No comments yet. Start the conversation.'));
    fbState.comments.forEach(comment=>{
      const item=document.createElement('article');item.className='feedback-comment'+(comment.is_internal?' feedback-internal-note':'');
      const label=comment.is_internal?'Staff-only note':'Member';
      item.append(fbText('div','feedback-comment-meta',label+' · '+fbDate(comment.created_at)),fbText('p','',comment.body));discussion.append(item);
    });
    const canManage=fbCanManage(post);
    const commentForm=document.createElement('form');commentForm.className='feedback-comment-form';
    const input=document.createElement('textarea');input.name='body';input.required=true;input.minLength=2;input.maxLength=2000;input.rows=3;input.placeholder=canManage?'Add a reply or staff note…':'Add to the discussion…';
    commentForm.append(input);
    if(canManage){const wrap=fbText('label','feedback-internal-toggle','');const check=document.createElement('input');check.type='checkbox';check.name='internal';wrap.append(check,fbText('span','','Staff-only note'));commentForm.append(wrap);}
    const send=fbText('button','primary-button','Post comment');send.type='submit';commentForm.append(send);
    commentForm.addEventListener('submit',async e=>{
      e.preventDefault();send.disabled=true;
      try{
        const {error}=await db.from('anime_hub_feedback_comments').insert({post_id:id,author_id:fbUser().id,body:input.value.trim(),is_internal:!!commentForm.elements.internal?.checked});
        if(error)throw error;
        await openFeedbackItem(id);await loadAnimeHubFeedback(true);
      }catch(error){fbSetStatus(error.message||'Comment could not be posted.',true);send.disabled=false;}
    });
    discussion.append(commentForm);detail.append(discussion);
    if(canManage)renderFeedbackStaffControls(detail,post);
    const timeline=document.createElement('section');timeline.className='feedback-timeline';timeline.append(fbText('h3','', 'Progress history'));
    (fbState.events||[]).forEach(ev=>{
      const row=document.createElement('div');row.className='feedback-timeline-item';
      const text=ev.event_type==='submitted'?'Suggestion submitted':ev.event_type==='routed'?(ev.note||'Submission routed'):ev.event_type==='commented'?(ev.note||'Comment added'):'Status changed: '+fbPostStatus(ev.from_status)+' → '+fbPostStatus(ev.to_status);
      row.append(fbText('span','',text),fbText('time','',fbDate(ev.created_at)));timeline.append(row);
    });
    detail.append(timeline);
  }

  function renderFeedbackStaffControls(detail,post){
    const panel=document.createElement('section');panel.className='feedback-staff-controls';
    panel.append(fbText('h3','',fbOwner()?'Owner decision centre':'Staff review tools'));
    panel.append(fbText('p','',fbOwner()?'You have final authority. Staff recommendations never approve development by themselves.':'You can review this submission and send your recommendation to the Owner.'));
    const form=document.createElement('form');form.className='feedback-staff-form';
    const statusWrap=fbText('label','feedback-field','Update status');
    const status=document.createElement('select');status.name='status';
    const options=fbOwner()
      ? [['under_review','Under review'],['needs_information','Needs information'],['awaiting_owner','Awaiting Owner decision'],['approved','Approved'],['deferred','Deferred'],['declined','Declined'],['in_development','In development'],['completed','Completed']]
      : [['under_review','Under review'],['needs_information','Needs information'],['awaiting_owner','Send to Owner for decision']];
    options.forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;status.append(o);});status.value=post.status==='new'?'under_review':(options.some(o=>o[0]===post.status)?post.status:'awaiting_owner');statusWrap.append(status);form.append(statusWrap);
    const noteWrap=fbText('label','feedback-field','Note (optional)');
    const note=document.createElement('textarea');note.name='note';note.rows=2;note.maxLength=1000;note.placeholder=fbOwner()?'Add a member-facing decision explanation…':'Add context for the Owner…';noteWrap.append(note);form.append(noteWrap);
    if(fbCanRoute()){
      const routeWrap=fbText('label','feedback-field','Route to role');
      const route=document.createElement('select');route.name='route';
      Object.entries(fbRole).forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;route.append(o);});route.value=post.assigned_role;routeWrap.append(route);
      form.append(routeWrap);
      const routeBtn=fbText('button','subtle-button','Save routing');routeBtn.type='button';routeBtn.addEventListener('click',async()=>{
        routeBtn.disabled=true;try{const {error}=await fbDb().rpc('anime_hub_feedback_route_post',{p_post_id:post.id,p_role:route.value,p_note:fbOwner()?'Owner changed routing':'Administrator changed routing'});if(error)throw error;await loadAnimeHubFeedback(true);await openFeedbackItem(post.id);fbSetStatus('Feedback routing updated.');}catch(e){fbSetStatus(e.message||'Could not update routing.',true);routeBtn.disabled=false;}
      });form.append(routeBtn);
    }
    const save=fbText('button','primary-button',fbOwner()?'Save Owner decision':'Save review update');save.type='submit';form.append(save);
    form.addEventListener('submit',async e=>{
      e.preventDefault();save.disabled=true;
      try{const {error}=await fbDb().rpc('anime_hub_feedback_update_status',{p_post_id:post.id,p_status:status.value,p_note:note.value.trim()});if(error)throw error;await loadAnimeHubFeedback(true);await openFeedbackItem(post.id);fbSetStatus(fbOwner()?'Owner decision saved.':'Review update saved.');}
      catch(error){fbSetStatus(error.message||'Status could not be updated.',true);save.disabled=false;}
    });
    panel.append(form);detail.append(panel);
  }

  document.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target:null;if(!target)return;
    const nav=target.closest('[data-view="feedback"],a[href*="view=feedback"]');
    if(nav){event.preventDefault();event.stopImmediatePropagation();if(typeof navigateHubView==='function')navigateHubView('feedback');}
  },true);

  window.loadAnimeHubFeedback=loadAnimeHubFeedback;
  window.addEventListener('animehub-supabase-ready',()=>{if(typeof currentView!=='undefined'&&currentView==='feedback')loadAnimeHubFeedback(true);});
  window.addEventListener('animehub-session-updated',()=>{
    if(typeof currentView!=='undefined'&&currentView==='feedback'){
      if(fbUser())loadAnimeHubFeedback(true); else renderFeedbackGuest();
    }
  });
  if(typeof currentView!=='undefined'&&currentView==='feedback')loadAnimeHubFeedback(true);
})();
