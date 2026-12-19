'use strict';
const {app,engine}=require('../server');
const {Chess}=require('chess.js');
const {levels}=require('../rules');
const {chromium}=require('playwright-core');
const fs=require('node:fs');
function after(moves){
    const g=new Chess();
    for(const san of moves.split(' ')) if(!g.move(san)) throw Error(san);
    return g.fen();
}
const cases=[
    {name:'Pastor',fen:after('e4 e5 Bc4 Nc6 Qh5 Nf6'),san:'Qxf7#',mate:1},
    {name:'Louco',fen:after('f3 e5 g4'),san:'Qh4#',mate:-1},
    {name:'Promoção',fen:'7k/5P2/6K1/8/8/8/8/8 w - - 0 1',mate:1},
    {name:'Mate em 2',fen:'7k/8/5K2/8/8/8/8/1Q6 w - - 0 1',mate:2},
    {name:'Mate em 3',fen:'7k/8/4K3/8/8/8/8/1Q6 w - - 0 1',mate:3},
    {name:'Resistência',fen:'6k1/8/5K2/5Q2/8/8/8/8 b - - 0 1',san:'Kh8',mate:2},
    {name:'Evitar sacrifício',fen:after('e4 e5 Qh5 Nc6'),avoid:'Qxf7+'},
    {name:'Inicial',fen:new Chess().fen(),control:true}
];
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
let server,browser;
async function main(){
    await engine.init();
    server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const page=await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/api/status`);
    const env={node:process.version,chrome:browser.version(),cpu:require('os').cpus()[0].model,stockfish:engine.name,
        threads:process.env.STOCKFISH_THREADS||2,hash:process.env.STOCKFISH_HASH||128};
    const log=[];
    for(const ms of [1000,5000]) for(const motor of ['Stockfish','Worker']) for(const depth of levels){
        const rows=[];
        for(const item of cases){
            const {fen}=item;
            const r=await page.evaluate(async({motor,fen,ms,depth})=>{
                const start=performance.now();
                let san,depthDone,mate,pv,reason;
                if(motor==='Stockfish'){
                    const response=await fetch('/api/analisar',{method:'POST',headers:{'Content-Type':'application/json'},
                        body:JSON.stringify({fen,tempoMs:ms,profundidade:depth})});
                    const data=await response.json();
                    if(!response.ok) throw Error(data.erro);
                    const best=data.top3[0];
                    san=best?.san;
                    mate=best?.mate;
                    pv=best?.pvSan;
                    depthDone=data.estatisticas.profundidade;
                    reason=data.estatisticas.motivo;
                }else{
                    const w=new Worker('/worker.js');
                    const data=await new Promise((resolve,reject)=>{
                        w.onmessage=e=>resolve(e.data);
                        w.onerror=e=>reject(Error(e.message));
                        w.postMessage({fen,timeLimitMs:ms,maxDepth:depth});
                    });
                    w.terminate();
                    const best=data.topMoves[0];
                    san=best?.move.san;
                    pv=best?.pv;
                    mate=Math.abs(best?.score)>=90000?Math.sign(best.score)*Math.ceil((100000-Math.abs(best.score))/2):null;
                    depthDone=data.completedDepth;
                    reason=data.reason;
                }
                return {san,mate,pv,depthDone,reason,elapsed:Math.round(performance.now()-start)};
            },{motor,fen,ms,depth});
            const legal=!!r.san && !!new Chess(fen).move(r.san);
            const ok=legal && (!item.san||r.san===item.san) && (!item.mate||r.mate===item.mate) && r.san!==item.avoid;
            rows.push({name:item.name,...r,ok:item.control?null:ok});
        }
        const searches=rows.slice(3);
        const summary={ms,motor,depth,hits:rows.filter(x=>x.ok).length,
            mates:rows.slice(3,6).map(x=>x.mate??'—').join('/'),
            reached:quantile(searches.map(x=>x.depthDone),.5),
            initial:rows.at(-1).depthDone,median:quantile(searches.map(x=>x.elapsed),.5),p95:quantile(searches.map(x=>x.elapsed),.95)};
        console.log(Object.values(summary).join(' | '));
        log.push({summary,rows});
        fs.writeFileSync('benchmark.json',JSON.stringify({env,cases,log},null,2));
    }
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    await browser?.close(); server?.close(); engine.shutdown();
});
