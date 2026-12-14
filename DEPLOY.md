# Deploy 24/7 — Xadrez Mestre AI (Stockfish nativo)

Este projeto está rodando **na nuvem, sem depender do seu PC**, com
**frontend + API + Stockfish no mesmo serviço** (uma URL só, sem CORS):

> ## ✅ Publicado: https://xadrez-mestre-ai.onrender.com
> Render (plano Free, sem cartão) + keep-alive automático via GitHub Actions.

> ⚠️ **Vercel sozinho NÃO serve** para este projeto: ele é *serverless* e não
> mantém um processo nativo do Stockfish (`stockfish.exe`/binário Linux) rodando
> com fila/stop. Use **Render**, **Railway**, **Fly.io** ou uma **VPS** com Docker.

Arquivos de deploy já incluídos:

```
render.yaml                     <- deploy 1 clique no Render
Dockerfile                      <- deploy em qualquer VPS/Railway/Fly
.dockerignore
scripts/install-stockfish.sh    <- baixa o Stockfish oficial Linux (sf_19)
```

---

## Opção A — Render (recomendado, grátis e sem cartão)

### 1) Suba o projeto no GitHub
1. Crie uma conta em <https://github.com> (se ainda não tiver).
2. Crie um repositório novo **vazio** (ex.: `xadrez-mestre-ai`).
3. No seu PC, dentro da pasta `Xadrez`, rode (troque `SEU_USUARIO/SEU_REPO`):

```powershell
cd C:\Users\iarle\Downloads\Xadrez
git init
git add .
git commit -m "deploy xadrez stockfish"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPO.git
git push -u origin main
```

> `node_modules`, `cloudflared.exe` e o `stockfish.exe` do Windows **não** vão
> para o Git (estão no `.gitignore`). O Stockfish do Linux é baixado no build.

### 2) Deploy no Render
1. Entre em <https://render.com> e faça login **com o GitHub**.
2. Clique em **New → Blueprint**.
3. Selecione o repositório que você criou.
4. O Render lê o `render.yaml` automaticamente. Clique em **Apply**.
5. Aguarde o build (3–6 min; ele baixa ~103 MB do Stockfish uma vez).
6. Quando ficar **Live**, abra a URL `https://xadrez-mestre-ai.onrender.com`
   (o nome pode variar). O site **já abre no Stockfish** automaticamente.

### Observações do plano grátis
- A instância **dorme após ~15 min sem acesso**. Neste deploy isso é evitado pelo
  **keep-alive** abaixo, que pinga o serviço a cada 5 minutos.
- Limites: ~512 MB de RAM e 0,1 CPU. Já deixamos `Threads=1` e `Hash=64 MB`
  para caber bem.
- Para mais velocidade (0,5 CPU+), use o plano pago do Render (a partir de
  ~US$ 7/mês) ou uma VPS.

### Keep-alive (já ativo)
O workflow [`.github/workflows/keepalive.yml`](./.github/workflows/keepalive.yml)
executa a cada 5 minutos e chama `GET /api/status`, mantendo a instância acordada.

- Se a URL do serviço mudar, defina a variável `SITE_URL` em
  **GitHub → Settings → Secrets and variables → Actions → Variables**.
- O GitHub pausa workflows agendados após ~60 dias sem atividade no repositório;
  se isso acontecer, faça qualquer commit (ou rode o workflow manualmente em
  **Actions → Keep-alive do Render → Run workflow**).

---

## Opção B — Docker (VPS, Railway, Fly.io, etc.)

Requer Docker instalado no servidor (ou na máquina de build):

```bash
docker build -t xadrez-mestre-ai .
docker run -d --restart unless-stopped -p 80:8080 --name xadrez xadrez-mestre-ai
```

Acesse `http://SEU_IP/`. O container já baixa o Stockfish oficial no build,
expõe a porta `8080` internamente e reinicia sozinho.

### Railway (rápido)
1. <https://railway.app> → **New Project → Deploy from GitHub repo**.
2. Selecione o repositório. O Railway detecta o `Dockerfile` e faz o build.
3. Em **Settings → Networking**, gere o domínio público.

### Fly.io
```bash
fly launch          # aceite o Dockerfile gerado
fly deploy
```

---

## Variáveis de ambiente suportadas

| Variável             | Padrão (nuvem) | Descrição                                  |
|----------------------|----------------|--------------------------------------------|
| `PORT`               | `3000`         | Porta HTTP (o host geralmente injeta)      |
| `HOST`               | `0.0.0.0`*     | Interface de rede                          |
| `STOCKFISH_PATH`     | auto           | Caminho do binário                         |
| `STOCKFISH_THREADS`  | `2`            | Threads do motor                           |
| `STOCKFISH_HASH`     | `128`          | Hash (MB)                                  |
| `STOCKFISH_VERSION`  | `sf_19`        | Versão baixada pelo script de build        |

\* `0.0.0.0` quando `PORT` está definido (nuvem). Localmente usa `127.0.0.1`.

Em instâncias pequenas (512 MB), use `STOCKFISH_THREADS=1` e
`STOCKFISH_HASH=64` (já configurado no `render.yaml` e no `Dockerfile`).

---

## Como saber se está tudo certo
Abra `https://SUA-URL/api/status`. Deve retornar:

```json
{ "ok": true, "pronto": true, "motor": "Stockfish 19", "multipv": 3, ... }
```

E no site: badge **STOCKFISH**, setas verde/ciano, Top 3, barra de avaliação,
relatório do GM, nós/nós/s e botão **Parar** funcionando.

---

## Problemas comuns
| Sintoma | Solução |
|---|---|
| Build falhou ao baixar Stockfish | Rode o build de novo (instabilidade de rede). O script tenta 3x. |
| `/api/status` com `pronto:false` | Veja os logs do serviço; confira `STOCKFISH_PATH`. |
| Primeira abertura lenta | Plano grátis “dormindo”; aguarde ~50 s ou use plano pago. |
| `503 Stockfish indisponível` | Binário não instalado no build; confira o log do `install-stockfish.sh`. |
