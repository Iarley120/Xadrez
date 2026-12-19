'use strict';
const el=id=>document.getElementById(id);
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
const session=uid();
const opponentTurn=()=>playerColor!==game.turn();
const canMove=()=>!game.game_over();
const nameOf=c=>c==='w'?'Brancas':'Pretas';
const level=()=>Number(el('engine-depth').value);
const budget=()=>Number(el('engine-time-limit').value)||3000;
let gameId=uid(),initialFen=game.fen(),active=null,paused=false,token=0;
let lastScore=null;
const snapshot=()=>({fen:game.fen(),initialFen,moves:game.history({verbose:true}).map(Rules.uci)});
const post=(route,body,signal)=>fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal});

function cancel(reset=false){
    token++;
    if(active){
        active.worker?.terminate();
        active.controller?.abort();
        if(active.controller) post(reset?'nova-partida':'parar',active.id).catch(()=>{});
        clearTimeout(active.timer);
    }
    active=null;
    isCalculating=false;
}

function stopEngineSearch(){
    triggerEngineAnalysis(!paused);
}

function updateStatusHeaders(){
    const end=Rules.result(game);
    const turn=game.turn(),side=nameOf(turn);
    const bottom=boardOrientation;
    const label=c=>`${playerColor===c?'Você':'Oponente'} (${nameOf(c)})`;
    el('player-label').textContent=label(bottom);
    el('opponent-label').textContent=label(bottom==='w'?'b':'w');
    for(const [id,visible] of [['player',bottom===turn],['opponent',bottom!==turn]]){
        const badge=el('turn-badge-'+id);
        badge.textContent='Vez de jogar';
        badge.classList.toggle('hidden',!visible||!!end||paused);
    }
    const title=el('banner-title');
    const waiting=!end && !paused && opponentTurn();
    el('dynamic-turn-banner').style.backgroundColor=waiting?'#33240c':end||paused?'#172033':'';
    el('dynamic-turn-banner').style.borderColor=waiting?'#a16b16':end||paused?'#475569':'';
    el('banner-icon-box').firstElementChild.className='fa-solid '+(end?'fa-flag-checkered':paused?'fa-pause':waiting?'fa-hand-pointer':'fa-bullseye');
    title.textContent=end?'Fim de jogo':paused?'Pausado':opponentTurn()?'Vez do oponente':'Sua vez';
    title.style.color=end?'#e2e8f0':paused?'#fda4af':opponentTurn()?'#fcd34d':'#6ee7b7';
    el('banner-subtitle').textContent=end||(paused?'Use Retomar para continuar.':
        `${side}${game.in_check()?' em xeque':''} • `+(currentBestMove?`Sugestão: ${currentBestMove.san}`:
        opponentTurn()?'Registre a jogada do oponente no tabuleiro.':isCalculating?'Calculando variantes…':'Selecione uma peça.'));
    el('banner-quick-apply').classList.toggle('hidden',!currentBestMove);
    el('banner-quick-apply').disabled=el('btn-apply-best').disabled=!suggestionValid();
    el('btn-stop-engine').disabled=!!end||(!isCalculating&&!paused);
    el('btn-stop-engine').textContent=paused?'Retomar':'Parar';
    el('engine-thinking').classList.toggle('hidden',!isCalculating);
    el('recommendation-box').classList.toggle('hidden',!currentBestMove);
    el('gm-analyst-report').classList.toggle('hidden',!currentBestMove);
    el('top-moves-list').parentElement.classList.toggle('hidden',!currentBestMove);
    el('pv-line').parentElement.classList.toggle('hidden',!currentBestMove);
    el('opponent-turn-alert').classList.toggle('hidden',!!end||!opponentTurn());
    updateEvalBar(lastScore);
}

function triggerEngineAnalysis(stopped=false){
    const start=performance.now();
    paused=stopped;
    cancel();
    const end=Rules.result(game);
    const shouldSearch=!end&&!paused&&!opponentTurn();
    selectedSquare=previewMove=currentBestMove=secondBestMove=pendingPromotion=null;
    legalMovesForSelected=[];
    el('promotion-modal').classList.add('hidden');
    el('top-moves-list').replaceChildren();
    el('nodes-searched').textContent='';
    lastScore=null;
    el('metrics').textContent=end||(shouldSearch?`Prof. solicitada: ${level()} • até ${budget()} ms`:'');
    if(end) lastScore=game.in_checkmate()?(game.turn()==='w'?-1:1)*MATE_SCORE:0;
    isCalculating=shouldSearch;
    renderBoard();
    if(!shouldSearch){
        updateActiveEngineBadge(el('engine-mode').value==='own'?'Motor Próprio':'Stockfish');
        return;
    }
    const id={session,gameId,search:token};
    const job=active={id,...snapshot(),turn:game.turn(),start,
        maxDepth:level(),timeLimitMs:budget()};
    const local=el('engine-mode').value==='own';
    updateActiveEngineBadge(local?'Motor Próprio':'Stockfish');
    const fast=Rules.quick(game);
    if(fast.move){
        const score=fast.mate?fast.mate*(MATE_SCORE-1):null;
        queueMicrotask(()=>finalizeSearchResult(job,{motor:'Regras locais',reason:fast.reason,completedDepth:0,
            nodes:0,elapsed:Math.round(performance.now()-job.start),topMoves:[{move:fast.move,score,pv:[fast.move.san]}]}));
    }else if(local) runOwnEngineWorkerSearch(job);
    else runStockfishServerSearch(job);
}

