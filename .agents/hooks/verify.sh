#!/usr/bin/env bash
# Stop hook (Claude Code + Codex): block stopping while typecheck/tests fail.
input=$(cat)
# Already blocked once this turn: let the agent stop rather than loop forever.
grep -q '"stop_hook_active": *true' <<<"$input" && exit 0
cd "$(git rev-parse --show-toplevel)" || exit 0
git diff --quiet HEAD -- packages && [ -z "$(git ls-files -o --exclude-standard packages)" ] && exit 0
out=$( { pnpm typecheck && pnpm test; } 2>&1 ) && exit 0
printf '%s' "$out" | tail -40 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify({decision:"block",reason:"pnpm typecheck/test failed, fix before finishing:\n"+s})))'
