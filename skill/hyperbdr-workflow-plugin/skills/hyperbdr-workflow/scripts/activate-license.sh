#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CLI=${HYPERBDRCTL:-"$SCRIPT_DIR/hyperbdrctl"}
ACTIVATION_FILE=${1:-${HYPERBDR_ACTIVATION_FILE:-"${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/license.activation"}}

if [ ! -x "$CLI" ]; then
  printf '%s\n' "hyperbdrctl executable not found: $CLI" >&2
  exit 2
fi

if [ ! -f "$ACTIVATION_FILE" ] || [ ! -r "$ACTIVATION_FILE" ] || [ ! -s "$ACTIVATION_FILE" ]; then
  printf '%s\n' "activation file is missing, unreadable, or empty" >&2
  exit 2
fi

# Fail closed with older CLIs; never fall back to putting the code in argv.
if ! "$CLI" license activate --ddty-file - -o json <"$ACTIVATION_FILE" >/dev/null; then
  printf '%s\n' "license activation failed; no activation code was printed" >&2
  exit 1
fi
printf '%s\n' "license activation submitted"
printf '%s\n' "license inventory page 1 follows; read all pages for final quantities"
"$CLI" license list --page 1 --page-size 50 -o json
