#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ -x ./runtime/node ]; then
  ./runtime/node ./server.mjs --open
else
  printf 'Please extract the complete Mac ZIP before starting.\n'
  read -r answer
fi
