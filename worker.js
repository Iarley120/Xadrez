'use strict';
importScripts('/chess.js','/rules.js');
const PIECE_VALUES = { p: 100, n: 320, b: 335, r: 500, q: 950, k: 20000 };
const MATE_SCORE = 100000;
const MATE_THRESHOLD = 90000;
const PST = {
    p: [
         0,   0,   0,   0,   0,   0,   0,   0,
        55,  55,  55,  60,  60,  55,  55,  55,
        15,  15,  25,  38,  38,  25,  15,  15,
         6,   6,  14,  30,  30,  14,   6,   6,
         0,   0,   4,  24,  24,   4,   0,   0,
         5,  -4,  -8,   2,   2,  -8,  -4,   5,
         5,  10,  10, -22, -22,  10,  10,   5,
         0,   0,   0,   0,   0,   0,   0,   0
    ],
    n: [
       -50, -40, -30, -30, -30, -30, -40, -50,
       -40, -20,   0,   5,   5,   0, -20, -40,
       -30,   5,  15,  20,  20,  15,   5, -30,
       -30,   5,  20,  25,  25,  20,   5, -30,
       -30,   5,  20,  25,  25,  20,   5, -30,
       -30,   5,  15,  20,  20,  15,   5, -30,
       -40, -20,   0,   5,   5,   0, -20, -40,
       -50, -40, -30, -30, -30, -30, -40, -50
    ],
    b: [
       -20, -10, -10, -10, -10, -10, -10, -20,
       -10,   5,   0,   0,   0,   0,   5, -10,
       -10,  10,  10,  12,  12,  10,  10, -10,
       -10,   0,  12,  15,  15,  12,   0, -10,
       -10,   5,   8,  15,  15,   8,   5, -10,
       -10,   0,  10,  12,  12,  10,   0, -10,
       -10,   5,   0,   0,   0,   0,   5, -10,
       -20, -10, -10, -10, -10, -10, -10, -20
    ],
    r: [
         0,   0,   0,   5,   5,   0,   0,   0,
        -5,   0,   0,   0,   0,   0,   0,  -5,
        -5,   0,   0,   0,   0,   0,   0,  -5,
        -5,   0,   0,   0,   0,   0,   0,  -5,
        -5,   0,   0,   0,   0,   0,   0,  -5,
        -5,   0,   0,   0,   0,   0,   0,  -5,
         5,  10,  10,  10,  10,  10,  10,   5,
         0,   0,   0,   5,   5,   0,   0,   0
    ],
    q: [
       -20, -10, -10,  -5,  -5, -10, -10, -20,
       -10,   0,   5,   0,   0,   0,   0, -10,
       -10,   5,   5,   5,   5,   5,   0, -10,
         0,   0,   5,   5,   5,   5,   0,  -5,
        -5,   0,   5,   5,   5,   5,   0,  -5,
       -10,   0,   5,   5,   5,   5,   0, -10,
       -10,   0,   0,   0,   0,   0,   0, -10,
       -20, -10, -10,  -5,  -5, -10, -10, -20
    ],
    k: [
       -30, -40, -40, -50, -50, -40, -40, -30,
       -30, -40, -40, -50, -50, -40, -40, -30,
       -30, -40, -40, -50, -50, -40, -40, -30,
       -30, -40, -40, -50, -50, -40, -40, -30,
       -20, -30, -30, -40, -40, -30, -30, -20,
       -10, -20, -20, -20, -20, -20, -20, -10,
        20,  20,   0,   0,   0,   0,  20,  20,
        20,  30,  10,   0,   0,  10,  30,  20
    ]
};
function estimateSEE(move) {
    if (!move.captured) return 0;
    const victim = PIECE_VALUES[move.captured] || 100;
    const attacker = PIECE_VALUES[move.piece] || 100;
    let gain = victim - attacker;
    if (move.promotion) gain += (PIECE_VALUES[move.promotion] || 0) - PIECE_VALUES.p;
    return gain;
}

function evaluateBoard(chessObj) {
    const board = chessObj.board();
    const ending = board.flat().filter(Boolean).length <= 8;
    let totalEval = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const piece = board[r][c];
            if (!piece) continue;

            const baseVal = PIECE_VALUES[piece.type];
            const pstIndex = piece.color === 'w' ? (r * 8 + c) : ((7 - r) * 8 + c);
            const posVal = ending && piece.type==='k'
                ? 40 - 10*(Math.abs(r-3.5)+Math.abs(c-3.5)) : PST[piece.type][pstIndex];

            if (piece.color === 'w') {
                totalEval += baseVal + posVal;
                if (piece.type === 'b') whiteBishops++;
            } else {
                totalEval -= (baseVal + posVal);
                if (piece.type === 'b') blackBishops++;
            }
        }
    }

    if (whiteBishops >= 2) totalEval += 35;
    if (blackBishops >= 2) totalEval -= 35;

    return totalEval;
}

const tt = new Map();
const historyTable=new Map();
const killers=[];
function recordHistory(move, depth) {
    const key = move.color + move.from + move.to;
    const prev = historyTable.get(key) || 0;
    historyTable.set(key, Math.min(10000, prev + depth * depth));
}

