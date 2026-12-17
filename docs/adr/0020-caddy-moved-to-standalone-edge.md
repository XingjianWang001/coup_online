# Caddy 移出 coup，成为独立的 edge 项目

[ADR 0010](0010-coup-caddy-as-shared-server-edge.md) 的升级条件已经满足：服务器要新增 `cocrank.davidxjwang.com`，这是第三个站点（条件 a），而且它有自己的 Nginx 容器（条件 c）。因此按 [#26](https://github.com/XingjianWang001/coup_online/issues/26) 把 Caddy、80/443、证书卷和全部站点路由移到独立的 edge 仓库，对应 compose 项目 `edge`。本仓库只保留 `app`。

## 决策

- 本仓库不再定义 Caddy。公网发布时在 `compose.yaml` 上叠加 `compose.edge.yaml`，让 `app` 加入 edge 创建的外部网络 `edge-coup`，网络别名为 `coup-app`。edge 的 `sites/coup.caddy` 把 `coup.davidxjwang.com` 和 `coup.surwhy.com` 反代到 `coup-app:8787`。网络、端口、转发头和健康检查的约定写在 edge 仓库的 `docs/edge-integration-contract.md`。
- 每个上游单独一张网络（`edge-coup`、`edge-cocrank`），而不是 #26 设想的一张共享网络。这样 Caddy 能到达所有上游，上游之间互相不通。
- 部署配置里的 `Domain` 现在只决定两件事：`app` 是否接入 `edge-coup`，以及发布后检查哪些域名。域名路由改在 edge 仓库里维护。去掉 `Domain` 重新部署后，只有 coup 的域名返回 502，其他站点照常，ADR 0010 所说的联动（条件 b）随之消失。coup 的部署、`down` 和 `down -v` 都不会停止或删除 edge 的容器、网络和证书卷。
- 证书迁移采用复制：把旧卷 `coup-online_caddy_data` 复制到 `edge_caddy_data` 并逐文件校验，不让 edge 直接挂载旧卷。这样两个 Caddy 永远不会共用一份证书存储，旧卷原样留作回滚点，coup 项目也不再持有 edge 的数据。
- `~/.edge/sites` 和 `~/.edge/www` 的约定由 edge 原样接管，挂载路径不变，只用于个人主页的过渡期。新站点（cocrank）不再往这两个目录放片段或文件。

**Consequences**：拆分之后，coup 的任何公网部署都要求服务器上已经有 `edge-coup` 网络；网络不存在时，部署会在替换容器之前停下。如果要回滚到拆分前的版本，必须使用那个版本自带的部署脚本，步骤见 edge 仓库的回滚 Runbook。
