# 云服务器部署

本配置适用于一台 Ubuntu 24.04 云服务器。Node 服务同时提供网页和 Socket.IO；Docker Compose 默认仅将端口绑定到服务器的 `127.0.0.1:8787`。不需要数据库，房间及牌局在服务重启后清空。每局的牌局摘要追加到 Docker volume `coup-online_app_data` 里的 `games.jsonl`（容器内 `/app/data`），重新部署不丢；`sudo docker compose -p coup-online exec app cat /app/data/games.jsonl` 查看。

## 一键私有部署（Windows / Mac）

在仓库根目录运行：Windows PowerShell 中为 `.\deploy.cmd`，Mac 上为 `./deploy.sh`（需要 PowerShell 7：`brew install powershell`）。两者运行同一个 `scripts/deploy-private.ps1`，下文的 `-Revision`、`-AccessOnly` 等参数用法相同。首次运行输入服务器 IPv4 地址或域名、SSH 用户名（默认 `ubuntu`）和本机 PEM 文件完整路径；设置保存在 Git 忽略的 `.deploy-private.local.json`，其中只记录 PEM 的路径，PEM 文件始终留在本机。每次连接时脚本使用一份收紧权限的临时副本，结束后删除。之后每次运行相同命令即可更新。

命令从 `origin/dev` 取得最新提交，只发布该提交中的文件，不包含未提交改动；运行的却是本地的部署脚本，所以本地 `scripts/deploy-private*` 与该提交不一致时（本地分支落后或改过）直接报错，先把本地更新到 `origin/dev` 再部署（`-Revision` 回滚时不检查）；用 `git push` 经 SSH 把该提交推到服务器上的缓存仓库 `~/.coup-online/repo.git`（只传服务器还没有的对象，首次部署或该仓库被删后会传完整历史）、在 Ubuntu 24.04 上检查或安装 Docker、构建并启动应用，然后检查服务器和本机隧道两端的 `/healthz`。成功后打开 `http://127.0.0.1:18887`，保持命令窗口运行；按 `Ctrl+C` 关闭隧道；若 Windows 继续询问 `Terminate batch job (Y/N)?`，输入 `Y`。之后只想重新打开私有访问而不更新服务器时，运行 `.\deploy.cmd -AccessOnly`（Mac 为 `./deploy.sh -AccessOnly`）。隧道同时转发控制台：打开 `http://127.0.0.1:18888` 看实时房间（每 5 秒刷新，可搜索和筛选）和牌局与访问统计（默认最近 90 天，可换范围）；`/api/state` 是同样的实时状态 JSON，`tier` 为 `busy` 的房间有真人或 AI 玩家正在打牌。SSH 密钥口令或远端 `sudo` 密码如有要求，会在运行时提示，不会保存。

更新会清掉服务器内存里的所有房间。新版本构建完成、替换容器之前，脚本经 SSH 读服务器上的控制台 `http://127.0.0.1:8788/api/state`：有 `busy` 房间时列出房间码和还在打的真人数，询问是否继续，直接回车或回答其他内容即取消：脚本提示已取消、以退出码 3 结束，正在运行的容器不受影响；只有 `waiting` 房间时打印提示后继续；读不到控制台（首次部署、旧版本还没有控制台端口）或检查本身出错时打印一行说明后继续。检查之后到容器重启前的几秒里有人开局，不做处理。`-AccessOnly` 不做这项检查。构建失败不会替换正在运行的容器；如果启动或健康检查失败，命令会报错并显示日志，不会自动回滚。需要恢复时可运行 `.\deploy.cmd -Revision <上次成功的完整提交 SHA>`，上次成功的 SHA 记录在服务器的 `~/.coup-online/current`。服务器上的旧版本目录会保留；磁盘空间不足时需人工清理。本机需要 Git 和 OpenSSH 客户端，服务器需要能访问软件源和 Docker 镜像仓库。

## 制作人员名单

