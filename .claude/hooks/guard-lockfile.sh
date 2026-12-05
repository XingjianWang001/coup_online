#!/usr/bin/env bash
# PreToolUse: CI installs with --frozen-lockfile, so the lockfile only changes through pnpm.
grep -q '"file_path": *"[^"]*pnpm-lock.yaml"' || exit 0
echo "Don't edit pnpm-lock.yaml by hand; change package.json and run pnpm install." >&2
exit 2
