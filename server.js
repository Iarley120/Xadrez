'use strict';

const Rules=require('./rules');

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const express = require('express');
const cors = require('cors');
const { Chess } = require('chess.js');

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT) || 3000;
// Em hospedagem (Render/Railway/Fly/Docker) é necessário escutar em 0.0.0.0.
// Localmente (sem PORT definido) mantemos 127.0.0.1 por segurança.
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

const MULTIPV = 3;
const THREADS = Number(process.env.STOCKFISH_THREADS) || 2;
const HASH_MB = Number(process.env.STOCKFISH_HASH) || 128;

const DEFAULT_TIME_MS = 3000;
const MAX_TIME_MS = 120000;
const DEFAULT_DEPTH = 8;
const MAX_DEPTH = 30;

const FRONTEND_FILE = 'sincroniza_o_limpa_do_stockfish_em_runstockfishsearch.html';

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toFiniteNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Localiza o executável do Stockfish (STOCKFISH_PATH > ./stockfish/* > PATH). */
function findStockfishBinary() {
  const candidates = [];

  if (process.env.STOCKFISH_PATH) {
    candidates.push(path.resolve(process.env.STOCKFISH_PATH));
  }

  const names = process.platform === 'win32'
    ? ['stockfish.exe', 'stockfish-windows-x86-64-avx2.exe', 'stockfish-windows-x86-64.exe', 'stockfish-windows-x86-64-avx512.exe']
    : process.platform === 'darwin'
      ? ['stockfish', 'stockfish-macos-m1-apple-silicon', 'stockfish-macos-x86-64']
      : ['stockfish', 'stockfish-ubuntu-x86-64-avx2', 'stockfish-ubuntu-x86-64'];

  for (const name of names) {
    candidates.push(path.join(__dirname, 'stockfish', name));
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        if (process.platform !== 'win32') {
          try { fs.chmodSync(candidate, 0o755); } catch (_) { /* ignore */ }
        }
        return candidate;
      }
    } catch (_) { /* ignore */ }
  }

  // Última tentativa: procurar no PATH do sistema.
  const pathDirs = (process.env.PATH || '').split(path.delimiter);
  for (const name of names) {
    for (const dir of pathDirs) {
      if (!dir) continue;
      const full = path.join(dir, name);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
      } catch (_) { /* ignore */ }
    }
  }

  return null;
}

const STOCKFISH_PATH = findStockfishBinary();

// ---------------------------------------------------------------------------
// Conversão UCI -> SAN / validação de lances
// ---------------------------------------------------------------------------
function uciToMove(fen, uci) {
  if (!uci || uci.length < 4) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : 'q'
    });
    if (!move) return null;
    return {
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      san: move.san,
      piece: move.piece,
      captured: move.captured || null
    };
  } catch (_) {
    return null;
  }
}

function pvUciToSan(fen, pvUci) {
  const chess = new Chess(fen);
  const sans = [];
  for (const uci of pvUci) {
    if (!uci || uci.length < 4) break;
    let move;
    try {
      move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : 'q'
      });
    } catch (_) {
      move = null;
    }
    if (!move) break;
    sans.push(move.san);
  }
  return sans;
}

function formatScoreText(scoreCp, mate) {
  if (typeof mate === 'number') {
    return mate > 0 ? `#${mate}` : `-#${Math.abs(mate)}`;
  }
  if (typeof scoreCp === 'number') {
    const pawns = (scoreCp / 100).toFixed(2);
    return scoreCp >= 0 ? `+${pawns}` : `${pawns}`;
  }
  return 'indisponível';
}
/**
 * Extrai os dados de uma linha `info ... multipv N ...` do Stockfish.
 * O score vem da perspectiva de quem joga; convertemos para a perspectiva
 * das Brancas multiplicando por `turnSign`.
 */
