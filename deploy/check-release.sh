#!/usr/bin/env bash
# 仅检查已暂停付费调用的候选环境。不启动容器，不变更数据、不外连厂商。
set -euo pipefail
set +x
cd "$(dirname "$0")/.."
python3 -I - "$@" <<'PY'
import ipaddress
import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.parse

def verify(ok, reason):
    if not ok:
        raise SystemExit(reason)

def capture(*args):
    # 展开后的 Compose 和容器信息可能含密钥，只在进程内比对。
    run = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    verify(run.returncode == 0, "读取 Docker 配置或状态失败，请由公司运维在受控终端排查")
    return run.stdout.decode().strip()

def main():
    verify(len(sys.argv) == 6, "用法 bash deploy/check-release.sh staging|production config|ready /etc/geo/环境.env https://目标域名 sha256:本机镜像ID")
    tier, action, file, origin, image_id = sys.argv[1:]
    verify(tier in ("staging", "production") and action in ("config", "ready"), "环境或模式无效")
    verify(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "请填写已验收的本机镜像 ID，而非仓库清单摘要")
    url = urllib.parse.urlsplit(origin)
    verify(url.scheme == "https" and url.hostname and not url.username and not url.password
           and origin == "https://" + url.netloc, "需提供无路径、凭据、查询或片段的 HTTPS 源地址")
    envfile = pathlib.Path(file)
    verify(envfile.is_absolute() and envfile.name == tier + ".env" and envfile.is_file()
           and not envfile.is_symlink() and envfile.stat().st_mode & 0o077 == 0,
           "需要对应环境的绝对路径私有 .env 文件，权限 600 或更严格")
    overlay = envfile.with_name(tier + ".image.yaml")
    verify(overlay.is_file() and not overlay.is_symlink() and not overlay.stat().st_mode & 0o022,
           "请提供同目录的只读镜像覆盖文件，禁止组或其他用户写入")
    for path in (envfile, overlay):
        verify(pathlib.Path.cwd() not in path.resolve().parents, "配置必须置于仓库外")
    project = "geo-" + tier
    files = ["-f", "compose.production.yaml"]
    if tier == "staging":
        files.extend(["-f", "compose.staging.yaml"])
    cmd = ["docker", "compose", "--env-file", file, "-p", project, *files, "-f", str(overlay)]
    config = json.loads(capture(*cmd, "config", "--format", "json"))
    # 覆盖文件只能选择测试过的镜像。拒绝其额外注入启动命令、挂载、权限或环境变量。
    baseline = json.loads(capture(*cmd[:-2], "config", "--format", "json"))
    selected = config["services"]["geo"].get("image")
    verify(selected, "请提供已核准的镜像")
    baseline["services"]["geo"]["image"] = selected
    verify(baseline == config, "镜像覆盖文件只能选择镜像，不得修改其他部署项")
    verify(config["name"] == project and set(config["services"]) == {"geo"}, "工程或服务范围不符")
    geo = config["services"]["geo"]
    env = geo["environment"]
    exact = dict(NODE_ENV="production", DATA_DIR="/data", ENABLE_DEMO="false", SECURE_COOKIE="true",
                 PUBLIC_ORIGIN=origin, GEO_REQUIRE_ENTITLEMENTS="true", PAUSE_PAID="true")
    if tier == "staging":
        exact["GEO_STAGE"] = "staging"
    else:
        verify(not env.get("GEO_STAGE"), "生产混入预发布配置")
    off = ("ALLOW_DETECTION","ALLOW_QUICK_DETECTION","ALLOW_GENERATION","ALLOW_RESEARCH",
           "DOUBAO_ENABLED","QWEN_ENABLED","YUANBAO_ENABLED","DEEPSEEK_ENABLED","ALLOW_FEISHU_NOTIFY")
    verify(all(env.get(k)==v for k,v in exact.items()), "域名、安全开关、暂停状态或环境隔离不符")
    verify(all(env.get(k,"false")=="false" for k in off), "请先关闭外部调用及通知")
    verify(not any(v for k,v in env.items() if k.endswith("_API_KEY") or k.startswith("FEISHU_WEBHOOK")),
           "无外发验收不得注入模型或通知凭据")
    for key in ("GEO_LEAD_KEY","GEO_LEAD_PREVIOUS_KEY"):
        verify(not env.get(key) or re.fullmatch(r"[0-9A-Fa-f]{64}",env[key]), "咨询保护密钥格式不符")
    proxies = env.get("GEO_TRUST_PROXY","")
    if proxies:
        for address in proxies.split(","):
            proxy = ipaddress.ip_network(address.strip(),strict=False)
            verify(proxy.prefixlen == proxy.max_prefixlen, "此同机部署只接受已核准的单地址代理")
    verify(geo.get("read_only") and not geo.get("privileged") and not geo.get("network_mode")
           and "ALL" in geo.get("cap_drop",[]) and any(v in ("no-new-privileges:true","no-new-privileges=true")
           for v in geo.get("security_opt",[])),
           "容器进程防护不符")
    volume = "stage-db" if tier == "staging" else "geo-live"
    mounts = geo["volumes"]
    volname = project + "_" + volume
    verify(len(mounts)==1 and mounts[0]["type"]=="volume" and mounts[0]["source"]==volume
           and mounts[0]["target"]=="/data" and config["volumes"][volume]["name"]==volname,
           "检查数据卷是否独立。请勿尝试对现有业务卷执行覆盖初始化")
    ports = geo["ports"]
    verify(len(ports)==1 and ports[0]["host_ip"]=="127.0.0.1" and int(ports[0]["target"])==3000,
           "仅允许回环地址映射到容器 3000 端口")
    port = str(ports[0]["published"])
    verify(port == ("3031" if tier=="staging" else "3030"), "端口与本交付示例不符")
    image = json.loads(capture("docker","image","inspect",geo["image"]))[0]
    verify(image["Id"]==image_id and image["Config"]["User"]=="node","本机镜像 ID 或镜像用户不符")
    revision = os.environ.get("GEO_EXPECTED_REVISION")
    if tier == "staging" or revision is not None:
        verify(re.fullmatch(r"[0-9a-f]{40}", revision or ""), "请设置审批单的 GEO_EXPECTED_REVISION 完整代码提交号")
        labels = image["Config"].get("Labels") or {}
        verify(labels.get("org.opencontainers.image.revision") == revision, "镜像来源提交与审批记录不符")
        print("核对镜像来源通过", revision)
    if action == "ready":
        cid = capture(*cmd, "ps", "-q", "geo")
        verify(re.fullmatch(r"[0-9a-f]{12,64}",cid), "应有且仅有一个运行中实例")
        actual = json.loads(capture("docker","inspect","--type","container",cid))[0]
        verify(actual["Image"]==image_id and actual["Config"]["User"]=="node","运行实例的制品或用户不符")
        runtime = dict(s.split("=",1) for s in actual["Config"]["Env"] if "=" in s)
        verify(all(runtime.get(k)==v for k,v in env.items()),"运行环境与待验配置不一致")
        verify(not any(v for k,v in runtime.items() if k.endswith("_API_KEY") or k.startswith("FEISHU_WEBHOOK")),
               "运行实例不应携带外发凭据")
        host = actual["HostConfig"]
        verify(host["ReadonlyRootfs"] and not host["Privileged"] and not host.get("CapAdd")
               and not host.get("Devices") and "ALL" in (host.get("CapDrop") or [])
               and any(item in ("no-new-privileges", "no-new-privileges:true", "no-new-privileges=true")
                       for item in host.get("SecurityOpt") or ()),
               "实例的根文件系统或权限异常")
        verify(all(actual["Config"].get(key) == image["Config"].get(key)
                   for key in ("Cmd", "Entrypoint")), "运行实例替换了启动命令")
        verify(any(v.get("Name")==volname and v["Destination"]=="/data" and v["RW"]
                   for v in actual["Mounts"]),"运行实例的数据卷不正确")
        verify(actual["NetworkSettings"]["Ports"].get("3000/tcp")==[{"HostIp":"127.0.0.1","HostPort":port}],
               "运行实例监听范围不正确")
        capture("docker","exec",cid,"node","scripts/check-health.mjs")
    print("已通过所选检查。仍须核对 TLS、代理实际来源、备份恢复、权限及业务流程。")
    if not proxies:
        print("未声明可信代理。请从不同来源复核限流是否共享同一地址。")
    if not env.get("GEO_LEAD_KEY"):
        print("咨询入口未启用。既有密文也需要相应密钥方可读取。")
try:
    main()
except Exception:
    sys.exit("配置或检查环境不符合要求。未输出环境变量、容器详情或错误原文。")
PY
