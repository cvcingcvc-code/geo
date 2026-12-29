#!/usr/bin/env bash
# 只在隔离构建机准备候选镜像。禁止在生产主机上构建、启动或替换服务。
set -euo pipefail
set +x
[[ $# -eq 1 && "$1" =~ ^[0-9a-f]{40}$ ]] || {
  echo "用法 bash deploy/upgrade.sh <审核通过的完整提交号>" >&2
  exit 2
}
cd "$(dirname "$0")/.."
commit="$1"
[[ "$(git rev-parse HEAD)" == "$commit" ]] || { echo "当前提交与批准版本不符" >&2; exit 1; }
[[ -z "$(git status --porcelain --untracked-files=normal)" ]] || { echo "请使用干净的独立检出" >&2; exit 1; }
# 构建可访问经批准的镜像与软件源，合成验证仅使用无网络临时容器。
tag="jilian-geo:candidate-$commit-$(date -u +%Y%m%dT%H%M%SZ)"
if docker image inspect "$tag" >/dev/null 2>&1; then
  echo "候选标签已存在，请稍后再试" >&2
  exit 1
fi
git archive --format=tar "$commit" | docker build --label "org.opencontainers.image.revision=$commit" -t "$tag" -
sh scripts/check-container.sh "$tag"
id="$(docker image inspect --format '{{.Id}}' "$tag")"
printf '候选版本 %s\n镜像 %s\n本机镜像 ID %s\n' "$commit" "$tag" "$id"
echo "仅已完成隔离容器检查。请核对分支回归、制品来源和镜像摘要，交由公司人员在独立预发布环境验证。"
echo "此脚本未推送镜像、连接业务卷、迁移业务库、修改代理或切换流量。"