function parseMultipvInfo(line, turnSign) {
  if (/\b(upperbound|lowerbound)\b/.test(line)) return null;
  if (!/(?:^|\s)multipv\s+\d+/.test(line)) return null;
  const pvMatch = /(?:^|\s)pv\s+(.+)$/.exec(line);
  if (!pvMatch) return null;

  const rankMatch = /(?:^|\s)multipv\s+(\d+)/.exec(line);
  const depthMatch = /(?:^|\s)depth\s+(\d+)/.exec(line);
  const seldepthMatch = /(?:^|\s)seldepth\s+(\d+)/.exec(line);
  const cpMatch = /(?:^|\s)score\s+cp\s+(-?\d+)/.exec(line);
  const mateMatch = /(?:^|\s)score\s+mate\s+(-?\d+)/.exec(line);
  const nodesMatch = /(?:^|\s)nodes\s+(\d+)/.exec(line);
  const npsMatch = /(?:^|\s)nps\s+(\d+)/.exec(line);
  const timeMatch = /(?:^|\s)time\s+(\d+)/.exec(line);

  return {
    rank: Number(rankMatch[1]),
    depth: depthMatch ? Number(depthMatch[1]) : 0,
    seldepth: seldepthMatch ? Number(seldepthMatch[1]) : 0,
    scoreCp: cpMatch ? Number(cpMatch[1]) * turnSign : null,
    mateUci: mateMatch ? +mateMatch[1] : null,
    mate: mateMatch && +mateMatch[1] ? +mateMatch[1]*turnSign : null,
    nodes: nodesMatch ? Number(nodesMatch[1]) : 0,
    nps: npsMatch ? Number(npsMatch[1]) : 0,
    timeMs: timeMatch ? Number(timeMatch[1]) : 0,
    pv: pvMatch[1].trim().split(/\s+/).filter(Boolean)
  };
}

function updateStats(line, stats) {
  const depthMatch = /(?:^|\s)depth\s+(\d+)/.exec(line);
  const seldepthMatch = /(?:^|\s)seldepth\s+(\d+)/.exec(line);
  const nodesMatch = /(?:^|\s)nodes\s+(\d+)/.exec(line);
  const npsMatch = /(?:^|\s)nps\s+(\d+)/.exec(line);
  const timeMatch = /(?:^|\s)time\s+(\d+)/.exec(line);

  if (depthMatch) stats.profundidade = Math.max(stats.profundidade, Number(depthMatch[1]));
  if (seldepthMatch) stats.seldepth = Math.max(stats.seldepth, Number(seldepthMatch[1]));
  if (nodesMatch) stats.nos = Number(nodesMatch[1]);
  if (npsMatch) stats.nosPorSegundo = Number(npsMatch[1]);
  if (timeMatch) stats.tempoGasto = Number(timeMatch[1]);
}

function makeTopEntry(fen, rank, info, move) {
  const pv = info.pv.slice(0, 16);
  return {
    rank,
    uci: pv[0],
    san: move.san,
    from: move.from,
    to: move.to,
    promotion: move.promotion,
    piece: move.piece,
    captured: move.captured,
    scoreCp: info.scoreCp,
    mate: info.mate, mateUci:info.mateUci??null,
    scoreTexto: formatScoreText(info.scoreCp, info.mate),
    pv,
    pvSan: pvUciToSan(fen, pv)
  };
}

function buildTop3(fen, linesByRank, bestMoveUci) {
  const entries = [];
  const seen = new Set();

  const ranks = [...linesByRank.keys()].sort((a, b) => a - b);
  for (const rank of ranks) {
    if (entries.length >= MULTIPV) break;
    const info = linesByRank.get(rank);
    if (!info || !info.pv.length) continue;

    const uci = info.pv[0];
    if (seen.has(uci)) continue;

    const move = uciToMove(fen, uci);
    if (!move) continue;

    seen.add(uci);
    entries.push(makeTopEntry(fen, rank, info, move));
  }

  // Um bestmove de outra iteração não pode herdar variante nem avaliação.
  if (!entries.length && bestMoveUci) {
    const move = uciToMove(fen, bestMoveUci);
    if (move) {
      const base={scoreCp:null,mate:null};
      entries.unshift(makeTopEntry(fen, 1, { ...base, pv: [bestMoveUci] }, move));
      entries.length = Math.min(entries.length, MULTIPV);
    }
  }

  // O sinal UCI é relativo ao lado a jogar. Mates negativos mais longos
  // ficam acima dos curtos, mas abaixo de qualquer linha sem mate contra.
  function value(entry){
    const mate=entry.mateUci;
    if(mate) return Math.sign(mate)*1000000-mate;
    return (entry.scoreCp??0)*(fen.split(' ')[1]==='w'?1:-1);
  }
  entries.sort((a,b)=>value(b)-value(a));
  return entries.map((entry,i)=>({...entry,rank:i+1}));
}