function orderMoves(moves, bestSan = null, ply = 0) {
    const kPair = killers[ply] || [null, null];
    return moves.sort((a, b) => {
        if (bestSan) {
            if (a.san === bestSan) return -1;
            if (b.san === bestSan) return 1;
        }
        const val = (m) => {
            if(m.san.endsWith('#')) return 100000;
            if (m.captured) {
                return 10000 + estimateSEE(m) + (PIECE_VALUES[m.captured] * 10 - PIECE_VALUES[m.piece]);
            }
            if (m.promotion) return 9000 + (PIECE_VALUES[m.promotion] || 0);
            if (kPair[0] === m.san) return 8000;
            if (kPair[1] === m.san) return 7500;
            let s = historyTable.get(m.color + m.from + m.to) || 0;
            if (m.san.includes('+')) s += 250;
            return s;
        };
        return val(b) - val(a);
    });
}

// Scores relativos ao jogador da vez. Na tabela, distâncias partem do nó.
function adjust(score,ply){
    return Math.abs(score)>=MATE_THRESHOLD ? score+Math.sign(score)*ply : score;
}
const timeout=Symbol('prazo');
let deadline,nodes;
function visit(){
    if(performance.now()>=deadline) throw timeout;
    nodes++;
}
function search(g,depth,alpha,beta,ply){
    visit();
    const check=g.in_check();
    const fen=g.fen();
    const clock=Number(fen.split(' ')[4]);
    const draw=clock>=100 || g.insufficient_material() || (clock>=8 && g.in_threefold_repetition());
    if(draw && !(check && g.in_checkmate())) return {score:0,pv:[]};
    const key=fen.split(' ').slice(0,5).join(' ');
    const cached=tt.get(key);
    // Uma transposição com outro histórico pode mudar um empate por repetição.
    const context=depth>0 && clock ? g.history({verbose:true}).slice(-clock).map(Rules.uci).join(' ') : '';
    if(depth>0 && cached?.exact && cached.depth>=depth && cached.context===context)
        return {score:adjust(cached.score,-ply),pv:cached.pv};
    let moves=g.moves({verbose:true});
    if(!moves.length) return {score:check?ply-MATE_SCORE:0,pv:[]};
    let best={score:-Infinity,pv:[]};
    const lower=alpha;
    if(depth<=0 && !check){
        best.score=evaluateBoard(g)*(g.turn()==='w'?1:-1);
        if(best.score>=beta) return best;
        alpha=Math.max(alpha,best.score);
        moves=moves.filter(m=>m.captured||m.promotion||m.san.endsWith('#'));
    }
    for(const move of orderMoves(moves,cached?.pv[0],ply)){
        g.move(move);
        const child=search(g,depth-1,-beta,-alpha,ply+1);
        g.undo();
        if(-child.score>best.score) best={score:-child.score,pv:[move.san,...child.pv]};
        alpha=Math.max(alpha,best.score);
        if(alpha>=beta){
            if(depth>0 && !move.captured){
                killers[ply]=[move.san,killers[ply]?.[0]];
                recordHistory(move,depth);
            }
            break;
        }
    }
    if(depth>0 && tt.size<50000) tt.set(key,{depth,context,pv:best.pv,score:adjust(best.score,ply),
        exact:best.score>lower && best.score<beta});
    return best;
}

function run(msg){
    const start=performance.now();
    deadline=start+msg.timeLimitMs;
    nodes=0;
    tt.clear();
    killers.length=0;
    historyTable.clear();
    const g=Rules.reconstruct(msg);
    const sign=g.turn()==='w'?1:-1;
    const fast=Rules.quick(g);
    let topMoves=[],completedDepth=0,reason=fast.reason||'profundidade';
    if(fast.move) topMoves=[{move:fast.move,pv:[fast.move.san],score:fast.mate?sign*(MATE_SCORE-1):null}];
    if(!fast.reason){
        const count=3;
        let roots=orderMoves(g.moves({verbose:true}));
        try{
            for(let d=1;d<=msg.maxDepth;d++){
                const iteration=[];
                for(const move of roots){
                    // Uma janela extra de 1 cp permite desempatar resultados iguais,
                    // sem confundir uma poda com uma avaliação exata.
                    const bound=(iteration[count-1]?.relative??-Infinity)-1;
                    g.move(move);
                    const child=search(g,d-1,-Infinity,-bound,1);
                    g.undo();
                    const tie=move.promotion==='q'?2:move.captured && -child.score>200?1:0;
                    iteration.push({move,pv:[move.san,...child.pv],relative:-child.score,score:-sign*child.score,tie});
                    iteration.sort((a,b)=>b.relative-a.relative||b.tie-a.tie);
                }
                if(performance.now()>=deadline) throw timeout;
                roots=iteration.map(x=>x.move);
                topMoves=iteration.slice(0,count);
                completedDepth=d;
                if(MATE_SCORE-Math.abs(topMoves[0].score)<=d){
                    reason='mate demonstrado';
                    break;
                }
            }
        }catch(e){
            if(e!==timeout) throw e;
            reason='limite de tempo';
        }
    }
    const elapsed=Math.ceil(performance.now()-start);
    return {topMoves,completedDepth,reason,nodes,elapsed,nps:Math.round(nodes*1000/Math.max(1,elapsed))};
}
self.onmessage=({data})=>self.postMessage({...run(data),token:data.token});
