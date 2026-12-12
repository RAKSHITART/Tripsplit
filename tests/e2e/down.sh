#!/bin/bash
# Kill each recorded process group (no pattern matching, so this can never kill the calling shell).
if [ -f /tmp/e2e.pids ]; then for p in $(cat /tmp/e2e.pids); do kill -- -"$p" 2>/dev/null; kill "$p" 2>/dev/null; done; fi
rm -f /tmp/e2e.pids; exit 0
