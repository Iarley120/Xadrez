#!/usr/bin/env bash
# ============================================================================
# Baixa o Stockfish oficial (build "universal" Linux x86-64) para ./stockfish/
# Usado no deploy (Render/Railway/Docker). Requer curl e tar.
# ============================================================================
set -euo pipefail

VERSION="${STOCKFISH_VERSION:-sf_19}"
ASSET="stockfish-linux-x86-64-universal"
URL="https://github.com/official-stockfish/Stockfish/releases/download/${VERSION}/${ASSET}.tar.gz"

DEST_DIR="$(cd "$(dirname "$0")/.." && pwd)/stockfish"
mkdir -p "$DEST_DIR"

if [ -x "$DEST_DIR/stockfish" ]; then
  echo "[stockfish] binário já existe em $DEST_DIR/stockfish (pulando download)."
  "$DEST_DIR/stockfish" --version || true
  exit 0
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[stockfish] baixando $URL"
curl -fL --retry 3 --retry-delay 2 "$URL" -o "$TMP_DIR/stockfish.tar.gz"

echo "[stockfish] extraindo..."
tar -xzf "$TMP_DIR/stockfish.tar.gz" -C "$TMP_DIR"

SRC="$(find "$TMP_DIR" -type f -name "$ASSET" | head -n 1)"
if [ -z "${SRC}" ]; then
  echo "[stockfish] ERRO: binário '$ASSET' não encontrado no pacote." >&2
  exit 1
fi

install -m 0755 "$SRC" "$DEST_DIR/stockfish"
echo "[stockfish] instalado em $DEST_DIR/stockfish"
"$DEST_DIR/stockfish" --version || true
