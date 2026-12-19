const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {Chess}=require('chess.js');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const Rules=require('../rules');
const {engine,app,buildTop3,parseMultipvInfo}=require('../server');
const initialFen=new Chess().fen();
const {levels}=Rules;
const mate2='7k/8/5K2/8/8/8/8/1Q6 w - - 0 1';
const mate3='7k/8/4K3/8/8/8/8/1Q6 w - - 0 1';
function history(text){
    const g=new Chess();
    const moves=text.split(' ').map(m=>Rules.uci(g.move(m)));
    return {initialFen,moves,fen:g.fen()};
}
const fast=[
    [history('e4 e5 Bc4 Nc6 Qh5 Nf6'),'Qxf7#'],
    [history('f3 e5 g4'),'Qh4#'],
    [{fen:'7k/5P2/6K1/8/8/8/8/8 w - - 0 1'},'f8=Q#']
];
const context=vm.createContext({Chess,Rules,performance,importScripts(){},self:{}});
vm.runInContext(readFileSync('worker.js','utf8'),context);
function local(pos,maxDepth,timeLimitMs=1000){
    return context.run({...pos,maxDepth,timeLimitMs});
}
test('Unidade • UCI com as duas cores, limites e bestmove diferente',()=>{
    for(const sign of [1,-1]){
        const parse=s=>parseMultipvInfo(`info depth 8 seldepth 25 multipv 1 score ${s} pv e2e4`,sign);
        const info=parse('mate -3');
        assert.equal(info.mate,-3*sign);
        assert.equal(info.mateUci,-3);
        assert.equal(parse('cp 30').scoreCp,30*sign);
        assert.equal(parse('mate 0').mate,null);
        assert.equal(parse('cp 55 lowerbound'),null);
        const [best]=buildTop3(initialFen,new Map(),'d2d4');
        assert.equal(best.mate,null);
        assert.deepEqual(best.pv,['d2d4']);
        const [complete]=buildTop3(initialFen,new Map([[1,info]]),'d2d4');
        assert.equal(complete.uci,'e2e4');
        assert.equal(complete.mate,-3*sign);
    }
    for(const score of [99997,-99996,55]) assert.equal(context.adjust(context.adjust(score,2),-2),score);
});
test('Unidade • prioridade do mate mais curto e da defesa mais longa',()=>{
    const lines=new Map(['e2e4','d2d4','c2c4'].map((m,i)=>[i+1,{pv:[m],mateUci:[5,null,2][i],mate:[5,null,2][i],scoreCp:i===1?900:null}]));
    assert.deepEqual(buildTop3(initialFen,lines,'e2e4').map(m=>m.uci),['c2c4','e2e4','d2d4']);
    for(const item of lines.values()) item.mate=item.mateUci=-item.mateUci||-1;
    assert.equal(buildTop3(initialFen,lines,'c2c4')[0].uci,'e2e4');
});
test('Regras • repetição, roque, en passant, afogamento, material, 50 lances e FEN',()=>{
    const repeated=history('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8');
    assert.match(Rules.result(Rules.reconstruct(repeated)),/repetição/);
    assert.match(local(repeated,30).reason,/repetição/);
    assert.throws(()=>Rules.reconstruct({...repeated,fen:initialFen}));
    assert.throws(()=>Rules.position('8/8/8/8/8/8/8/8 w - - 0 1'));
    assert.throws(()=>Rules.position('7k/8/8/8/8/8/8/4K3 w K - 0 1'));
    assert.equal(Rules.reconstruct(history('e4 e5 Nf3 Nc6 Bc4 Nf6 O-O')).get('f1').type,'r');
    assert.equal(Rules.reconstruct(history('e4 a6 e5 d5 exd6')).get('d5'),null);
    for(const [fen,reason] of [['7k/5K2/6Q1/8/8/8/8/8 b - - 0 1',/afogamento/],
        ['7k/8/8/8/8/8/8/K7 b - - 0 1',/insuficiente/],[mate2.replace(' 0 1',' 100 1'),/50 lances/]]){
        assert.match(local({fen},8).reason,reason);
    }
});
test('Worker • mate imediato nos oito níveis, prazo insuficiente e única defesa',()=>{
    for(const [pos,san] of fast) for(const d of levels) assert.equal(local(pos,d).topMoves[0].move.san,san);
    assert.equal(local({fen:initialFen},30,0).topMoves.length,0);
    assert.equal(local({fen:mate2.replace(' w ',' b ')},30).topMoves[0].move.san,'Kg8');
});
test('Worker • quiescência em xeque inclui bloqueio sem captura',()=>{
    const g=new Chess('r7/8/8/8/8/8/2k5/K1B5 w - - 0 1');
    assert.deepEqual(g.moves(),['Ba3']);
    vm.runInContext('deadline=performance.now()+2000;nodes=0',context);
    const r=context.search(g,0,-Infinity,Infinity,0);
    assert.deepEqual([...r.pv],['Ba3','Rxa3#']);
    assert.equal(r.score,-99998);
});
test('Final • Qg6 e Kf7 afogam; ataque Qxf7+ sem apoio perde a dama',()=>{
    for(const m of ['Qg6','Kf7']){
        const g=new Chess(mate2);
        assert.ok(g.move(m));
        assert.ok(g.in_stalemate());
    }
    const pos=history('e4 e5 Qh5 Nc6');
    const g=Rules.reconstruct(pos);
    assert.ok(g.move('Qxf7+'));
    assert.equal(g.move('Kxf7').captured,'q');
    assert.notEqual(local(pos,4,1500).topMoves[0].move.san,'Qxf7+');
});

