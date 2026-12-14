# Xadrez Mestre AI — Backend Stockfish (Node.js + Express)

Backend que executa o **executável oficial do Stockfish (C++)** via UCI e entrega
`Top 3` lances + estatísticas para o frontend `Xadrez Mestre AI`.

> ## ✅ Site no ar (24/7, sem depender do PC)
> **https://xadrez-mestre-ai.onrender.com**
>
> Deploy no **Render** (plano Free, sem cartão) com frontend + API + Stockfish 19
> no mesmo serviço. Um **keep-alive automático** (GitHub Actions, a cada 5 min)
> impede o plano grátis de dormir. Abra a URL no PC ou no celular.

> **Localmente o Stockfish 19 já está em `stockfish/stockfish.exe`.** Basta rodar
> `npm start`. As instruções de download abaixo servem para reinstalar/atualizar.

```
Xadrez/
├─ server.js                 <- backend Express + Stockfish (UCI)
├─ package.json
├─ stockfish/                <- COLOQUE O EXECUTÁVEL AQUI
│  └─ stockfish.exe
├─ sincroniza_o_limpa_do_stockfish_em_runstockfishsearch.html   <- frontend
└─ README.md
```

A interface é servida pelo próprio backend em `http://127.0.0.1:3000/`, então
não há problema de `file://` nem de CORS.

---

## 1. Instalar dependências

No terminal, dentro da pasta `Xadrez`:

```powershell
npm install
```

Isso instala `express`, `cors` e `chess.js` (usado para converter UCI → SAN).

## 2. Baixar o Stockfish oficial e colocar na pasta

1. Acesse: <https://stockfishchess.org/download/> ou as releases oficiais
   <https://github.com/official-stockfish/Stockfish/releases>.
2. Baixe a versão para **Windows x86-64** (prefira `avx2`; se o PC for antigo,
   use `x86-64` / `sse41-popcnt`).
3. Extraia o `.zip` e **renomeie o executável para `stockfish.exe`**.
4. Coloque em:

```
C:\Users\iarle\Downloads\Xadrez\stockfish\stockfish.exe
```

> Alternativa: aponte para qualquer caminho com a variável de ambiente
> `STOCKFISH_PATH` (ex.: `set STOCKFISH_PATH=C:\caminho\stockfish.exe`).
>
> Opcional: coloque o arquivo de rede neural `nn-*.nnue` na mesma pasta do
> executável. O Stockfish 16+ já vem com NNUE embutido; versões antigas
> procuram o `.nnue` ao lado do binário.

## 3. Rodar

```powershell
npm start
```

Saída esperada:

```
============================================================
  XADREZ MESTRE AI — BACKEND STOCKFISH
============================================================
  Binário : C:\Users\iarle\Downloads\Xadrez\stockfish\stockfish.exe
  MultiPV : 3
  Threads : 2
  Hash    : 128 MB
  Site    : http://127.0.0.1:3000/
============================================================
[stockfish] pronto: Stockfish 17.1 ...
[http] servidor ouvindo em http://127.0.0.1:3000
```

Abra **<http://127.0.0.1:3000/>** e selecione **Motor → Stockfish** no topo.
O badge deve mostrar `STOCKFISH`.

### Variáveis de ambiente opcionais

| Variável            | Padrão      | Descrição                                  |
|---------------------|-------------|--------------------------------------------|
| `PORT`              | `3000`      | Porta HTTP                                 |
| `HOST`              | `127.0.0.1` local / `0.0.0.0` em nuvem | Interface de rede             |
| `STOCKFISH_PATH`    | auto        | Caminho do executável                      |
| `STOCKFISH_THREADS` | `2`         | Threads do motor                           |
| `STOCKFISH_HASH`    | `128`       | Hash (MB)                                  |

```powershell
$env:PORT=3001; $env:STOCKFISH_THREADS=4; npm start
```

---

## API

### `POST /api/analisar`

```json
{ "fen": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
  "tempoMs": 3000,
  "profundidade": 8 }
```

Resposta:

```json
{
  "ok": true,
  "motor": "Stockfish 17.1",
  "top3": [
    {
      "rank": 1,
      "uci": "c7c5",
      "san": "c5",
      "from": "c7", "to": "c5", "promotion": null,
      "piece": "p", "captured": null,
      "scoreCp": 28, "mate": null,
      "scoreTexto": "+0.28",
      "pv": ["c7c5", "g1f3", "d7d6"],
      "pvSan": ["c5", "Nf3", "d6"]
    }
  ],
  "melhorLance": { "uci": "c7c5", "san": "c5", "from": "c7", "to": "c5", "scoreTexto": "+0.28" },
  "estatisticas": {
    "profundidade": 8,
    "seldepth": 21,
    "nos": 145233,
    "nosPorSegundo": 1200000,
    "tempoGasto": 121
  },
  "parado": false
}
```

- Scores são sempre da **perspectiva das Brancas**.
- `mate` positivo = Brancas dão mate; negativo = Pretas.
- `scoreTexto` já vem formatado (`+0.35`, `#3`, `-#3`).

### `POST /api/parar`

Envia `stop` ao Stockfish e esvazia a fila. Resposta:

```json
{ "ok": true, "parado": true, "cancelados": 0, "analisando": true }
```

### `POST /api/nova-partida`

Envia `ucinewgame` + `isready` ao motor. Chamado pelo botão **Nova Partida**
e ao importar FEN.

### `GET /api/status`

```json
{
  "ok": true,
  "pronto": true,
  "analisando": false,
  "fila": 0,
  "motor": "Stockfish 17.1",
  "binario": "C:\\...\\stockfish\\stockfish.exe",
  "multipv": 3,
  "threads": 2,
  "erro": null
}
```

---

## Como a fila funciona

1. Cada `POST /api/analisar` entra numa fila (`AnalysisQueue`).
2. Só uma análise roda por vez no processo do Stockfish.
3. Um pedido novo **preempta** o anterior (envia `stop` e limpa a fila), para
   que o lance mais recente do tabuleiro nunca fique esperando uma análise
   antiga de 30 s.
4. `POST /api/parar` interrompe imediatamente (botão **Parar**).
5. O parser escuta `info ... multipv N ... score (cp|mate) ... nodes ... nps ...
   time ... pv ...` e responde no `bestmove`.

---

## Solução de problemas

| Sintoma | Causa / solução |
|---|---|
| Badge não vira `STOCKFISH` | Backend não está rodando ou binário ausente. Verifique `http://127.0.0.1:3000/api/status`. |
| `503 Stockfish indisponível` | Coloque `stockfish.exe` em `./stockfish/` ou defina `STOCKFISH_PATH`. |
| `EADDRINUSE` | Porta ocupada: `set PORT=3001 && npm start`. |
| Análise lenta | Aumente `STOCKFISH_THREADS` (ex.: 4/8) ou use binário `avx2`. |
| Windows bloqueia o `.exe` | Propriedades → Desbloquear, ou `Unblock-File .\stockfish\stockfish.exe`. |
| Antivírus reclama | Binários oficiais do GitHub às vezes são sinalizados; baixe só do repositório oficial. |
| Quero usar sem backend | Selecione **Motor Próprio**; o fallback local continua funcionando. |

---

## Deploy 24/7 (sem depender do PC)

Este projeto já inclui `Dockerfile`, `render.yaml` e `scripts/install-stockfish.sh`
para rodar na nuvem com **frontend + API + Stockfish no mesmo serviço**.
Passo a passo completo em **[`DEPLOY.md`](./DEPLOY.md)** (Render, Docker, Railway, Fly.io).
