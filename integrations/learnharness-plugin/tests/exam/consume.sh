#!/bin/sh
# consume.sh <folder> <id>...: writes <folder>/results/<id>/result.json and sheet.png.
exec node --no-warnings "$(dirname "$0")/cli.ts" consume "$@"
