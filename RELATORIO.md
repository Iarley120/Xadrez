# Validação do assistente manual

## Ambiente e linha de base

Windows x64, Intel Core i5-10210U 1,60 GHz, Node v26.1.0, Express 4.22.3, chess.js 0.10.3, Chrome 159.0.8154.110, Playwright Core 1.66.1 e Stockfish 19 (2 threads, hash de 128 MB). `npm ci` limpo antes das alterações e novamente após instalar as ferramentas de teste.

Posição inicial, MultiPV 3, teto de 800 ms, pedidos HTTP sequenciais em profundidade crescente, uma amostra por nível. Na versão original o navegador só oferecia até 12; a medição usou diretamente a API. Cada coluna mostra **profundidade / busca em ms / total HTTP em ms**.

| Prof. | Antes | Depois |
|---:|---:|---:|
|4|4 / 5 / 107|4 / 2 / 101|
|8|8 / 20 / 32|8 / 9 / 26|
|12|12 / 84 / 94|12 / 202 / 216|
|16|16 / 554 / 561|16 / 471 / 485|
|20|19 / 800 / 809|16 / 802 / 816|
|24|19 / 800 / 806|17 / 801 / 819|
|30|19 / 801 / 807|16 / 801 / 815|

Antes, a API registrava a maior profundidade observada, mesmo parcial. Agora usa a última profundidade completa com as variantes esperadas e sem pontuações limitadas por `upperbound` ou `lowerbound`. A comparação não mede isoladamente velocidade: havia carga concorrente na segunda coleta, e o hash e as duas threads introduzem variação. A profundidade 12 demorou mais e os níveis altos relataram menos iterações. O número de nós/s na última medição caiu de 1.125.034 para 744.632. Não há evidência de aceleração geral.

## Testes

Última execução após `npm ci`: **18 aprovados, 0 falhas, 0 ignorados**, em 17,48 segundos. A página inicial, os cinco recursos locais e `/api/status` responderam HTTP 200.

`npm test`: a suíte cobre o parser e o ordenamento com linhas construídas, regras e busca do Worker em contexto JavaScript, API Express e Stockfish 19 real. Há testes UCI diretos dos dois mates imediatos nos oito níveis, sem passar pelo atalho da aplicação.

No Chrome real, o teste das pretas registra `1.e4`, aguarda, compara FEN, turno e histórico após prévia, tenta aplicar duas vezes, desfaz e escolhe outro lance. Também cobre toque em viewport de 360 px, arrastar com mouse, promoção, repetição, duas abas, troca 4→30, tempo preservado, cancelamento, reinício e troca de motor. A falha HTTP 503 e a resposta atrasada foram simuladas com interceptação no navegador; o Worker reserva é real nesse teste. Outro teste simula falha simultânea do servidor e da construção do Worker. Os testes de navegador bloqueiam recursos HTTPS externos.

## Referências táticas

Notação SAN internacional. As posições de mate em dois e três são conferidas por uma busca de teste independente da pontuação dos motores: exige uma continuação vencedora contra **cada** resposta legal e descarta um mate mais curto. A suíte também verifica as duas defesas na posição de resistência.

| Caso | Histórico ou FEN | Critério |
|---|---|---|
|Pastor|`e4 e5 Bc4 Nc6 Qh5 Nf6`|`Qxf7#`, protegido pelo bispo.|
|Louco|`f3 e5 g4`|`Qh4#`, pela diagonal aberta.|
|Promoção|`7k/5P2/6K1/8/8/8/8/8 w - - 0 1`|`f8=Q#` ou `f8=R#`. Na interface o jogador mantém as quatro escolhas.|
|Mate em 2|`7k/8/5K2/8/8/8/8/1Q6 w - - 0 1`|Ex.: `Qb7 Kg8 Qg7#`. `Kg6` e `Qg1` também apareceram. `Kf7` e `Qg6` afogam.|
|Mate em 3|`7k/8/4K3/8/8/8/8/1Q6 w - - 0 1`|Ex.: `Kf6 Kg8 Qb7 Kf8 Qb8#`. Também foram observados `Qb7` e `Qg1` como primeiro lance.|
|Resistência|`6k1/8/5K2/5Q2/8/8/8/8 b - - 0 1`|`Kh8` adia o mate: `Kg6 Kg8 Qc8#`. `Kf8` permite `Qc8#` de imediato.|
|Ataque precipitado|`e4 e5 Qh5 Nc6`|Evitar `Qxf7+ Kxf7`, que entrega a dama por um peão. Esse critério só testa a recusa do sacrifício.|
|Defesa única|`7k/8/5K2/8/8/8/8/1Q6 b - - 0 1`|`Kg8` obrigatório, sem execução automática.|
|Bloqueio em xeque|`r7/8/8/8/8/8/2k5/K1B5 w - - 0 1`|A quiescência precisa buscar `Ba3 Rxa3#`.|
|Repetição|`Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8`|Empate, sem nova sugestão.|

