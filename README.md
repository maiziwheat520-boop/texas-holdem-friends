# Texas Hold'em Friends（朋友德州局 & 个人实战练习器）

一个专为**熟人开黑**与**新手实战训练**打造的轻量级网页版无限注德州扑克（No-Limit Texas Hold'em）。

## 核心特性

### 1. 朋友联机模式（单桌极简开黑）
- **零门槛进桌**：无复杂大厅和注册流程，打开网页输入**昵称 + 进桌密码**（默认 `666`）直接上桌。
- **9 人座视角自适应**：无论选择哪个空座，当前玩家视角自动旋转至屏幕正下方，手机竖屏单手操作顺手。
- **服务端权威防作弊**：洗牌、发牌与底牌隔离全部在服务端完成，未亮牌前其他玩家无法看到底牌；支持主池与多级边池结算、平分余数顺时针分配。
- **断线重连 & 房主管理**：基于 `playerToken` 刷新自动重连；支持行动倒计时托管、补码申请/审批、盲注调整、牌桌聊天与实时盈亏账单。

### 2. 个人实战练习器（单机 AI 教练）
- **先思考、后评分**：出牌前只提供客观位置信息（`UTG / MP / CO / BTN / SB / BB`），不剧透答案；点击动作后即时给出 **+EV / 失误评分、推荐动作对比、2-4 法则胜率与底池赔率依据**。
- **整手牌复盘总评**：每手牌结束后按街道汇总所有决策记录，并内置实战核心教程抽屉。
- **有限筹码淘汰 & 自动涨盲**：支持 2/6/9 人桌，AI 输光淘汰出局，随人数减少和手数推进自动涨盲。
- **拟真多性格 AI**：包含 `TAG`（紧凶）、`LAG`（松凶）、`tight`（稳健）、`calling`（娱乐）四种风格，具备翻前 Open / 3-Bet / 4-Bet、牌面结构识别、性格化诈唬与思考时间波动。

## 技术栈
- **Frontend**: React 18 + TypeScript + Vite + Tailwind CSS + Socket.IO Client
- **Backend**: Node.js + Express + Socket.IO + TypeScript
- **Engine / Shared**: `pokersolver` + 跨平台纯 TypeScript 状态机（同时运行于浏览器练习模式与 Node 服务端）
- **Tests**: Vitest

## 本地运行

```bash
npm install
npm run build
npm test
```

### 启动联机服务（单端口前后端一体）
```bash
# 默认端口 3001，默认进桌密码 666
PORT=3001 TABLE_PASSWORD=666 npm start
```
启动后访问 `http://localhost:3001`。

### 仅开发联调
```bash
# 终端 1：启动后端 (3001)
npm run dev:server

# 终端 2：启动前端 Vite (5173，已配置 /socket.io 代理至 3001)
npm run dev:client
```

## 部署

仓库 `deploy/` 目录包含 `systemd` 服务文件、[Caddyfile.snippet](deploy/Caddyfile.snippet) 及一键部署脚本 [deploy.ps1](deploy/deploy.ps1)：

```powershell
.\deploy\deploy.ps1 -Server "root@<your-server-ip>"
```

## License

[MIT](LICENSE)