在仓库根目录的 `.private-credits/roster.json` 维护公开署名。顶层键是完整域名，`*` 是本地预览和其他域名的默认名单。每个域名下按游戏语言列出署名和贡献，例如：

```json
{
  "*": {
    "zh-CN": [{ "name": "示例昵称", "contribution": "校对规则" }],
    "en": [{ "name": "Example contributor", "contribution": "Proofread the rules" }]
  }
}
```

一条署名还可以带 `"space": "<B站 UID>"`（只认纯数字）。Toy 版里这个人的名字会变成去他 B站 空间的按钮；网站版不受影响，照旧只显示名字。

Git 和 Docker 构建均忽略这个目录。一键私有部署通过 SSH 单独传送名单；本地没有该文件时沿用服务器已有的名单。手动部署时把文件放在 Compose 项目同名目录中。每次打开制作人员页时，服务只返回当前域名和语言对应的条目。

## 站点设置

同一目录下的 `.private-credits/sites.json` 按完整域名记录备案号、是否在设置里开放牌面风格切换，以及这个域名上的 Toy 的 ID。它和名单走同一条私有通道，不进公开仓库；没有默认项，未列出的域名既不显示备案页脚，也不开放牌面风格（localhost 和 127.0.0.1 始终开放，便于本地开发）：

```json
{
  "coup.example.com": {
    "filing": {
      "icp": "某ICP备0000000000号-1",
      "police": { "code": "00000000000000", "label": "某公网安备00000000000000号" }
    },
    "cardStyles": true,
    "toyId": "1234567890"
  }
}
```

页面加载时向 `/api/site` 取当前域名的这一项，改文件后重新部署即生效，无需改代码。

`toyId` 只给服务器验 Toy 玩家的身份令牌用（令牌里的 `aud` 是 `toy:<Toy ID>`），只能是纯数字字符串，不会出现在 `/api/site` 里；Toy ID 用 `toy mylist` 查。没配的域名不验身份，普通房间照常能玩，控制台里不标「B站」，也不会显示 Claude 对战房。服务器要能访问平台的公钥地址 `https://api.bilibili.com/x/toy/open/identity/jwks`。

## 私有部署与验证

