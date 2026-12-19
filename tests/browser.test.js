const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {app,engine}=require('../server');
let browser,server,url;
const errors=[];
before(async()=>{
    server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    url=`http://127.0.0.1:${server.address().port}/`;
    browser=await chromium.launch(process.env.CHROME_PATH?
        {executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
});
after(async()=>{
    await browser?.close();
    engine.shutdown();
    server.close();
    assert.deepEqual(errors,[]);
});
async function page(){
    const p=await browser.newPage({viewport:{width:360,height:740},hasTouch:true});
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(12000);
    await p.route('https://**',r=>r.abort());
    await p.goto(url);
    await p.waitForFunction(()=>currentBestMove!==null);
    return p;
}
const history=p=>p.evaluate(()=>game.history());
const tap=(p,s)=>p.tap(`[data-square="${s}"]`);
test('Chrome real • sinais da pontuação e distância em meios-lances',async()=>{
    const p=await page();
    const scores=await p.evaluate(()=>{
        const black=new Chess();
        black.move('e4');
        return [[game.fen(),'e2e4',1],[black.fen(),'e7e5',-1]].map(([fen,uci,sign])=>
            [2,-2].map(mateUci=>serverItemToEntry(fen,{uci,mateUci,mate:mateUci*sign}).score)
                .concat(serverItemToEntry(fen,{uci,scoreCp:-30}).score));
    });
    assert.deepEqual(scores,[[99997,-99996,-30],[-99997,99996,-30]]);
    await p.close();
});
test('Chrome real • arrastar, trocar motor e registrar repetição tripla',async()=>{
    const p=await page();
    await p.dragAndDrop('[data-square=g1] > div','[data-square=f3]');
    assert.deepEqual(await history(p),['Nf3']);
    await p.selectOption('#engine-mode','own');
    await p.selectOption('#engine-time-limit','1000');
    await p.evaluate(()=>executeMove({from:'g8',to:'f6'}));
    await p.waitForFunction(()=>!!currentBestMove);
    assert.match(await p.innerText('#metrics'),/Motor Próprio/);
    await p.evaluate(()=>{
        for(const san of ['Ng1','Ng8','Nf3','Nf6','Ng1','Ng8','e4']) executeMove(san);
    });
    assert.equal((await history(p)).length,8);
    assert.match(await p.innerText('#banner-subtitle'),/repetição/);
    await p.close();
});
test('Chrome real • pretas aguardam 1.e4, prévia não move e Aplicar só registra uma vez',async()=>{
    const p=await page();
    const rect=await p.locator('#board-container').boundingBox();
    assert.ok(rect.x>=0&&rect.x+rect.width<=360&&rect.width===rect.height);
    assert.equal(await p.locator('#top-moves-list>div').count(),3);
    await p.click('#btn-play-black');
    assert.ok(await p.isVisible('#opponent-turn-alert'));
    assert.ok(await p.isDisabled('#btn-apply-best'));
    assert.deepEqual(await history(p),[]);
    await tap(p,'e2');
    await tap(p,'e4');
    await p.waitForFunction(()=>!!currentBestMove);
    assert.deepEqual(await history(p),['e4']);
    const state=()=>p.evaluate(()=>[game.fen(),game.turn(),game.history()]);
    const before=await state();
    await p.locator('#top-moves-list>div').nth(1).click();
    assert.deepEqual(await state(),before);
    await p.evaluate(()=>{el('btn-apply-best').click();el('btn-apply-best').click();});
    assert.equal((await history(p)).length,2);
    assert.ok(await p.isVisible('#opponent-turn-alert'));
    await p.evaluate(()=>undoLastMove());
    await p.waitForFunction(()=>!!currentBestMove);
    const alt=await p.evaluate(()=>currentBestMove.san==='a6'?'h6':'a6');
    await p.evaluate(()=>flipBoardManual());
    await p.click(`[data-square=${alt[0]}7]`);
    await p.click(`[data-square=${alt}]`);
    assert.deepEqual(await history(p),['e4',alt]);
    assert.ok(await p.evaluate(()=>playerColor==='b'&&boardOrientation==='w'&&!currentBestMove));
    await p.close();
});

test('Chrome real • duas abas, cancelamento e troca 4→30 em voo',async()=>{
    const a=await page();
    const b=await page();
    await a.click('#btn-play-black');
    await a.evaluate(()=>{
        el('engine-depth').value='4';
        executeMove({from:'e2',to:'e4'});
        el('engine-depth').value='30';
        triggerEngineAnalysis();
    });
    assert.deepEqual(await history(a),['e4']);
    assert.equal(await a.inputValue('#engine-time-limit'),'3000');
    await b.selectOption('#engine-depth','6');
    await a.click('#btn-stop-engine');
    await b.waitForFunction(()=>currentBestMove?.job.maxDepth===6);
    assert.deepEqual(await history(a),['e4']);
    assert.equal(await a.innerText('#btn-stop-engine'),'Retomar');
    await a.click('#btn-stop-engine');
    await a.selectOption('#engine-depth','4');
    await a.waitForFunction(()=>currentBestMove?.job.maxDepth===4);
    await a.evaluate(()=>{
        el('engine-depth').value='30';
        triggerEngineAnalysis();
        undoLastMove();
    });
    assert.equal((await history(a)).length,0);
    await a.evaluate(()=>{
        executeMove(game.moves({verbose:true})[0]);
        resetGame();
    });
    await b.evaluate(()=>resetGame());
    await b.waitForFunction(()=>!!currentBestMove);
    assert.deepEqual(await history(a),[]);
    assert.ok(await a.evaluate(()=>!currentBestMove&&!active));
    await Promise.all([a.close(),b.close()]);
});
test('Chrome real • promoção, fim de jogo e defesa obrigatória aguardam decisão',async()=>{
    const p=await page();
    await p.evaluate(()=>replaceGame(Rules.position('7k/5P2/6K1/8/8/8/8/8 w - - 0 1')));
    assert.deepEqual(await history(p),[]);
    await tap(p,'f7');
    await tap(p,'f8');
    assert.equal(await p.locator('#promotion-choices button').count(),4);
    await p.locator('#promotion-choices button').first().click();
    assert.deepEqual(await history(p),['f8=Q#']);
    assert.match(await p.innerText('#banner-subtitle'),/Xeque-mate/);
    assert.ok(await p.isDisabled('#btn-apply-best'));
    await p.click('#btn-play-black');
    await p.evaluate(()=>replaceGame(Rules.position('7k/8/5K2/8/8/8/8/1Q6 b - - 0 1')));
    assert.match(await p.innerText('#metrics'),/obrigatório/);
    assert.deepEqual(await history(p),[]);
    await p.click('#banner-quick-apply');
    assert.deepEqual(await history(p),['Kg8']);
    await p.close();
});
test('Chrome • falha HTTP simulada com Worker real e resposta atrasada cancelada',async()=>{
    const p=await page();
    await p.click('#btn-play-black');
    await p.selectOption('#engine-time-limit','1000');
    await p.route('**/api/analisar',r=>r.fulfill({status:503,json:{erro:'simulação'}}));
    await p.evaluate(()=>executeMove({from:'e2',to:'e4'}));
    await p.waitForFunction(()=>!!currentBestMove);
    assert.match(await p.innerText('#metrics'),/Motor Próprio/);
    let release;
    const blocked=new Promise(resolve=>{release=resolve;});
    await p.route('**/api/analisar',async r=>{await blocked;await r.fulfill({status:503,json:{}});});
    await p.evaluate(()=>triggerEngineAnalysis());
    await p.click('#btn-stop-engine');
    release();
    await p.waitForTimeout(1150);
    assert.deepEqual(await p.evaluate(()=>[game.history().length,paused,active]),[1,true,null]);
    await p.close();
});
test('Chrome • falhas simuladas dos dois motores exigem nova tentativa',async()=>{
    const p=await page();
    await p.route('**/api/analisar',r=>r.fulfill({status:503,json:{erro:'simulação'}}));
    await p.evaluate(()=>{
        window.realWorker=window.Worker;
        window.Worker=class {constructor(){throw Error('Worker indisponível');}};
        triggerEngineAnalysis();
    });
    await p.waitForFunction(()=>paused);
    assert.ok(await p.isDisabled('#btn-apply-best'));
    assert.deepEqual(await history(p),[]);
    await p.evaluate(()=>{window.Worker=window.realWorker;});
    await p.unroute('**/api/analisar');
    await p.click('#btn-stop-engine');
    await p.waitForFunction(()=>suggestionValid());
    assert.deepEqual(await history(p),[]);
    await p.close();
});
