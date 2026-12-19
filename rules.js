'use strict';
const Rules = (() => {
  const Game = typeof module === 'object' ? require('chess.js').Chess : Chess;
  const levels=[4,6,8,12,16,20,24,30];
  const uci = m => m.from + m.to + (m.promotion || '');
  function result(g) {
    if (g.in_checkmate()) return `Xeque-mate • ${g.turn()==='w'?'Pretas':'Brancas'} vencem`;
    if (g.in_stalemate()) return 'Empate por afogamento';
    if (g.insufficient_material()) return 'Empate por material insuficiente';
    if (g.in_threefold_repetition()) return 'Empate por repetição tripla';
    if (+g.fen().split(' ')[4] >= 100) return 'Empate pela regra dos 50 lances';
    return '';
  }
  function position(fen) {
    const g = new Game();
    if (typeof fen !== 'string' || !g.load(fen) || g.fen() !== fen) throw Error('FEN inválida');
    const [board,turn,castle,ep] = fen.split(' ');
    if ((board.match(/K/g)||[]).length!==1 || (board.match(/k/g)||[]).length!==1 ||
        /[pP]/.test(board.split('/')[0]+board.split('/')[7]) ||
        new Game(fen.replace(` ${turn} ${castle} ${ep} `,` ${turn==='w'?'b':'w'} - - `)).in_check())
      throw Error('Posição ilegal');
    for (const flag of castle.replace('-','')) {
      const rank = flag===flag.toLowerCase()?'8':'1';
      const color = rank==='8'?'b':'w';
      const rook = g.get((flag.toLowerCase()==='k'?'h':'a')+rank);
      const king = g.get('e'+rank);
      if (king?.type!=='k'||king.color!==color||rook?.type!=='r'||rook.color!==color) throw Error('Roque inválido');
    }
    if(ep!=='-'){
      const pawn=g.get(ep[0]+(turn==='w'?'5':'4'));
      if(g.get(ep)||pawn?.type!=='p'||pawn.color===turn||g.get(ep[0]+(turn==='w'?'7':'2'))) throw Error('En passant inválido');
    }
    return g;
  }
  function reconstruct({fen,initialFen=fen,moves=[]}) {
    if (!Array.isArray(moves)||moves.length>1024) throw Error('Histórico inválido');
    const g=position(initialFen);
    const counts=new Map();
    function remember(){
      const key=g.fen().split(' ').slice(0,4).join(' ');
      counts.set(key,(counts.get(key)||0)+1);
      return counts.get(key);
    }
    let count=remember();
    for(const m of moves){
      if(typeof m!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)||count>=3||
        g.insufficient_material()||+g.fen().split(' ')[4]>=100) throw Error('Histórico ilegal');
      const played=g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]});
      if(!played||uci(played)!==m) throw Error('Lance ilegal');
      count=remember();
    }
    if(g.fen()!==fen) throw Error('Histórico não corresponde à FEN');
    return g;
  }
  function quick(g) {
    const end=result(g);
    if(end) return {reason:end};
    const legal=g.moves({verbose:true});
    const mate=legal.find(m=>m.san.endsWith('#'));
    if(mate) return {move:mate,reason:'mate em 1',mate:g.turn()==='w'?1:-1};
    if(legal.length===1) return {move:legal[0],reason:'lance obrigatório'};
    return {count:legal.length};
  }
  return {levels,uci,result,position,reconstruct,quick};
})();
if(typeof module==='object') module.exports=Rules;
