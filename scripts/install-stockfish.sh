#!/usr/bin/env bash
# ============================================================================
# Baixa o Stockfish oficial (build "universal" Linux x86-64) para ./stockfish/
# Usado no deploy (Render/Railway/Docker). Requer curl, tar, od e install.
#
# Variáveis:
#   STOCKFISH_VERSION  versão/release do GitHub (padrão: sf_19)
# ============================================================================
set -euo pipefail

VERSION="${STOCKFISH_VERSION:-sf_19}"
ASSET="stockfish-linux-x86-64-universal"
URL="https://github.com/official-stockfish/Stockfish/releases/download/${VERSION}/${ASSET}.tar.gz"

DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/stockfish"
BIN="$DEST_DIR/stockfish"
mkdir -p "$DEST_DIR"

is_elf() {
  [ -f "$1" ] || return 1
  [ "$(head -c 4 "$1" | od -An -tx1 | tr -d ' \n')" = "7f454c46" ]
}

if [ -x "$BIN" ] && is_elf "$BIN"; then
  echo "[stockfish] binário válido já existe em $BIN (pulando download)."
  ls -l "$BIN"
  exit 0
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[stockfish] baixando $URL"
curl -fL --retry 3 --retry-delay 2 --retry-all-errors --connect-timeout 30 \
  "$URL" -o "$TMP_DIR/stockfish.tar.gz"

echo "[stockfish] extraindo..."
tar -xzf "$TMP_DIR/stockfish.tar.gz" -C "$TMP_DIR"

SRC="$(find "$TMP_DIR" -type f -name "$ASSET" | head -n 1 || true)"
if [ -z "${SRC}" ]; then
  echo "[stockfish] aviso: '$ASSET' não encontrado pelo nome; tentando pelo maior executável..."
  SRC="$(find "$TMP_DIR" -type f -size +20M | head -n 1 || true)"
fi

if [ -z "${SRC}" ] || [ ! -f "${SRC}" ]; then
  echo "[stockfish] ERRO: binário não encontrado no pacote baixado." >&2
  ls -lR "$TMP_DIR" >&2 || true
  exit 1
fi

install -m 0755 "$SRC" "$BIN"

if ! is_elf "$BIN"; then
  echo "[stockfish] ERRO: o arquivo instalado não é um binário ELF Linux válido." >&2
  exit 1
fi

echo "[stockfish] instalado em $BIN ($(du -h "$BIN" | cut -f1))"

# Teste rápido (não fatal): confirma que o binário roda nesta máquina.
if command -v timeout >/dev/null 2>&1; then
  NOME="$(printf 'uci\nquit\n' | timeout 20 "$BIN" 2>/dev/null | grep -m1 '^id name' || true)"
  if [ -n "$NOME" ]; then
    echo "[stockfish] teste ok: $NOME"
  else
    echo "[stockfish] aviso: não foi possível executar o teste UCI agora (o servidor tentará no start)."
  fi
fi
