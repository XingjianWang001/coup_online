#!/usr/bin/env bash
# 用假的 sudo/docker/curl 运行 deploy-private-remote.sh，记录它发出的每条 docker 命令，检查（ADR-0020）：
# 公网模式只把 app 叠加 compose.edge.yaml 接入 edge-coup；私有模式不叠加；edge 网络缺失时不动正在运行的 app；
# 任何模式都不停、不删 Caddy / edge / cocrank 的容器、网络、卷，也不改 ~/.edge 和其他项目的目录。
# 运行：bash scripts/deploy-private-remote.check.sh
set -euo pipefail
unset MSYS_NO_PATHCONV  # Windows Git Bash: let native git see /tmp paths even when a caller (edge's integration test) disabled conversion
repo=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# 部署脚本从服务器上的 repo.git 按提交取文件（deploy-private.ps1 已推送）：这里建一个只含 compose 文件的提交代替
mkdir "$tmp/src" && cp "$repo/compose.yaml" "$repo/compose.edge.yaml" "$tmp/src/"
git -C "$tmp/src" init -q && git -C "$tmp/src" add . && git -C "$tmp/src" -c user.name=check -c user.email=check@example.test commit -qm release
rev=$(git -C "$tmp/src" rev-parse HEAD)
fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p "$tmp/bin"
# 假 sudo 只记录命令；docker network inspect edge-coup 的结果由 NET_RC 决定
cat > "$tmp/bin/sudo" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$LOG"
[[ $* == *'network inspect edge-coup'* ]] && exit "${NET_RC:-0}"
exit 0
EOF
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/bin/docker"
printf '#!/usr/bin/env bash\necho ok\n' > "$tmp/bin/curl"
chmod +x "$tmp/bin/"*

snapshot() { (cd "$1" && find .edge .cocrank | sort && find .edge .cocrank -type f -exec sha256sum {} + | sort); }

run() {  # $1 = 域名参数（空 = 私有模式），$2 = edge-coup 网络是否存在（0/1）；返回部署脚本的退出码
  home="$tmp/home-$RANDOM"
  release="$home/.coup-online/releases/$rev" current="$home/.coup-online/current"
  mkdir -p "$release" "$home/.edge/sites" "$home/.edge/www" "$home/.cocrank"
  if [[ ${3:-} == claude ]]; then
    printf 'CLAUDE_T3_KEY=test-marker\n' > "$home/.coup-online/claude.env"
  fi
  git clone -q --bare "$tmp/src" "$home/.coup-online/repo.git"
  echo 'www.example.test { file_server }' > "$home/.edge/sites/www.caddy"
  echo homepage > "$home/.edge/www/index.html"
  echo data > "$home/.cocrank/keep"
  snapshot "$home" > "$tmp/before"
  : > "$tmp/log"
  local rc=0
  LOG="$tmp/log" NET_RC="$2" HOME="$home" PATH="$tmp/bin:$PATH" \
    bash "$repo/scripts/deploy-private-remote.sh" "$rev" "$1" > "$tmp/out" 2>&1 || rc=$?
  snapshot "$home" > "$tmp/after"
  cmp -s "$tmp/before" "$tmp/after" || { diff "$tmp/before" "$tmp/after" >&2; fail 'deploy changed ~/.edge or another project directory'; }
  if grep -E -i 'caddy|cocrank| rm( |$)|down|stop|kill|prune|remove-orphans|network (rm|create|connect|disconnect)|volume' "$tmp/log" >&2; then
    fail 'deploy issued a command outside the coup app'
  fi
  if grep 'docker compose' "$tmp/log" | grep -v -e '-p coup-online ' -e 'docker compose version$' >&2; then
    fail 'compose command without -p coup-online'
  fi
  return $rc
}

run coup.example.test,coup2.example.test 0 || { cat "$tmp/out" >&2; fail 'public deploy failed'; }
grep -qx 'docker compose -p coup-online -f compose.yaml -f compose.edge.yaml up -d --no-build app' "$tmp/log" || fail 'public deploy did not join edge'
[[ $(cat "$release/.env") == 'TRUST_PROXY=1' ]] || fail 'public .env'
[[ $(cat "$current") == "$rev" ]] || fail 'public current'

run '' 0 || { cat "$tmp/out" >&2; fail 'private deploy failed'; }
grep -qx 'docker compose -p coup-online -f compose.yaml up -d --no-build app' "$tmp/log" || fail 'private deploy command'
if grep -q 'compose.edge.yaml' "$tmp/log"; then fail 'private deploy joined edge'; fi
[[ ! -e $release/.env ]] || fail 'private deploy wrote .env'

run coup.example.test 0 claude || fail 'public deploy with Claude failed'
grep -Fq -- "--env-file $home/.coup-online/claude.env --env-file .env up -d" "$tmp/log" || fail 'public deploy lost room keys or proxy setting'
[[ $(cat "$release/.env") == 'TRUST_PROXY=1' ]] || fail 'public release contains secrets'
run '' 0 claude || fail 'private deploy with Claude failed'
grep -Fq -- "--env-file $home/.coup-online/claude.env up -d" "$tmp/log" || fail 'private deploy lost room keys'
if grep -q test-marker "$tmp/log"; then fail 'secret on command line'; fi

if run coup.example.test 1; then fail 'deploy without the edge network succeeded'; fi
grep -q 'edge-coup is missing' "$tmp/out" || fail 'missing-network message'
if grep -q ' up ' "$tmp/log"; then fail 'deploy without the edge network replaced the app'; fi
[[ ! -e $current ]] || fail 'deploy without the edge network marked a release current'
echo 'deploy-private-remote check passed'
