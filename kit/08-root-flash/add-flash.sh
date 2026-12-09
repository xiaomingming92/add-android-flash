#!/bin/sh
# add-flash launcher (Node). Real code: ../tools/add-flash/
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec "${ADDFLASH_NODE:-node}" "$here/../tools/add-flash/add-flash.mjs" "$@"
