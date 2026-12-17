<div align="center">

<img src="public/Logo.svg" alt="Factorio Vue TS Logo" width="128" height="128" />

# Factorio Vue TS

**联机重构版 · Multiplayer Rework**

一个以 Vue 3 + TypeScript 打造的工厂经营与太空探索策略游戏

主仓库：[GitHub](https://github.com/shilianlvke/Factory-Vue) · QQ 交流群：1053031064

[![Vue 3](https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vue.js&logoColor=white)](https://vuejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC%20BY--NC%204.0-lightgrey?style=flat-square)](https://creativecommons.org/licenses/by-nc/4.0)
[![Docker: fnOS](https://img.shields.io/badge/Deploy-fnOS%20Docker-2496ED?style=flat-square&logo=docker&logoColor=white)](.codex/项目文档/运维/飞牛容器部署.md)

[简体中文](README.md)

</div>

> **内测声明**
>
> 本项目目前处于**内部测试阶段**，玩法、数值、存档格式与联机协议都可能随时调整，不保证向后兼容。
>
> 项目在技术架构与玩法设计上参考了经典工厂经营与太空策略游戏的开源实现，并经过大规模重写与扩展，并非任何项目的官方分支或官方版本。游戏内图标为项目定制素材，不含 **Factorio** 官方美术或图标文件；Factorio 名称仅用于描述玩法参考，相关商标归 **Wube Software** 所有。
>
> 本项目仅用于学习、研究和个人娱乐，**禁止任何形式的商业使用**。完整声明见 [来源、许可与法律声明](.codex/项目文档/开发指南/来源许可与法律声明.md)。

---

## 目录

- [项目简介](#项目简介)
- [核心特性](#核心特性)
- [技术栈](#技术栈)
- [快速开始](#快速开始)
- [文档导航](#文档导航)
- [项目状态](#项目状态)
- [参与贡献](#参与贡献)
- [许可](#许可)
- [致谢](#致谢)

## 项目简介

**Factorio Vue TS · 联机重构版** 是一款以工厂生产链与星际探索为核心的策略游戏，使用 Vue 3 + TypeScript 实现，由 [shilianlvke](https://github.com/shilianlvke) 维护。当前基线版本为 `v2.0.0`。

游戏提供两种运行方式：

- **单机模式**：游戏核心运行在浏览器中，存档保存在本地 IndexedDB；**首次注册必须联网创建服务器账号**，之后可离线进入单机；
- **联机模式**：Node.js WebSocket 服务端作为唯一权威状态源，支持邮箱账号、单会话、多人同服、工厂、全局异步市场、聊天与排行榜。

项目当前只维护 **Web 端 + 飞牛 fnOS Docker** 部署方式；Android、Electron、Go 服务端等旧部署形态已移除，相关代码可从 Git 历史中查阅。

## 核心特性

- **基地与工厂**：生产 / 科技 / 前线 / 前哨 / 市场 / 发射六个页签；76 个内容条目（63 种材料）、67 条配方、23 座建筑、44 项科技、10 个分类；战役任务数量以 `src/content/progression/quests/*.json` 为准；槽位分配、模块、电力、流体、配给优先级与产线模板。
- **星图与曲速**：每个发行区一个固定星系、32 位恒星系编号；局部星图从当前恒星系向外展开 5 跳最近邻网络，按曲速射程多跳规划；遗迹、残骸、贸易站、巢穴与虫洞按恒星系确定性生成。
- **长期运营**：玩家账号的 12 周目循环，发射火箭重置母星并保留有限载荷；采矿前哨、离线结算；产能 / 发射 / 最高波次 / 前哨数量排行榜。
- **联机**：账号注册、登录、会话与断线重连；服务端权威世界；全局异步市场每 60 秒撮合；公共聊天、私聊与在线状态。
- **内容包与插件**：官方内容为 `core` 内容包；支持数据型模组与 WASM 行为插件，插件在可终止 Worker 中隔离运行。
- **部署与体验**：简体中文界面、深色 / 浅色主题、响应式布局与 PWA；飞牛 fnOS Docker 一键部署与镜像导出。

## 技术栈

| 分类 | 技术 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite（Rolldown-Vite） |
| 状态与路由 | Pinia、Vue Router 4 |
| UI | Tailwind CSS v4、shadcn-vue、reka-ui、Lucide |
| 单机持久化 | IndexedDB |
| 联机服务端 | Node.js 22、WebSocket（ws） |
| 内容与插件 | JSON 内容包、Rust → WebAssembly、Web Worker / Node worker_threads |
| 部署 | Docker、飞牛 fnOS、Node 静态资源托管 |

## 快速开始

### 环境要求

- Node.js **22+**
- pnpm **10+**
- 现代浏览器（Chrome / Edge / Firefox / Safari）

### 本地开发

```bash
git clone https://github.com/shilianlvke/Factory-Vue.git
cd Factory-Vue
pnpm install
pnpm dev
```

默认开发地址：`http://localhost:25121`。

### 生产构建

```bash
pnpm build
pnpm preview
```

`pnpm build` 会先校验内容包、执行 TypeScript 类型检查，再构建前端静态资源到 `docs/`。

### 本地运行联机服务端

```bash
pnpm build
pnpm build:node-server
pnpm start:server
```

默认端口 `25122`（游戏）与 `25123`（后台管理），可通过环境变量覆盖：

```bash
PORT=8080 ADMIN_PORT=8081 STATIC_DIR=docs DATA_DIR=data pnpm start:server
```

启动后：游戏页面 `http://localhost:25122`，后台管理 `http://127.0.0.1:25123`（默认仅本机可访问），健康检查 `/health`，WebSocket `ws://localhost:25122/ws`。后台监听回环且未设置 `ADMIN_PASSWORD` 时，首次启动会生成随机后台密码并打印到控制台；Docker 首次部署（无 `data/admin.json`）由 `deploy-fnos.sh` 自动生成并输出初始密码。远程管理需显式设置 `ADMIN_HOST` 与强密码。

后台侧栏的「部署」页可查看宿主机部署代理状态，并排队执行部署、更新、启停、重启、状态、日志、清档与简单 Git 维护；分支下拉由代理从仓库实时上报，国内加速默认勾选。宿主机需常驻运行 `./deploy-fnos.sh --agent`。配置步骤与安全边界见 [飞牛 fnOS Docker 部署](.codex/项目文档/运维/飞牛容器部署.md#后台部署管理可选)。

正式服与测试服可并存：`./deploy-fnos.sh` 部署正式服（`noskyman`，25122/25123），`./deploy-fnos.sh --test` 使用独立代码目录（默认同级 `*-test`）、独立容器与存档，端口 25124/25125；两套各跑一个部署代理。详见 [飞牛 fnOS Docker 部署](.codex/项目文档/运维/飞牛容器部署.md#正式服--测试服双实例)。

> 生产环境请使用 HTTPS/WSS，并自行完成访问控制、备份与安全加固。环境要求、脚本与测试详见 [开发与测试](.codex/项目文档/开发指南/开发与测试.md)。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [项目地图](.codex/项目地图.md) | 按目录定位项目模块 |
| [文档索引](.codex/项目文档/文档索引.md) | 全部文档的分类导航、状态与维护约定 |
| [玩法概览](.codex/项目文档/开发指南/玩法概览.md) | 核心循环、基地、局部星图、曲速、周目与联机玩法 |
| [项目架构](.codex/项目文档/开发指南/项目架构.md) | 分层、单机 / 联机链路、内容与插件运行时 |
| [功能与代码地图](.codex/项目文档/开发指南/功能与代码地图.md) | 功能到入口文件的对照表与快捷键说明 |
| [开发与测试](.codex/项目文档/开发指南/开发与测试.md) | 环境要求、构建、脚本、测试与调试 |
| [联机架构](.codex/项目文档/运维/联机架构与运维.md) | 服务端权威世界、协议、可见性与持久化 |
| [账号与后台](.codex/项目文档/运维/账号与后台.md) | 邮箱账号、单会话、账号资料与落位、存档/模组管理、后台 API 与验收 |
| [飞牛 fnOS Docker 部署](.codex/项目文档/运维/飞牛容器部署.md) | 一键部署、镜像导入、环境变量与反代 |
| [内容包与插件](.codex/项目文档/模组/内容包与插件.md) | 模组分层、目录结构、构建命令与安全边界 |
| [插件 SDK](.codex/项目文档/模组/插件开发工具包.md) | ABI v1、能力、Host imports、UI 与签名 |
| [《星火》规划书](.codex/项目文档/设计/星火规划书.md) | 材料、建筑、配方、科技、战役与数值设计 |
| [配方清单](.codex/项目文档/设计/配方清单.md) | 67 条配方的输入、产出、时间与解锁条件 |
| [来源、许可与法律声明](.codex/项目文档/开发指南/来源许可与法律声明.md) | 许可证、素材来源、商标与免责声明 |

## 项目状态

项目仍在持续开发中，界面、游戏平衡、网络协议和存档结构都可能继续调整。

升级前请务必备份：

- 单机存档：浏览器本地数据；
- 联机存档：服务端 `data/world.json`（全局）+ `data/players/<id>.json`（玩家分片）；
- Docker 部署：挂载的 `./data` 目录。

材料、配方、建筑、科技与任务的当前数量以 `src/content/packs/core/*.json` 和 `src/content/progression/quests/*.json` 为准；玩法与数值设计见 [《星火》规划书](.codex/项目文档/设计/星火规划书.md)。

## 参与贡献

欢迎提交 Issue 和 Pull Request。提交前请先在本仓库 Issue 中说明问题或方案；涉及联机、安全、存档格式、内容包或插件协议的改动，请同时补充测试与文档。

- 贡献流程与代码要求：[参与贡献](.codex/项目文档/开发指南/参与贡献.md)
- 问题反馈：<https://github.com/shilianlvke/Factory-Vue/issues>
- QQ 交流群：1053031064

## 许可

本项目采用 **[Creative Commons Attribution-NonCommercial 4.0 International（CC BY-NC 4.0）](https://creativecommons.org/licenses/by-nc/4.0/)**，**禁止任何形式的商业使用**。完整条款、素材说明、商标声明与免责声明见 [来源、许可与法律声明](.codex/项目文档/开发指南/来源许可与法律声明.md)。

## 致谢

- 感谢 [Factorio](https://factorio.com) 及开发团队 **Wube Software** 在工厂建设玩法上的启发；
- 感谢社区玩家的反馈与测试；
- 感谢 Vue、Vite、Pinia、Tailwind CSS、shadcn-vue、reka-ui、Lucide、Node.js、ws 等开源项目及其贡献者。

---

<div align="center">

**Factorio Vue TS · 联机重构版**

维护：[shilianlvke](https://github.com/shilianlvke)<br>
QQ 交流群：1053031064

<sub>内测中 · 非官方项目 · 仅限非商业使用 · CC BY-NC 4.0</sub>

</div>
