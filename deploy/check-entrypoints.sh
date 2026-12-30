#!/usr/bin/env bash
# 同一预发布主机、受信管理网络。无凭据，只读比较本机与 HTTPS 所提供的前端和匿名会话。
set -euo pipefail
set +x
python3 -I - "$@" <<'PY'
import json
import os
import re
import subprocess
import sys

def stop(reason):
    sys.exit("入口验收未通过 · " + reason)

if len(sys.argv) != 2 or not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?", sys.argv[1]):
    stop("用法 bash deploy/check-entrypoints.sh https://预发布域名")
origin = sys.argv[1]
local = "http://127.0.0.1:3031"
tls = []
if os.getenv("GEO_CI_CROSSCHECK") == "true" and os.getenv("RUNNER_ENVIRONMENT") == "github-hosted":
    if origin != "https://geo-staging.example.com":
        stop("临时执行器仅允许回环测试")
    tls = ["--connect-to", "geo-staging.example.com:443:127.0.0.1:10443",
           "--cacert", "/etc/geo/tls/fullchain.pem"]

def read(base, path, kind):
    cmd = ["curl", "-q", "-s", "--noproxy", "*", "--max-time", "10", "--max-filesize", "8388608",
           "--write-out", "\\n%{http_code} %{content_type}", "-H", "Cache-Control: no-cache"]
    r = subprocess.run([*cmd, *(tls if base == origin else []), base + path],
                       capture_output=True, stdin=subprocess.DEVNULL)
    where = ("HTTPS " if base == origin else "回环 ") + path
    if r.returncode:
        stop(where + " 连接、证书或响应失败，curl " + str(r.returncode))
    body, _, meta = r.stdout.rpartition(b"\n")
    code, _, mime = meta.partition(b" ")
    if code != b"200" or not body or not re.fullmatch(kind, mime.split(b";")[0].lower()):
        stop(where + " 检查状态或类型，HTTP " + code.decode("ascii", "replace"))
    return body

entry = read(local, "/login", b"text/html")
scripts = re.findall(rb'src="(/assets/[a-zA-Z0-9._-]+\.js)"', entry)
styles = re.findall(rb'href="(/assets/[a-zA-Z0-9._-]+\.css)"', entry)
if not scripts or not styles or "基连互动".encode() not in entry:
    stop("本机入口缺少打包资源")
for path in ["/", "/login", "/quick", "/sales", "/entitlements", "/control"]:
    if read(origin, path, b"text/html") != entry:
        stop(path + " 与本机版本不同，请核查代理上游、重写与缓存")
    print("HTTPS 200 与本机入口一致", path)
for asset in scripts + styles:
    path = asset.decode("ascii")
    kind = b"(application|text)/javascript" if path.endswith(".js") else b"text/css"
    if read(origin, path, kind) != read(local, path, kind):
        stop(path + " 资源与本机版本不同")
for base in [local, origin]:
    try:
        session = json.loads(read(base, "/api/session", b"application/json"))
    except ValueError:
        stop("会话接口未返回 JSON")
    if not isinstance(session, dict) or any(session.get(k, 1) != v or type(session.get(k)) != type(v)
            for k, v in dict(user=None, projects=[], demo=False, demoEnabled=False, protectedProfiles=True).items()):
        stop("请检查匿名会话、演示开关及权益保护")
print("入口脚本、样式、匿名会话与正式模式检查通过。仍需实测管理员登录、业务权限与手机流程。")
PY
