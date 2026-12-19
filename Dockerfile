# ============================================================================
# Xadrez Mestre AI — imagem de produção (Node + Stockfish oficial Linux)
# Serve o frontend E a API no mesmo serviço (uma URL só, sem CORS).
# ============================================================================
FROM node:20-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# curl/tar para baixar o Stockfish oficial; ca-certificates para HTTPS
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# Dependências (usa package-lock para build reprodutível)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Código do app
COPY server.js rules.js play.js worker.js style.css *.html ./
COPY scripts/install-stockfish.sh ./scripts/

# Baixa o binário oficial do Stockfish (build universal Linux x86-64)
RUN bash scripts/install-stockfish.sh

ENV STOCKFISH_PATH=/app/stockfish/stockfish
# Ajustado para instâncias pequenas (512 MB): 1 thread e 64 MB de hash
ENV STOCKFISH_THREADS=1
ENV STOCKFISH_HASH=64
ENV PORT=8080

EXPOSE 8080

# Healthcheck nativo do Docker (opcional, ajuda o host)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