function valid(job){
    return active===job && token===job.id.search && gameId===job.id.gameId && game.fen()===job.fen &&
        game.turn()===job.turn && !paused && !opponentTurn() && !game.game_over();
}
function fail(job){
    if(!valid(job)) return;
    stopEngineSearch();
    showToast('Sem resultado confiável. Use Retomar para tentar novamente.',true);
}
async function runStockfishServerSearch(job){
    const {fen,initialFen,moves,maxDepth,timeLimitMs,id}=job;
    job.controller=new AbortController();
    job.timer=setTimeout(()=>job.controller.abort(),timeLimitMs+1000);
    let result;
    try{
        const response=await post('analisar',{...id,fen,initialFen,moves,tempoMs:timeLimitMs,profundidade:maxDepth},job.controller.signal);
        const data=await response.json();
        if(!valid(job)) return;
        if(data.cancelada) return fail(job);
        if(!response.ok || data.fen!==fen || data.parado) throw Error();
        const topMoves=data.top3.map(item=>serverItemToEntry(fen,item)).filter(Boolean);
        if(!topMoves.length) throw Error();
        const stats=data.estatisticas;
        result={motor:data.motor,topMoves,completedDepth:stats.profundidade,reason:stats.motivo,
            nodes:stats.nos,nps:stats.nosPorSegundo,elapsed:stats.tempoGasto};
    }catch{
        if(!valid(job)) return;
        clearTimeout(job.timer);
        showToast('Stockfish indisponível. Tentando o motor local.',true);
        return runOwnEngineWorkerSearch(job);
    }
    finalizeSearchResult(job,result);
}

function runOwnEngineWorkerSearch(job){
    const {fen,initialFen,moves,maxDepth}=job;
    const timeLimitMs=job.timeLimitMs-(performance.now()-job.start);
    if(timeLimitMs<=0) return fail(job);
    updateActiveEngineBadge('Motor Próprio',!!job.controller);
    try{
        const worker=job.worker=new Worker('/worker.js');
        worker.onmessage=({data})=>{
            if(data.token===job.id.search) finalizeSearchResult(job,{...data,motor:'Motor Próprio'});
        };
        worker.onerror=()=>fail(job);
        job.timer=setTimeout(()=>fail(job),timeLimitMs+1200);
        worker.postMessage({fen,initialFen,moves,maxDepth,timeLimitMs,token:job.id.search});
    }catch{fail(job);}
}

function finalizeSearchResult(job,data){
    if(!valid(job)) return;
    const legal=new Set(game.moves({verbose:true}).map(Rules.uci));
    const topMoves=data.topMoves.filter(x=>legal.has(Rules.uci(x.move)));
    if(!topMoves.length) return fail(job);
    const best=topMoves[0];
    clearTimeout(job.timer);
    job.worker?.terminate();
    active=null;
    isCalculating=false;
    updateActiveEngineBadge(data.motor,!!job.worker && !!job.controller);
    lastScore=best.score;
    const unavailable='indisponível';
    const total=Math.round(performance.now()-job.start);
    const mate=Math.abs(lastScore)>=MATE_THRESHOLD?
        ` • ${lastScore>0?'Brancas':'Pretas'} dão mate em ${Math.ceil((MATE_SCORE-Math.abs(lastScore))/2)}`:'';
    el('metrics').textContent=`Prof. ${data.completedDepth??unavailable}/${job.maxDepth} • ${data.reason||unavailable} • ${data.motor} • busca ${data.elapsed??unavailable} ms • total ${total} ms • ${data.nodes??unavailable} nós • NPS ${data.nps??unavailable}${mate}`;
    const bookEntry=GM_OPENING_BOOK[job.fen.split(' ').slice(0,4).join(' ')]?.find(m=>m.san===best.move.san);
    currentBestMove={...best.move,job,score:best.score,pv:best.pv,bookInfo:bookEntry};
    secondBestMove=topMoves[1]?.move;
    updateTacticalUI({...data,topMoves,bookEntry,nps:data.nps??unavailable,nodes:data.nodes??unavailable,
        completedDepth:data.completedDepth??unavailable});
    renderBoard();
}

function suggestionValid(item=currentBestMove){
    const j=item?.job;
    return !!j && token===j.id.search && j.id.gameId===gameId && game.fen()===j.fen &&
        playerColor===j.turn && game.turn()===j.turn && !paused && canMove() &&
        game.moves({verbose:true}).some(m=>Rules.uci(m)===Rules.uci(item));
}
function replaceGame(g,id=uid()){
    cancel(true);
    game=g;
    gameId=id;
    initialFen=g.header().FEN||new Chess().fen();
    paused=false;
    triggerEngineAnalysis();
}
function resetGame(){ replaceGame(new Chess()); }
function undoLastMove(){
    if(!game.undo()) return showToast('Não há lances para desfazer.',true);
    triggerEngineAnalysis();
}
checkEnvironmentNotices();
triggerEngineAnalysis();
