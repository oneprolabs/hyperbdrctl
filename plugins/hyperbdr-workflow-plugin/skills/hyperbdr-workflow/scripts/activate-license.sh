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

# Permit one logical line and a trailing newline, while trimming surrounding whitespace.
if ! activation_code=$(
  awk '
    {
      line = $0
      sub(/^[[:space:]]+/, "", line)
      sub(/[[:space:]]+$/, "", line)
      if (line != "") {
        count++
        value = line
      }
    }
    END {
      if (count != 1) exit 2
      print value
    }
  ' "$ACTIVATION_FILE"
); then
  printf '%s\n' "activation file must contain exactly one non-empty line" >&2
  exit 2
fi

if [ -z "$activation_code" ]; then
  printf '%s\n' "activation file contains no activation code" >&2
  exit 2
fi

# The CLI requires --ddty. Do not enable shell tracing or print its response.
if ! "$CLI" license activate --ddty "$activation_code" -o json >/dev/null; then
  unset activation_code
  printf '%s\n' "license activation failed; no activation code was printed" >&2
  exit 1
fi
unset activation_code

printf '%s\n' "license activation submitted"
printf '%s\n' "license inventory page 1 follows; read all pages for final quantities"
"$CLI" license list --page 1 --page-size 50 -o json
