#!/bin/sh
# next.sh <folder> <id>[.author]: goes on as far as there are answers. Prints DONE, or the next prompt file and the file for its answer.
exec node --no-warnings "$(dirname "$0")/cli.ts" next "$@"
