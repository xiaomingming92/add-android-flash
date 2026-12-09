#!/bin/sh
# 兼容入口（旧名）：转调 add-flash（Node 实现）
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec "$here/add-flash.sh" "$@"
