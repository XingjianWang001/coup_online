#!/usr/bin/env bash
set -euo pipefail

revision=${1:?A release commit is required}
[[ $revision =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid release commit.' >&2; exit 1; }
domain=${2:-}
# 多个域名用逗号分隔，同一个 app 同时用这些域名提供
name='([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}'
[[ -z $domain || $domain =~ ^$name(,$name)*$ ]] || { echo 'Invalid domain.' >&2; exit 1; }

root="$HOME/.coup-online"
release="$root/releases/$revision"
uploads="$root/uploads/$revision"
# deploy-private.ps1 已把该提交 push 进 repo.git（只传服务器缺的对象）；repo.git 只是缓存，删了下次部署整段重推
git --git-dir="$root/repo.git" archive "$revision" | tar -x -C "$release"
mkdir -p "$root/.private-credits"
for name in roster sites; do
  if [[ -f "$uploads/$name.json" ]]; then
    mv -- "$uploads/$name.json" "$root/.private-credits/$name.json"
  fi
done
ln -sfnT "$root/.private-credits" "$release/.private-credits"

if ! command -v docker >/dev/null || ! sudo docker compose version >/dev/null 2>&1; then
  . /etc/os-release
  if [[ $ID != ubuntu || $VERSION_ID != 24.04 ]]; then
    echo 'Automatic Docker installation supports Ubuntu 24.04 only.' >&2
    exit 1
  fi
  sudo apt-get update
  sudo apt-get install -y docker.io docker-compose-v2 curl
  sudo systemctl enable --now docker
fi
if ! command -v curl >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y curl
fi
if ! sudo docker info >/dev/null 2>&1; then
  sudo systemctl start docker
  sudo docker info >/dev/null
fi

cd "$release"
echo "Building $revision before replacing the running app..."
sudo env BUILDKIT_PROGRESS=plain docker compose -p coup-online -f compose.yaml build app
# 替换容器前读控制台（#114），用刚构建的镜像里的 node 判断；有真人在打就问运营者，默认不继续。
# 读不到（首次部署、旧版本没有控制台端口）或检查本身出错都不阻断，只有运营者答不继续才停。检查之后到重启前的几秒里有人开局：接受
if state=$(curl -fsS --max-time 5 http://127.0.0.1:8788/api/state 2>/dev/null); then
  check=0
  printf '%s' "$state" | sudo docker compose -p coup-online -f compose.yaml run --rm --no-deps -T app node scripts/deploy-room-check.mjs || check=$?
  if ((check == 2)); then
    read -r -p 'Deploy anyway and end these games? [y/N] ' answer
    # 退出码 3 = 运营者取消，deploy-private.ps1 据此报取消而不是部署失败
    [[ $answer =~ ^[Yy]([Ee][Ss])?$ ]] || exit 3
  elif ((check != 0)); then
    echo "Room check skipped: the check itself failed (exit code $check)."
  fi
else
  echo 'Room check skipped: the console did not answer (first deploy or a release without it).'
fi
# 专房密钥只留在服务器上。仅启动容器时读取，不复制到每次发布的目录或构建上下文。
room_env=()
if [[ -f $root/claude.env ]]; then
  room_env=(--env-file "$root/claude.env")
fi
if [[ -n $domain ]]; then
  # 80/443、证书和域名路由归独立的 edge 项目（ADR-0020）：这里只把 app 接入 edge 的网络，不碰 Caddy 和 ~/.edge
  if ! sudo docker network inspect edge-coup >/dev/null 2>&1; then
    echo 'Docker network edge-coup is missing. Deploy the edge project first; the running app was left untouched.' >&2
    exit 1
  fi
  # 每个 release 目录都是新的，.env 每次重写
  printf 'TRUST_PROXY=1\n' > .env
  if (( ${#room_env[@]} )); then room_env+=(--env-file .env); fi
  sudo docker compose -p coup-online -f compose.yaml -f compose.edge.yaml "${room_env[@]}" up -d --no-build app
else
  # 删去 Domain：app 退出 edge 网络，edge 上 coup 的域名返回 502，同一台服务器的其他站点不受影响
  sudo docker compose -p coup-online -f compose.yaml "${room_env[@]}" up -d --no-build app
fi

for ((attempt = 1; attempt <= 30; attempt++)); do
  if curl -fsS --max-time 2 http://127.0.0.1:8787/healthz 2>/dev/null | grep -qx ok; then
    printf '%s\n' "$revision" > "$root/current"
    echo "Server health check passed for $revision."
    exit 0
  fi
  sleep 2
done

echo "Health check failed for $revision." >&2
if [[ -f $root/current ]]; then
  echo "Last healthy revision: $(cat "$root/current")" >&2
fi
sudo docker compose -p coup-online -f compose.yaml logs --tail=100 app >&2
# ponytail: Releases remain on disk for manual redeploy; add pruning if disk usage grows.
exit 1