## Benchmark

`npm run benchmark` executou 256 consultas: dois motores × oito níveis × dois tempos × oito posições. Os sete primeiros casos da tabela contam para acerto, exigindo a distância correta quando há mate. A posição inicial é controle de profundidade. As três soluções imediatas usam o atalho de regras e ficam fora das estatísticas de busca. Os outros cinco casos entram na mediana e p95, pelo método de posto mais próximo (p95 equivale ao máximo de cinco observações). O tempo inclui a requisição local ou criação do Worker, sem renderização. O Stockfish reutiliza o processo e o hash. Dados individuais e variantes: [benchmark.json](benchmark.json).

Cada coluna de motor mostra **acertos/7 · profundidade mediana · profundidade inicial · mediana em ms · p95 em ms**.

|Prof.|Stockfish 1 s|Worker 1 s|Stockfish 5 s|Worker 5 s|
|---:|---|---|---|---|
|4|6 · 4 · 4 · 22 · 40|7 · 3 · 3 · 928 · 1020|7 · 4 · 4 · 7 · 10|7 · 3 · 3 · 1719 · 5056|
|6|7 · 6 · 6 · 21 · 31|7 · 3 · 2 · 1015 · 1023|7 · 6 · 6 · 6 · 12|7 · 4 · 4 · 4353 · 5014|
|8|7 · 8 · 8 · 15 · 55|7 · 3 · 3 · 1020 · 1036|7 · 8 · 8 · 7 · 21|7 · 4 · 4 · 3728 · 5023|
|12|7 · 12 · 12 · 20 · 122|7 · 3 · 2 · 1017 · 1035|7 · 12 · 12 · 7 · 98|7 · 4 · 4 · 3667 · 5014|
|16|7 · 16 · 16 · 21 · 948|7 · 3 · 3 · 1017 · 1049|7 · 16 · 16 · 7 · 714|7 · 3 · 3 · 3995 · 5034|
|20|7 · 20 · 18 · 7 · 1010|7 · 3 · 3 · 1015 · 1024|7 · 20 · 20 · 9 · 3372|7 · 4 · 4 · 3939 · 5015|
|24|7 · 24 · 18 · 9 · 1011|7 · 3 · 3 · 1012 · 1017|7 · 24 · 24 · 11 · 5014|7 · 4 · 4 · 4038 · 5019|
|30|7 · 30 · 17 · 12 · 1018|7 · 3 · 3 · 1013 · 1014|7 · 30 · 21 · 18 · 5036|7 · 4 · 4 · 3831 · 5022|

**Distância até o mate:** os dois motores encontraram 1, 1, 1, 2, 3 e 2 nos seis primeiros casos em todos os perfis, com uma exceção. No nível 4 com 1 s, o Stockfish escolheu corretamente `Kh8`, mas indicou mate em 3. A linha começava por `Qc8+` depois de `Kh8`; `Kg6` encurta a vitória para dois lances das brancas. Os níveis seguintes reconheceram o caminho curto. Com 5 s, o nível 4 encerrou por profundidade com o hash já aquecido; não há como atribuir a diferença apenas ao tempo.

**Interpretação:** com 5 s, o Stockfish atingiu 24 na posição inicial ao solicitar 24, mas apenas 21 ao solicitar 30. As três posições de final simples elevam a mediana. O Worker usa geração de lances legais e SAN do chess.js em JavaScript, com quiescência e até três variantes na raiz. Na abertura completou 2–3 níveis com 1 s e 3–4 com 5 s. Os limites de tempo prevaleceram. A amostra é pequena e não estabelece força de jogo geral, garantia de vitória ou ganho de velocidade em cada nível.

## Limitações

O servidor local foi acessado por HTTP com `npm start`. O Docker CLI não estava instalado. Dockerfile, Render e scripts de inicialização foram revisados; não houve build Linux, deploy, abertura de túnel, execução dos atalhos gráficos ou teste em telefone físico. Os comandos de reprodução estão no README. Nenhuma publicação foi feita.
