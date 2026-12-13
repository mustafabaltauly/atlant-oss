import {validate} from './model.js';
import {rebaseBoards} from './sync-merge.js';

export function createBoardSync({apply, report, storage, request = fetch, draftKey='atlant-board-cloud-draft-v1',isBusy=()=>false}) {
 const key = draftKey;
 let revision = 0;
 let savedDraft = null;
 let pending = null;
 let phase = 'loading';
 let sending = false;
 let timer;
 let merging=false,pollTimer=null;

 try {
  savedDraft = storage.getItem(key);
  if (savedDraft) {
   const draft = JSON.parse(savedDraft);
   if (Number.isSafeInteger(draft.revision) && draft.revision >= 0) {
    pending = {revision:draft.revision, board:validate(draft.board),requestId:draft.requestId??crypto.randomUUID()};
   }
  }
 } catch {}

 function status(next) {
  phase = next;
  report(phase);
 }

 function retain(draft) {
  try {
   if (storage.getItem(key) !== savedDraft) return false;
   if (draft) {
    const next = JSON.stringify(draft);
    storage.setItem(key, next);
    savedDraft = next;
   } else {
    storage.removeItem(key);
    savedDraft = null;
   }
   return true;
  } catch { return false; }
 }

 function schedule(delay) {
  clearTimeout(timer);
  timer = setTimeout(send, delay);
 }

 async function call(options) {
  const response = await request('/api/board', {
   cache:'no-store', credentials:'same-origin', signal:AbortSignal.timeout(15000), ...options,
   headers:{...(typeof window!=='undefined'&&window.atlantSession?{'X-Atlant-CSRF':window.atlantSession.csrf}:{}),...options?.headers}
  });
  if (response.status === 409) return null;
  if (!response.ok) throw Error('Board request failed');
  const snapshot = await response.json();
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw Error('Invalid revision');
  return snapshot;
 }

 function matches(board, snapshot) {
  if (!snapshot) return false;
  const current = validate(snapshot);
  return board.rootId === current.rootId && JSON.stringify(board.nodes) === JSON.stringify(current.nodes);
 }

 async function load(discardDraft = false) {
  clearTimeout(timer);
  status('loading');
  try {
   const snapshot = await call();
   merging=snapshot.merge===true;
   if(merging&&!pollTimer){pollTimer=setInterval(refresh,5000);pollTimer.unref?.();}
   const board = snapshot.board === null ? null : validate(snapshot.board);
   revision = snapshot.revision;
   if (pending && !discardDraft && !matches(pending.board, board)) {
    apply(pending.board);
    if (pending.revision !== revision) {
     status('conflict');
     return;
    }
    status(retain(pending) ? 'saving' : 'memory');
    schedule(0);
   } else {
    if (pending) retain(null);
    pending = null;
    apply(board);
    status(board ? 'saved' : 'empty');
   }
  } catch {
   if (pending) apply(pending.board);
   status('unavailable');
  }
 }

 async function send() {
  if (!pending || sending || phase === 'conflict' || phase === 'loading' || phase === 'unavailable') return;
  const sent = pending;
  sending = true;
  try {
   let snapshot = await call({
    method:'PUT', headers:{'Content-Type':'application/json','Idempotency-Key':sent.requestId??crypto.randomUUID()}, body:JSON.stringify(sent)
   });
   if (!snapshot) {
    snapshot = await call();
    if (!matches(sent.board, snapshot.board)) {
     status('conflict');
     return;
    }
   }
   revision = snapshot.revision;
   if (sent === pending) {
    pending = null;
    retain(null);
    if(snapshot.board)apply(validate(snapshot.board));
    status('saved');
   } else {
    if(snapshot.board){
     try{pending.board=rebaseBoards(sent.board,pending.board,validate(snapshot.board));apply(pending.board);}
     catch{status('conflict');return;}
    }
    pending.revision = revision;
    pending.requestId=crypto.randomUUID();
    status(retain(pending) ? 'saving' : 'memory');
    schedule(0);
   }
  } catch {
   status(retain(pending) ? 'offline' : 'memory');
   schedule(4000);
  } finally {
   sending = false;
  }
 }

 async function refresh(){
  if(!merging||pending||sending||phase==='conflict'||phase==='loading'||isBusy()||typeof document!=='undefined'&&document.hidden)return;
  try{const snapshot=await call();if(pending||sending||isBusy())return;if(snapshot&&snapshot.revision!==revision){apply(validate(snapshot.board));revision=snapshot.revision;}if(phase==='waiting')status('saved');}
  catch{if(phase==='saved')status('waiting');}
 }

 return {
  load,
  canEdit:()=>!['loading','unavailable','conflict'].includes(phase),
  queue(board) {
   pending = {revision, board:validate(board),requestId:crypto.randomUUID()};
   status(retain(pending) ? 'saving' : 'memory');
   schedule(250);
  },
  flush:send,
  refresh,
  stop(){clearTimeout(timer);clearInterval(pollTimer);}
 };
}
