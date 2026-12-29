#!/usr/bin/env bash
# GitHub 临时执行器专用。禁止在公司主机执行。无云账号、外部模型、真实证书或已有业务卷。
set -euo pipefail
set +x
echo '检查临时执行器与空卷'
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 2
[[ "$(docker context show)" == default && -z "${DOCKER_HOST:-}" && -z "${DOCKER_CONTEXT:-}" ]] || exit 2
[[ -z "$(docker ps -aq --filter label=com.docker.compose.project=geo-staging)" ]] || exit 2
[[ -z "$(docker volume ls -q --filter name=geo-staging)" ]] || exit 2
umask 077
d=$(mktemp -d)
origin=https://geo-staging.example.com
printf '%s\n' "GEO_PUBLIC_ORIGIN=$origin" GEO_HTTP_PORT=3031 PAUSE_PAID=true > "$d/staging.env"
printf 'services:\n  geo:\n    image: jilian-geo:pilot\n' > "$d/staging.image.yaml"
image=$(docker image inspect --format '{{.Id}}' jilian-geo:pilot)
stack=(docker compose --env-file "$d/staging.env" -p geo-staging -f compose.production.yaml -f compose.staging.yaml -f "$d/staging.image.yaml")
check=(bash deploy/check-release.sh staging)
echo '检查隔离配置'
"${check[@]}" config "$d/staging.env" "$origin" "$image"
mkdir "$d/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=geo-staging.example.com \
  -addext subjectAltName=DNS:geo-staging.example.com -keyout "$d/tls/privkey.pem" -out "$d/tls/fullchain.pem" 2>/dev/null
sed -e 's/geo\.example\.com/geo-staging.example.com/g' -e 's/127\.0\.0\.1:3030/127.0.0.1:3031/g' \
    -e 's/listen 80;/listen 127.0.0.1:10080;/' -e 's/listen 443 ssl;/listen 127.0.0.1:10443 ssl;/' \
    deploy/nginx-geo.conf > "$d/site.conf"
proxy=(docker run --rm --network host -v "$d/tls:/etc/geo/tls:ro" -v "$d/site.conf:/etc/nginx/conf.d/default.conf:ro" --entrypoint nginx)
echo '检查代理与临时证书'
"${proxy[@]}" nginx:stable-alpine -t
cid=''
cleanup() {
  if [[ -n "$cid" ]]; then docker stop "$cid" >/dev/null; fi
  "${stack[@]}" down --timeout 15
}
trap cleanup EXIT
echo '等待首次启动'
"${stack[@]}" up -d --no-build --pull never --wait --wait-timeout 180
"${check[@]}" ready "$d/staging.env" "$origin" "$image"
cid=$("${proxy[@]}" -d nginx:stable-alpine -g 'daemon off;')
https=(curl --silent --show-error --fail --max-time 10 --noproxy '*' --connect-to geo-staging.example.com:443:127.0.0.1:10443 --cacert "$d/tls/fullchain.pem")
"${https[@]}" --retry 6 --retry-connrefused "$origin/api/ready" > "$d/ready.json"
echo '根据预发布手册创建合成管理员并经受控 HTTPS 登录'
(
  export GEO_ADMIN_PASSWORD
  GEO_ADMIN_PASSWORD=$(openssl rand -hex 24)
  "${stack[@]}" exec -T -e GEO_ADMIN_PASSWORD geo npm run admin -- geo-stage-admin
  python3 - "$d/account.json" <<'PY'
import os,pathlib,json,sys
pathlib.Path(sys.argv[1]).write_text(json.dumps(dict(username='geo-stage-admin',password=os.environ['GEO_ADMIN_PASSWORD'])))
PY
)
"${https[@]}" -c "$d/operator" -H "Origin: $origin" -H 'Content-Type: application/json' -H 'X-Geo-Request: 1' \
  --data-binary "@$d/account.json" "$origin/api/login" > "$d/login.json"
"${https[@]}" -b "$d/operator" "$origin/api/session" > "$d/authenticated.json"
python3 - "$d" <<'PY'
import json,pathlib,sys
p=pathlib.Path(sys.argv[1])
a=json.loads((p/'authenticated.json').read_text())
assert a['user']['admin']==1 and not a['demoEnabled'] and not a['demo'] and a['protectedProfiles']
assert not a['projects'] and 'password' not in a['user']
PY
"${https[@]}" -c "$d/cookies" -D "$d/headers" "$origin/api/quick" > "$d/opening.json"
echo '核对会话保护与诊断入口状态'
grep -Eiq '^set-cookie: geo_quick=.*HttpOnly' "$d/headers"
grep -Eiq '^set-cookie: geo_quick=.*Secure' "$d/headers"
grep -Eiq '^set-cookie: geo_quick=.*SameSite=Strict' "$d/headers"
python3 - "$d" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
assert json.loads((p/'ready.json').read_text())['ok']
info=json.loads((p/'opening.json').read_text())
assert not info['enabled'] and not info['leadReady']
(p/'task.json').write_text(json.dumps(dict(company='合成云帆工业设备有限公司',industry='工业设备',consent=True,external=False,notice=info['notice'])))
PY
"${https[@]}" -b "$d/cookies" -c "$d/cookies" -H "Origin: $origin" -H 'Content-Type: application/json' -H 'X-Geo-Request: 1' \
  --data-binary "@$d/task.json" "$origin/api/quick" > "$d/saved.json"
echo '核对合成任务'
task=$(python3 -c 'import json,sys,re; x=json.load(sys.stdin); assert x["state"]=="review" and len(x["questions"])==3 and not x["answers"] and re.fullmatch("q[0-9a-f]{24}",x["id"]);print(x["id"])' < "$d/saved.json")
echo '重建应用容器并核对原任务'
"${stack[@]}" up -d --force-recreate --no-build --pull never --wait --wait-timeout 180
"${check[@]}" ready "$d/staging.env" "$origin" "$image"
"${https[@]}" -b "$d/operator" "$origin/api/session" > "$d/resumed.json"
python3 - "$d" <<'PY'
import json,pathlib,sys
p=pathlib.Path(sys.argv[1])
a,b=[json.loads((p/f).read_text()) for f in ['authenticated.json','resumed.json']]
assert a==b
PY
echo '首位管理员、正式模式、无示例企业、重建后会话均已验证'
"${https[@]}" -b "$d/cookies" "$origin/api/quick/$task" > "$d/restored.json"
python3 - "$d" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
a,b=[json.loads((p/file).read_text()) for file in ('saved.json','restored.json')]
assert all(a[key]==b[key] for key in ['id','company','state','questions','answers','created','expires'])
print('隔离运行验证通过。HTTPS、受保护的会话、三题草稿、无模型外发配置与容器重建持久化一致。')
PY