// ---------------------------------------------------------------------------
// Motor Stockfish (UCI)
// ---------------------------------------------------------------------------
class StockfishEngine extends EventEmitter {
  constructor(binPath) {
    super();
    this.binPath = binPath;
    this.proc = null;
    this.ready = false;
    this.name = 'Stockfish';
    this._buffer = '';
    this._initPromise = null;
    this._active = null;
  }

  get analyzing() {
    return this._active !== null;
  }

  _send(command) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) return false;
    try {
      this.proc.stdin.write(`${command}\n`);
      return true;
    } catch (_) {
      return false;
    }
  }

  _attach() {
    const proc = spawn(this.binPath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    this.proc = proc;
    this._buffer = '';

    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');

    proc.stdout.on('data', (chunk) => {
      if (this.proc !== proc) return; // ignora saída de processo antigo
      this._consume(String(chunk));
    });
    proc.stderr.on('data', (chunk) => {
      const text = String(chunk).trim();
      if (text) console.warn('[stockfish:stderr]', text);
    });

    // EPIPE: se o motor morrer no meio de uma escrita, o Node não deve cair.
    proc.stdin.on('error', (err) => {
      console.warn('[stockfish:stdin]', err && err.message ? err.message : String(err));
    });

    const isCurrent = () => this.proc === proc;

    const resetState = () => {
      this.proc = null;
      this.ready = false;
      this._initPromise = null;
      this._buffer = '';
    };

    proc.on('error', (err) => {
      if (!isCurrent()) {
        console.warn('[stockfish] processo antigo falhou:', err && err.message ? err.message : String(err));
        return;
      }
      resetState();
      this.emit('fatal', err);
    });

    proc.on('exit', (code, signal) => {
      if (!isCurrent()) {
        // O processo antigo saiu depois que um novo já assumiu: não mexe no estado.
        console.warn('[stockfish] processo antigo encerrou (ignorado)');
        return;
      }
      resetState();
      this.emit('fatal', new Error(`Stockfish encerrou (code=${code}, signal=${signal || 'n/a'})`));
    });
  }

  _consume(chunk) {
    this._buffer += chunk;
    let newline;
    while ((newline = this._buffer.indexOf('\n')) !== -1) {
      const raw = this._buffer.slice(0, newline);
      this._buffer = this._buffer.slice(newline + 1);
      const line = raw.replace(/\r$/, '');
      if (line.trim()) this.emit('line', line);
    }
  }

  _waitFor(predicate, timeoutMs, label) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.removeListener('line', onLine);
        this.removeListener('fatal', onFatal);
      };
      const onLine = (line) => {
        if (!predicate(line)) return;
        cleanup();
        resolve(line);
      };
      const onFatal = (err) => {
        cleanup();
        reject(err);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout aguardando ${label}`));
      }, timeoutMs);

      this.on('line', onLine);
      this.on('fatal', onFatal);
    });
  }

  async init(timeoutMs = 15000) {
    if (this.ready && this.proc) return this;
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      if (!this.binPath) {
        throw new Error('Executável do Stockfish não encontrado. Coloque o binário em ./stockfish/ ou defina STOCKFISH_PATH.');
      }

      try { if (this.proc) this.proc.kill(); } catch (_) { /* ignore */ }
      this.proc = null;
      this.ready = false;
      this._attach();

      const captureName = (line) => {
        const match = /^id name (.+)$/.exec(line);
        if (match) this.name = match[1].trim();
      };
      this.on('line', captureName);

      const waitUciOk = this._waitFor((line) => line === 'uciok', timeoutMs, 'uciok');
      this._send('uci');
      await waitUciOk;
      this.removeListener('line', captureName);

      this._send(`setoption name MultiPV value ${MULTIPV}`);
      this._send(`setoption name Threads value ${THREADS}`);
      this._send(`setoption name Hash value ${HASH_MB}`);

      const waitReadyOk = this._waitFor((line) => line === 'readyok', timeoutMs, 'readyok');
      this._send('isready');
      await waitReadyOk;

      this.ready = true;
      console.log(`[stockfish] pronto: ${this.name} (MultiPV=${MULTIPV}, Threads=${THREADS}, Hash=${HASH_MB}MB)`);
      return this;
    })();

    try {
      return await this._initPromise;
    } catch (err) {
      this._initPromise = null;
      this.ready = false;
      try { if (this.proc) this.proc.kill(); } catch (_) { /* ignore */ }
      this.proc = null;
      throw err;
    }
  }

  stop() { this._active?.stop(); }

  async analyze({fen,initialFen=fen,moves=[],tempoMs,profundidade,multi=3,cancelled=()=>false}) {
    await this.init();
    this._send(`setoption name MultiPV value ${multi}`);
    const ready=this._waitFor(line=>line==='readyok',3000,'readyok');
    this._send('isready');
    try { await ready; } catch(e) { this.shutdown(); throw e; }
    if(cancelled()) throw new AnalysisCancelledError();
    return new Promise((resolve, reject) => {
      if (!this.ready || !this.proc) {
        reject(new Error('Stockfish não está pronto.'));
        return;
      }
      if (this._active) {
        reject(new Error('O Stockfish já está analisando outra posição.'));
        return;
      }

      const startedAt = Date.now();
      const turnSign = fen.split(/\s+/)[1] === 'b' ? -1 : 1;
      const iterations=new Map();
      const stats = { profundidade: 0, seldepth: 0, nos: 0, nosPorSegundo: 0, tempoGasto: 0 };

      let bestMoveUci = null;
      let parado = false;
      let settled = false;
      let hardTimer = null;
      let graceTimer = null;

      const job = {
        stop: () => {
          if(parado) return;
          parado=true;
          clearTimeout(hardTimer);
          this._send('stop');
          graceTimer=setTimeout(()=>{this.shutdown();finish(new Error('Sem resposta ao stop'));},1500);
        }
      };

      const cleanup = () => {
        clearTimeout(hardTimer);
        clearTimeout(graceTimer);
        this.removeListener('line', onLine);
        this.removeListener('fatal', onFatal);
        if (this._active === job) this._active = null;
      };

      const finish = (error) => {
        if (settled) return;
        settled = true;
        cleanup();

        if (error) {
          reject(error);
          return;
        }

        const depth=[...iterations.keys()].sort((a,b)=>b-a).find(d=>iterations.get(d).size===multi);
        const lines=iterations.get(depth)||new Map();
        if(!bestMoveUci || !uciToMove(fen,bestMoveUci)){
          reject(new Error('Stockfish não enviou bestmove legal'));
          return;
        }
        const top3=buildTop3(fen,lines,bestMoveUci);
        const elapsed = Date.now() - startedAt;
        resolve({
          fen,
          top3,
          parado,
          stats: {
            profundidade:depth??null,
            motivo:parado?'interrompida':depth>=profundidade?'profundidade':elapsed>=tempoMs-10?'limite de tempo':'fim do motor',
            seldepth: stats.seldepth,
            nos: stats.nos||null,
            nosPorSegundo: stats.nosPorSegundo || (stats.nos > 0 ? Math.round((stats.nos * 1000) / Math.max(1, elapsed)) : null),
            tempoGasto: stats.tempoGasto || elapsed
          }
        });
      };

      const onFatal = (err) => finish(err);

      const onLine = (line) => {
        if (line.startsWith('info ')) {
          updateStats(line, stats);
          const info = parseMultipvInfo(line, turnSign);
          if(info && info.depth && info.rank>=1 && info.rank<=multi && info.mateUci!==0 && (info.scoreCp!=null||info.mate!=null)){
            if(!iterations.has(info.depth)) iterations.set(info.depth,new Map());
            iterations.get(info.depth).set(info.rank,info);
          }
          return;
        }

        if (line.startsWith('bestmove')) {
          const parts = line.trim().split(/\s+/);
          bestMoveUci = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
          finish(null);
        }
      };

      hardTimer=setTimeout(job.stop,tempoMs+500);

      this._active = job;
      this.on('line', onLine);
      this.on('fatal', onFatal);

      this._send(`position fen ${initialFen}${moves.length?' moves '+moves.join(' '):''}`);
      this._send(`go movetime ${tempoMs} depth ${profundidade}`);
    });
  }

  shutdown() {
    try {
      if (this.proc) {
        this._send('quit');
        this.proc.kill();
      }
    } catch (_) { /* ignore */ }
    this._initPromise=null;
    this.proc=null;
    this.ready = false;
  }
}

// ---------------------------------------------------------------------------
// Fila FIFO compartilhada, cancelamento restrito à sessão e à partida.
// ---------------------------------------------------------------------------
class AnalysisCancelledError extends Error {
  constructor(message = 'Análise cancelada.') {
    super(message);
    this.name = 'AnalysisCancelledError';
  }
}

class AnalysisQueue {
  constructor(engine) {
    this.engine = engine;
    this.pending = [];
    this.current = null;
    this._running = false;
  }

  get size() {
    return this.pending.length + (this._running ? 1 : 0);
  }

  enqueue(options) {
    return new Promise((resolve, reject) => {
      if(this.size>=12) return reject(new Error('Fila cheia'));
      this.pending.push({ options, resolve, reject });
      this._pump();
    });
  }

  cancel({session,search,gameId}) {
    const match=({options:o})=>o.session===session && o.gameId===gameId && (search==null||o.search===search);
    let count=0;
    this.pending=this.pending.filter(item=>{
      if(!match(item)) return true;
      item.reject(new AnalysisCancelledError());
      count++;
      return false;
    });
    if(this.current && match(this.current)){
      this.current.cancelled=true;
      this.engine.stop();
      count++;
    }
    return count;
  }

  async _pump() {
    if (this._running) return;
    const item = this.pending.shift();
    if (!item) return;

    this._running = true;
    this.current = item;

    try {
      const result=await this.engine.analyze({...item.options,cancelled:()=>item.cancelled});
      if (item.cancelled) {
        item.reject(new AnalysisCancelledError('Análise substituída por um pedido mais recente.'));
      } else {
        item.resolve(result);
      }
    } catch (err) {
      item.reject(err);
    } finally {
      this.current = null;
      this._running = false;
      setImmediate(() => this._pump());
    }
  }
}

// ---------------------------------------------------------------------------
// Aplicação HTTP
// ---------------------------------------------------------------------------
const engine = new StockfishEngine(STOCKFISH_PATH);
const queue = new AnalysisQueue(engine);
const app = express();

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '256kb' }));

const htmlPath = path.join(__dirname, FRONTEND_FILE);
app.get('/chess.js',(_,res)=>res.sendFile(require.resolve('chess.js')));
for(const file of ['rules.js','worker.js','play.js','style.css']){
  app.get('/'+file,(_,res)=>res.sendFile(path.join(__dirname,file)));
}
app.get(['/', '/index.html', `/${FRONTEND_FILE}`], (req, res) => {
  if (!fs.existsSync(htmlPath)) {
    res.status(404).json({ erro: `Frontend não encontrado: ${FRONTEND_FILE}` });
    return;
  }
  res.sendFile(htmlPath);
});

app.get('/api/status', async (req, res) => {
  let pronto = false;
  let erro = null;

  try {
    await engine.init();
    pronto = true;
  } catch (err) {
    erro = err.message;
  }

  res.json({
    ok: true,
    pronto,
    analisando: engine.analyzing,
    fila: queue.size,
    motor: pronto ? engine.name : 'indisponível',
    multipv: MULTIPV,
    threads: THREADS,
    erro
  });
});

app.post('/api/analisar', async (req, res) => {
  try {
    const body = req.body || {};
    const fen = typeof body.fen === 'string' ? body.fen.trim() : '';

    if (!fen) {
      res.status(400).json({ erro: 'O campo "fen" é obrigatório.' });
      return;
    }

    let g;
    try { g=Rules.reconstruct({...body,fen}); }
    catch(e){return res.status(400).json({erro:e.message});}

    const tempoMs = Math.round(clamp(toFiniteNumber(body.tempoMs, DEFAULT_TIME_MS), 100, MAX_TIME_MS));
    const profundidade = Math.round(clamp(toFiniteNumber(body.profundidade, DEFAULT_DEPTH), 1, MAX_DEPTH));

    const fast=Rules.quick(g);
    const {session,search,gameId,initialFen,moves}=body;
    const id={session,search,gameId};
    if(fast.reason){
      const top3=fast.move?[makeTopEntry(fen,1,{pv:[Rules.uci(fast.move)],mate:fast.mate??null,
        scoreCp:null,mateUci:fast.mate?1:null},fast.move)]:[];
      return res.json({ok:true,fen,top3,motor:'Regras locais',melhorLance:top3[0]||null,
        estatisticas:{motivo:fast.reason,profundidade:0,nos:0,tempoGasto:0}});
    }
    if(!STOCKFISH_PATH) return res.status(503).json({erro:'Stockfish ausente'});
    if(session && gameId && search!=null) res.once('close',()=>{if(!res.writableEnded) queue.cancel(id);});
    const result=await queue.enqueue({...id,fen,initialFen,moves,tempoMs,profundidade,multi:Math.min(3,fast.count)});
    const best = result.top3[0] || null;

    res.json({
      ok: true,
      motor: engine.name,
      fen: result.fen,
      top3: result.top3,
      melhorLance: best
        ? {
            uci: best.uci,
            san: best.san,
            from: best.from,
            to: best.to,
            promotion: best.promotion,
            scoreTexto: best.scoreTexto
          }
        : null,
      estatisticas: result.stats,
      parado: result.parado
    });
  } catch (err) {
    if (err instanceof AnalysisCancelledError) {
      res.status(409).json({ erro: err.message, cancelada: true });
      return;
    }
    console.error('[api/analisar]', err);
    res.status(500).json({ erro: err.message || 'Falha na análise.' });
  }
});

app.post(['/api/parar','/api/nova-partida'], (req,res)=>{
  const {session,gameId,search}=req.body||{};
  const reset=req.path.endsWith('nova-partida');
  if(!session||!gameId||(!reset&&search==null)) return res.status(400).json({erro:'Identificadores obrigatórios'});
  const cancelados=queue.cancel({session,gameId,search:reset?null:search});
  res.json({ok:true,cancelados,parado:!!cancelados});
});

app.use((req, res) => {
  res.status(404).json({ erro: `Rota não encontrada: ${req.method} ${req.path}` });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    res.status(400).json({ erro: 'JSON inválido no corpo da requisição.' });
    return;
  }
  console.error('[http]', err);
  res.status(500).json({ erro: err.message || 'Erro interno do servidor.' });
});

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
function printBanner() {
  const binarioInfo = STOCKFISH_PATH
    ? STOCKFISH_PATH
    : '(NÃO ENCONTRADO — coloque o executável em ./stockfish/ ou defina STOCKFISH_PATH)';

  console.log('============================================================');
  console.log('  XADREZ MESTRE AI — BACKEND STOCKFISH');
  console.log('============================================================');
  console.log(`  Binário : ${binarioInfo}`);
  console.log(`  MultiPV : ${MULTIPV}`);
  console.log(`  Threads : ${THREADS}`);
  console.log(`  Hash    : ${HASH_MB} MB`);
  console.log(`  Site    : http://${HOST}:${PORT}/`);
  console.log('============================================================');
}

async function main() {
  printBanner();

  const server = app.listen(PORT, HOST, () => {
    console.log(`[http] servidor ouvindo em http://${HOST}:${PORT}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[http] A porta ${PORT} já está em uso. Rode com outra porta: set PORT=3001 && npm start`);
    } else {
      console.error('[http]', err);
    }
    process.exitCode = 1;
  });

  try {
    await engine.init();
  } catch (err) {
    console.warn(`[stockfish] ainda não inicializou: ${err.message}`);
    console.warn('[stockfish] O servidor HTTP continua no ar; a análise responderá 503 até o binário existir.');
  }
}

function shutdown(signal) {
  console.log(`\n[shutdown] recebido ${signal}, encerrando...`);
  engine.shutdown();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports={app,engine,parseMultipvInfo,buildTop3,StockfishEngine,STOCKFISH_PATH};
if(require.main===module) main();
