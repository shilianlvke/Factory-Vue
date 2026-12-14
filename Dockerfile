# syntax=docker/dockerfile:1

# ============================================================
#  All-in-one image: static frontend + Node game server (WebSocket)
#  Build: docker build -t factorio-vue-ts .
#  Run:   docker run -p 25122:25122 -p 127.0.0.1:25123:25123 -v ./data:/app/data factorio-vue-ts
#
#  安全默认值：
#  - 运行阶段不再安装 pnpm / node_modules（ws / fflate / nodemailer / maxmind 已打入 server-dist）；
#  - 容器以非 root 用户 node 运行；
#  - 默认不内置示例插件，前端构建同样关闭内置插件，保持客户端/服务端内容一致；
#  - 需要模组时请签名后挂载 ./mods 并配置 FACTORY_PLUGIN_TRUST_KEYS + ALLOWLIST。
# ============================================================

# ---------- build stage ----------
# 允许部署脚本通过 --base-image / --china 替换基础镜像。
# 注意：ARG 必须声明在第一个 FROM 之前，才能用于 FROM 指令。
ARG BASE_IMAGE=node:22-alpine
FROM ${BASE_IMAGE} AS build
WORKDIR /app

# NPM_REGISTRY can be overridden: https://registry.npmmirror.com
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm config set registry "$NPM_REGISTRY" \
 && npm install -g pnpm@10.13.1 \
 && pnpm config set registry "$NPM_REGISTRY"

COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,target=/root/.pnpm-store \
    pnpm config set store-dir /root/.pnpm-store \
 && pnpm install --frozen-lockfile

COPY . .
# 容器版本默认不加载内置示例插件，避免服务端 strict 内容策略下与客户端内容不一致
ARG VITE_DISABLE_BUILTIN_PLUGIN=1
ENV VITE_DISABLE_BUILTIN_PLUGIN=$VITE_DISABLE_BUILTIN_PLUGIN
RUN pnpm run build \
 && pnpm run build:node-server

# ---------- runtime stage ----------
FROM ${BASE_IMAGE} AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=25122 \
    ADMIN_PORT=25123 \
    ADMIN_HOST=0.0.0.0 \
    STATIC_DIR=/app/docs \
    DATA_DIR=/app/data \
    CONTENT_DIR=/app/mods

# 运行阶段只保留构建产物；ws / fflate / nodemailer / maxmind 已在 build 阶段打包进 server-dist/main.js
COPY --from=build --chown=node:node /app/server-dist ./server-dist
COPY --from=build --chown=node:node /app/docs ./docs

# 空模组目录 + 可写数据目录，全部归属非 root 用户 node
RUN mkdir -p /app/mods /app/data /app/data/players /app/data/backups \
 && chown -R node:node /app/mods /app/data

USER node

VOLUME ["/app/data"]

EXPOSE 25122 25123

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:25122/health || exit 1

CMD ["node", "server-dist/main.js"]