// Prova independente: em cada nó das pretas todas as defesas precisam perder.
function forced(g,left){
    const moves=g.moves();
    if(g.turn()==='w' && left===1) return moves.some(s=>s.endsWith('#'));
    if(!moves.length) return g.turn()==='b'&&g.in_check();
    const branch=m=>{
        g.move(m);
        const win=forced(g,left-1);
        g.undo();
        return win;
    };
    return g.turn()==='w'?moves.some(branch):moves.every(branch);
}
test('Worker • mates em 2 e 3 contra todas as defesas; evita afogamento',()=>{
    for(const [fen,n] of [[mate2,2],[mate3,3]]){
        const g=new Chess(fen);
        assert.ok(!forced(g,2*n-3));
        const r=local({fen},2*n-1,8000);
        const [best]=r.topMoves;
        assert.ok(g.move(best.move));
        assert.equal(best.score,100000-(2*n-1));
        assert.ok(forced(g,2*n-2));
    }
});

let server,url;
before(async()=>{
    server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    url=`http://127.0.0.1:${server.address().port}/api/`;
});
after(()=>{engine.shutdown();server.close();});
async function post(body,route='analisar'){
    const res=await fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    return {status:res.status,...await res.json()};
}
test('API • atalhos, histórico e posição terminal',async()=>{
    for(const [pos,san] of fast) for(const profundidade of levels){
        const r=await post({...pos,profundidade});
        assert.equal(r.melhorLance?.san,san);
    }
    const repeated=history('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8');
    assert.match((await post(repeated)).estatisticas.motivo,/repetição/);
    assert.equal((await post({...repeated,fen:initialFen})).status,400);
    assert.equal((await post({},'parar')).status,400);
});
test('Stockfish real • UCI direto sem atalhos em todos os níveis',async()=>{
    for(const [pos,san] of fast.slice(0,2)) for(const profundidade of levels){
        const r=await engine.analyze({...pos,profundidade,tempoMs:500,multi:3});
        assert.equal(r.top3[0].san,san);
    }
});
test('Stockfish real • menor mate e maior resistência, MultiPV e tempo curto',async()=>{
    for(const [fen,n] of [[mate2,2],[mate3,3]]){
        const r=await post({fen,profundidade:16,tempoMs:1500});
        assert.equal(r.top3.length,3);
        assert.equal(r.top3[0].mate,n);
        const g=new Chess(fen);
        assert.ok(g.move(r.top3[0].san));
        assert.ok(forced(g,2*n-2));
    }
    const fen='6k1/8/5K2/5Q2/8/8/8/8 b - - 0 1';
    const loss=await post({fen,profundidade:18,tempoMs:2000});
    assert.deepEqual(loss.top3.map(x=>[x.san,x.mateUci]),[['Kh8',-2],['Kf8',-1]]);
    const g=new Chess(fen);
    for(const move of g.moves()){
        g.move(move);
        assert.equal(forced(g,1),move==='Kf8');
        assert.ok(forced(g,3));
        g.undo();
    }
    assert.equal(local({fen},6,5000).topMoves[0].move.san,'Kh8');
    const r=await post({fen:initialFen,profundidade:30,tempoMs:100});
    assert.equal(r.top3.length,3);
    assert.ok(new Chess().move(r.melhorLance.san));
    assert.ok(r.estatisticas.profundidade<30);
});
test('Stockfish real • cancelar A preserva B e drena bestmove',async()=>{
    const id={gameId:'partida',search:2,session:'A'};
    const started=new Promise(resolve=>{
        function info(line){ if(line.startsWith('info depth')){engine.off('line',info);resolve();} }
        engine.on('line',info);
    });
    const a=post({...id,fen:initialFen,profundidade:30,tempoMs:3000});
    await started;
    const b=post({...id,session:'B',fen:initialFen,profundidade:4});
    assert.equal((await post(id,'parar')).cancelados,1);
    assert.equal((await a).status,409);
    assert.equal((await b).top3.length,3);
});