1. 在服务器安装 Docker Engine 和 Compose。Ubuntu 24.04 可使用系统软件源的 `docker.io` 与 `docker-compose-v2` 包：

   ```bash
   sudo apt-get update
   sudo apt-get install -y docker.io docker-compose-v2
   sudo systemctl enable --now docker
   ```

   上海服务器若拉取 Docker Hub 基础镜像超时，可按[腾讯云镜像源文档](https://cloud.tencent.com/document/product/213/8623)在 Docker 的 `/etc/docker/daemon.json` 中加入 `"registry-mirrors": ["https://mirror.ccs.tencentyun.com"]`，然后运行 `sudo systemctl restart docker`。如果该文件已有其他设置，应合并 JSON 内容，不要覆盖原配置。

2. 将仓库源码放到服务器，例如 `/home/ubuntu/coup-online`。至少需要 `packages/`、根目录的 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`Dockerfile`、`.dockerignore`、`compose.yaml` 和 `compose.edge.yaml`。不要上传 PEM 密钥或本地 `.env`。

3. 在该目录启动应用：

   ```bash
   sudo docker compose up -d --build app
   sudo docker compose ps
   curl -fsS http://127.0.0.1:8787/healthz
   ```

   健康检查应输出 `ok`。`sudo docker compose logs --tail=100 app` 可查看启动失败原因。

4. 在 Windows PowerShell 中运行 SSH 端口转发，并保持该终端打开。先将命令中的 PEM 路径和 `SERVER_IP` 换成自己的值。下面的命令只创建一个临时密钥副本，关闭 SSH 后会删除它；原 PEM 文件不会改变：

   ```powershell
   $keyCopy = Join-Path $env:TEMP ("coup-online-$([guid]::NewGuid()).pem")
   try {
     Copy-Item -LiteralPath 'C:\path\to\server.pem' -Destination $keyCopy
     icacls $keyCopy /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null
     ssh -N -i $keyCopy -o ExitOnForwardFailure=yes -L 127.0.0.1:18887:127.0.0.1:8787 ubuntu@SERVER_IP
   } finally {
     if (Test-Path -LiteralPath $keyCopy) { Remove-Item -LiteralPath $keyCopy -Force }
   }
   ```

   然后在本机浏览器打开 `http://127.0.0.1:18887`。可以开多个无痕窗口，用不同昵称建房、输入房间码加入并完成一局。此时网页端口没有对公网开放。Mac 上的密钥副本可使用 `chmod 600 /path/to/server.pem` 限制读取权限，再以同样的 `-L 18887:127.0.0.1:8787` 连接。

## 更新与排查

更新源码后，在服务器目录执行 `sudo docker compose up -d --build app`。构建成功后 Compose 会替换容器；正在进行的房间和牌局会丢失，宜先通知玩家。`sudo docker compose logs --tail=100 app` 查看日志，`sudo docker compose ps` 查看容器状态。云服务器防火墙无需为私有验证开放 8787 端口。

## 启用固定网址

取得域名并完成公开发布所需手续后，将域名的 A 记录指向服务器公网 IP，并在腾讯云轻量应用服务器的防火墙开放 TCP 80 和 443。

公网入口不在本仓库：服务器的 80/443、HTTPS 证书和所有域名路由都由独立的 edge 项目负责（[ADR 0020](adr/0020-caddy-moved-to-standalone-edge.md)），coup 只是它的一个上游。公网发布前，服务器上必须已经运行 edge，并且 edge 仓库的 `sites/coup.caddy` 中已有要发布的域名。首页底部的 ICP 与公安备案号按访问域名取自下文的 `.private-credits/sites.json`；未登记的域名（含 localhost 和 SSH 隧道）不显示页脚。新增或更换域名、备案主体时同步修改该文件后重新部署。

使用一键部署时，在 `.deploy-private.local.json` 中加入 `"Domain": "实际域名"`（例如 `"coup.davidxjwang.com"`），再运行部署命令。同一个应用可以用多个域名访问，域名之间用逗号分隔，例如 `"coup.davidxjwang.com,coup.surwhy.com"`；这些域名共用同一批房间。脚本每次发布都会在新版本目录写入 `TRUST_PROXY=1`，叠加 `compose.edge.yaml` 启动应用，使应用加入 edge 的 `edge-coup` 网络（别名 `coup-app`），最后从本机逐个检查 `https://域名/healthz`。任一域名失败时，脚本报错并指出该域名；全部成功后直接退出，不再开 SSH 隧道。如果服务器上还没有 `edge-coup` 网络，脚本会在替换容器之前停下，并提示先部署 edge。

新增域名时，依次完成以下步骤：配置 A 记录，在 edge 仓库的 `sites/coup.caddy` 中加入该域名并发布 edge，把域名加入这里的 `Domain`，最后部署 coup。删去 `Domain` 后再次部署，应用会退出 `edge-coup` 网络，恢复私有部署行为：edge 上 coup 的域名返回 502，同一台服务器上的其他站点不受影响。`.\deploy.cmd -AccessOnly` 仍可打开 SSH 隧道排查问题。

`-Revision` 只能回到拆分之后的提交，因为拆分之前的版本没有 `compose.edge.yaml`。如果要回到拆分之前，必须使用那个提交自带的部署脚本，步骤见 edge 仓库的回滚 Runbook。

手动部署时，在项目目录的 `.env` 写入 `TRUST_PROXY=1`，然后执行：

```bash
sudo docker compose -f compose.yaml -f compose.edge.yaml up -d --build app
```

edge 会为它路由的域名申请 HTTPS 证书，并代理网页与 Socket.IO；`https://实际域名/healthz` 应返回 `ok`。应用自身的 8787 端口仍然只绑定在服务器本机。

## 同一服务器上的其他站点

其他站点由 edge 项目统一接入。每个站点有自己的 Docker 网络、上游别名和健康检查路径，具体约定见 edge 仓库的 `docs/edge-integration-contract.md`。coup 的部署、`down` 和 `down -v` 不会停止或删除 edge 及其他站点的容器、网络和文件，也不会读写 `~/.edge`。

个人主页沿用 ADR 0010 的约定：自己的仓库把片段放进 `~/.edge/sites/`，把静态文件放进 `~/.edge/www/`，由 edge 以相同的挂载路径接入。修改片段后，用 `sudo docker exec edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile` 重载。迁移之前的容器名是 `coup-online-caddy-1`，仍使用这个名字的脚本需要同步改成新名字。

当前项目借用了《Coup》的名称和规则相关表达；公开发布前，应根据取得的授权回复和主管部门要求确认知识产权与备案／游戏审批条件。私有验证不等于已经满足公开发布条件。

## 可选的 Toy 版 Claude 对战房

[ADR 0024](adr/0024-toy-claude-room.md) 的入口默认关闭。游戏服使用一个实例，Toy 域名需配好 `toyId`。T3 会话和独立 API 客户端共用唯一的 Claude 座位，谁先入座谁使用，另一方不会接替。推荐只配置要用的那一项。

使用本仓库发布脚本时，在游戏服上的 `~/.coup-online/claude.env` 保存专房配置，文件仅允许部署账号读写。每行写一个 `变量名=值`，重新发布时自动读取。直接用 Compose 时可通过环境变量注入。密钥用至少 32 个字符的独立随机值，不能写入仓库、Toy 包、URL 或会话消息。不要把 Claude 账号、登录令牌或模型 API 密钥发给游戏服。

### 在 Mac 的 T3 Code 中直接玩

1. 游戏服只需设置 `CLAUDE_T3_KEY`。让 HTTPS 反向代理转发 `/claude/mcp`，保留 `Authorization` 请求头，允许长连接和流式响应。未配置、密钥错误或与 `CLAUDE_ROOM_KEY` 相同时，此地址返回 404。
2. 在 Mac 环境的 [T3 Code 工具设置](https://github.com/pingdotgg/t3code/blob/main/docs/user/tools.md)中为专用项目添加名为 `coup_toy` 的 Streamable HTTP MCP 服务器。URL 为 `https://游戏服域名/claude/mcp`，请求头名为 `Authorization`，值为 `Bearer ` 加上密钥，标为 Secret。仅给可信会话开放此工具。Mac 无需安装项目、运行终端或启动 API 客户端。
3. 在该环境新建 Claude 会话，选择 Sonnet 5.6。确认使用的是预期账号，关闭额外用量和付费回退。连接及列出工具不会开房。按需允许专房的三个工具，先在测试环境验证。仅试打一轮时可发送下面这段话。

> 只用 coup_toy 的工具作为唯一的 Claude 玩家打牌。先调用 take_seat，保管 session，读规则。首次 play 只传 session。轮到你时从 decision.options 选一项，向 play 传 session、decision.id 对应的 decision 和所选 choice 数字。等待时保持调用，不并发、不自行轮询。单次传输超时只用 session 重取局面，绝不重复上一招。遇到 new_context 立即结束，仅回复 new_context。收到停止要求时调用 leave。遇到认证失败、额度不足或重复故障时停止并告知我。不输出凭证或牌局内容。

4. 若 Mac 上的 Claude 会话支持[独立上下文的子代理](https://code.claude.com/docs/en/sub-agents)且子代理有这些 MCP 工具，需要连续轮换时将下面这段话加在上面指令**之前**，一次发送。先在本机确认工具授权、模型和会话时限。主会话只负责交接，不看牌。

> 你负责值守，不亲自入座。让一个全新、空白上下文的 Sonnet 5.6 子代理执行以下打牌指令。每次只运行一个，仅在它返回 new_context 后再启动一个新的子代理。不要恢复旧子代理，不传递任何牌局历史、结果或会话编号。若不能使用独立上下文或有其他退出原因，停止并通知我。

5. Toy 主菜单显示烧瓶、控制台显示专房在线即为入座。第三局结束、真人全部更换或牌局中断会作废旧编号。新玩家会话须重新调用 `take_seat`。没有子代理时手动开新会话。若新一局已开，须在掉线宽限内尽快接手。要停止时让当前玩家调用 `leave`，或中止会话并等待服务器判离线。

**直连的限制。** 房间只看得到 MCP 调用，无法核实模型、账户、订阅额度、额外扣费设置或客户端是否真正清空上下文。空房的 `play` 会保持等待，支持进度通知的客户端每 20 秒可收到一次进度。客户端超时、断网、休眠和人工审批都可能打断值守，重新发起调用也可能消耗额度。调用结束后 120 秒没有后续调用会隐藏入口，局中再给 90 秒掉线宽限。不能保证全天在线、额度用尽瞬间下线或零额外支出。上线前由运营者核对 [Claude Code 凭据使用限制](https://code.claude.com/docs/en/legal-and-compliance)和[支持地区](https://www.anthropic.com/legal/supported-regions)。

### 独立 API 客户端

在 Claude Console 核对[订阅附带的 API 赠额](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)。整个组织只能有可用赠额，不能有已购余额、自动充值或后付费账单。**程序不能查询组织的付款设置或分辨余额来源**，无法保证这些条件时保持关闭。不要使用 Claude Code 登录凭据。

1. **游戏服务器**只运行一个游戏服务实例，房间状态保存在进程内。给 Toy 连接的域名配置上文的 `toyId`，在 Compose 环境设置随机的 `CLAUDE_ROOM_KEY`（至少 32 个字符）。反向代理需将 `POST /claude/session` 和 `/mcp` 转发给同一实例，保留认证请求头。无需向外开放运营控制台。
2. **运行 Claude 的另一台设备**使用同一版本的仓库，安装工作区开发依赖。在客户端进程环境中设置相同的 `CLAUDE_ROOM_KEY` 和 `CLAUDE_SERVER_URL`（这台设备能访问的游戏服 HTTPS 根地址，不带 `/mcp`）。设备主动连出，无需开放入站端口。专用的 `ANTHROPIC_API_KEY` 只放在这台设备上。两种密钥都不能写入仓库、Toy 包或前端环境变量。
3. 在这台设备上完成赠额核验后，设置 `CLAUDE_GRANT_ONLY=confirmed` 和 `CLAUDE_GRANT_ONLY_UNTIL`（不晚于本期赠额到期时间的带时区 ISO 时间），从项目根目录运行 `pnpm --filter @coup/server claude`。客户端领取座位后，Toy 主菜单左上角才会出现烧瓶面板，空房不发模型请求。控制台实时房间里应有且只有一个 Claude 对战房。用实际 Toy 客户端核实授权、重连时的新令牌和观战。
4. 客户端会重连中断的游戏服务。赠额核验到期、模型请求失败或答复无法使用时停止并关闭入口，重新核验后手动启动。不要设置无条件自动重启。无预先余额探测，若共享组织提前耗尽赠额，可能直到下一次决策请求被拒才发现。正常停用时先停止独立客户端。异常失联按 MCP 在线时限和掉线宽限处理。

### 本地联调

无需真实凭据。将 `VITE_SERVER_URL` 设为 `http://localhost:41831` 后运行 `pnpm build:toy`，再用 `pnpm ui-check scripts/ui-check-claude.mjs`。默认测独立客户端，设置环境变量 `T3_DIRECT=1` 后重跑可用 MCP SDK 模拟直连会话。场景把占位地址换成临时游戏服务，模拟 Toy SDK、平台公钥及模型响应。请勿发布该测试包。

## 发布 B站 Toy 版

Toy 版（ADR 0019）是一个静态包，连的是上面部署的同一台服务器。发布前，服务器要已经部署了放行 Toy 跨域的版本（`curl -sI -H 'Origin: https://www.bilibili.com' https://<服务器域名>/api/site` 应带 `Access-Control-Allow-Origin`），账号在发布平台「创作者设置 → 能力权限」申请了「外部服务访问」（填服务器域名）。包里有音乐，还要申请「音视频上传」，申请说明要如实写曲目来源。

**构建**：`VITE_SERVER_URL=https://<服务器域名> pnpm build:toy`（PowerShell：`$env:VITE_SERVER_URL='https://<服务器域名>'; pnpm build:toy`），产物在 `packages/client/dist-toy`。平台限制整包 50MB、入口 `index.html` 1MB；两套曲目加决战曲时约 44MB，再加音频前先看大小。封面和图标在 `assets/toy/`（封面 4:3，图标 1:1 且不超过 512KB）。

**命令行**：官方 `toy` CLI 装在 `%LOCALAPPDATA%\Programs\toy\toy.exe`。安装后，已经开着的编辑器或 T3 Code 里的终端看不到新的 PATH，要重启那个程序，或者在当前终端里先跑 `$env:Path += ";$env:LOCALAPPDATA\Programs\toy"`。`toy login` 扫码登录。

**首次发布**：用命令行或网页发布台都行，可见性先选「链接访问」。

```
toy create packages/client/dist-toy --title 政变前夜 --slug court-eve --category GAME --poster assets/toy/cover.png --icon assets/toy/icon.png --theme dark --visibility link-only
```

不带 `--yes` 时，它先上传并给出预览链接，再问是否提交审核。网页发布台要上传 zip，`index.html` 要在 zip 的最外层。Windows PowerShell 5.1 的 `Compress-Archive` 用反斜杠写路径，解开后可能认不出 `assets` 文件夹。改用系统自带的 `tar`，在 `dist-toy` 里把顶层的文件和文件夹逐个列出：`tar -a -c -f ..\court-eve.zip index.html assets fonts beian-police.png`。slug 发布后不能改。

**预览页测不了三样东西**：预览地址 `/toy/preview/...` 上，SDK 把「分享」和二维码判为不支持，所以大厅里没有「分享」按钮，房间码旁边也没有二维码按钮。昵称要凭 Toy 的编号向平台请求，还没建 Toy 时请求不了，所以座位上显示系统给的「玩家NNNN」。这几项要在「链接访问」版过审后，用 `https://www.bilibili.com/toy/court-eve/index.html` 在 B站 App 里测：建房时应先弹出昵称授权窗口，大厅里「复制」旁边有「分享」，房间码旁边的二维码按钮打开的码用另一台手机的 B站 App 扫了能进这个房间。都正常后再转公开：`toy update <id> --visibility public`，这一步也要审核。

**更新**：有要告诉玩家的改动，先在 `packages/client/src/news.ts` 最前面加一条公告，日期写提交更新的当天。`toy mylist` 查 Toy 的 `id`，然后：

```
toy update <id> packages/client/dist-toy
```

同样先给预览，确认后提交审核。审核通过前线上一直是旧包，玩家不受影响。在脚本里用时加 `--yes --json`。在 CI 里用时，先用 `toy token create` 建一个只能更新这个 Toy 的部署令牌（默认 30 天有效，最长 90 天），设成环境变量 `TOY_SESSION_TOKEN`。平台限制同一个 Toy 每 10 分钟最多更新 5 次，每天最多 30 次。

服务器部署立刻生效，Toy 更新要等审核。改了 `PROTOCOL_VERSION` 的版本，从服务器上线到新 Toy 包过审之间，Toy 玩家只能看到「游戏正在更新，请稍后再来。」，进不了游戏。这种改动挑人少的时候发，部署完马上提交 Toy 更新。只改服务器、不改客户端时，不用更新 Toy。
