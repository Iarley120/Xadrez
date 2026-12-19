# Xadrez Mestre AI — assistente manual

Escolha sua cor e registre as jogadas das duas cores. Se escolher pretas, o assistente aguarda o primeiro lance das brancas. Na sua vez, passe o mouse ou toque nas variantes para inspecionar a seta e a sequência. **Aplicar** registra a sugestão principal uma vez. Para escolher outra jogada, use o tabuleiro. A análise nunca joga por você.

## Iniciar localmente

Use Node.js com npm (recomendado: Node 22 ou superior) e abra a pasta do projeto no terminal.

**Windows — PowerShell**

```powershell
npm.cmd ci
npm.cmd start
```

O executável da distribuição local fica em `stockfish\stockfish.exe`. Alternativa: abra `INICIAR-TUDO.bat` e depois `ABRIR-SITE.bat`. Os atalhos usam o servidor local. O túnel público antigo só é ativado se você passar `tunel` ao primeiro script.

**Linux x86-64**

```bash
npm ci
bash scripts/install-stockfish.sh
npm start
```

O instalador usa `curl`, `tar` e utilitários GNU. Outra opção é definir `STOCKFISH_PATH` com o caminho de um [Stockfish oficial](https://stockfishchess.org/download/). No Git, o binário é ignorado. Variáveis opcionais: `STOCKFISH_THREADS` (2), `STOCKFISH_HASH` (128 MB), `PORT` (3000) e `HOST` (127.0.0.1 localmente; 0.0.0.0 com `PORT` explícita).

Abra **http://127.0.0.1:3000/** e consulte [o estado do motor](http://127.0.0.1:3000/api/status). Use HTTP, pois o HTML, `play.js`, `worker.js`, `rules.js`, `style.css` e `chess.js` são servidos pelo Express. O servidor e o navegador usam a mesma instalação de chess.js 0.10.3. Fontes, ícones e peças SVG podem usar internet; as peças têm alternativa Unicode.

## Ajustes e limites

- Prof. Máx. é o teto de busca em meios-lances: 4, 6, **8**, 12, 16, 20, 24 ou 30. Tempo: 1, **3**, 5, 10, 15 ou 30 segundos. Os valores em negrito são os padrões. Os controles são independentes.
- `Prof. 14/24` significa que o motor concluiu 14 dos 24 níveis solicitados. O limite pode encerrar a busca antes. O tempo total inclui comunicação e preparação; pode ultrapassar o orçamento de busca. Um atalho legal, como mate em um, usa profundidade 0.
- O Stockfish usa MultiPV 3 quando há três ou mais alternativas. O Worker JavaScript costuma concluir menos níveis no mesmo prazo. Se o Stockfish falhar, o assistente avisa e tenta o Worker com o tempo restante. Sem resultado, use **Retomar**. **Parar** cancela a análise e permite continuar movendo manualmente.
- As avaliações são das brancas. `+M2` indica mate das brancas em dois; `-M2`, das pretas. A linha exibida é uma previsão. Outros lances do adversário podem exigir uma nova sequência.
- O histórico permite detectar repetições desde o início ou desde a última importação de FEN. Uma FEN isolada não recupera o histórico anterior. O assistente encerra automaticamente ao detectar repetição tripla ou 50 lances, conforme chess.js.

## Testes e medições

É preciso ter o Stockfish e o Google Chrome instalados. Para outro Chromium compatível, configure `CHROME_PATH` com o caminho do executável. Após `npm ci`, execute no Windows com `npm.cmd` ou no Linux com `npm`:

```bash
npm test
npm run benchmark
```

Os comandos iniciam servidores de teste locais em portas livres e os encerram ao terminar. O benchmark pode levar vários minutos; sobrescreve `benchmark.json`. Veja [RELATORIO.md](RELATORIO.md) para posições, critérios, resultados e limitações. `npm run css` recompila os estilos locais depois de alterações nas classes do HTML.

## API

`POST /api/analisar` aceita JSON. Exemplo com histórico:

```json
{
  "session":"aba-1", "gameId":"partida-1", "search":1,
  "initialFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "moves":["e2e4"],
  "fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
  "tempoMs":3000, "profundidade":8
}
```

Para uma posição avulsa basta `fen`. O servidor reconstrói até 1.024 meios-lances UCI e rejeita divergências. Retorna `top3`, `melhorLance`, `motor` e `estatisticas`. `mateUci` é relativo ao lado a jogar, enquanto `mate` e `scoreCp` são relativos às brancas.

`POST /api/parar` usa `session`, `gameId` e `search`. `POST /api/nova-partida` cancela apenas pedidos da partida identificada por `session` e `gameId`. Cada aba cria identificadores aleatórios. A fila FIFO comporta até 12 pedidos contando o ativo. O processo é reutilizado, com sincronização UCI entre buscas. Os identificadores separam análises; não são autenticação.

Para verificar o contêiner Linux localmente:

```bash
docker build -t xadrez-local .
docker run --rm -p 127.0.0.1:8080:8080 xadrez-local
```

Abra http://127.0.0.1:8080/api/status e confira `pronto`. O Dockerfile e o Render usam o CSS já compilado e instalam apenas dependências de produção.
