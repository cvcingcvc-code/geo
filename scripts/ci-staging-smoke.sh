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
if [[ "${GEO_CI_CROSSCHECK:-}" == true ]]; then
  [[ ! -e /etc/geo && ! -L /etc/geo ]] || exit 2
  sudo install -d -m 0700 -o "$(id -u)" -g "$(id -g)" /etc/geo
  d=/etc/geo
fi
origin=https://geo-staging.example.com
printf '%s\n' "GEO_PUBLIC_ORIGIN=$origin" GEO_HTTP_PORT=3031 PAUSE_PAID=true > "$d/staging.env"
printf 'services:\n  geo:\n    image: jilian-geo:pilot\n' > "$d/staging.image.yaml"
image=$(docker image inspect --format '{{.Id}}' jilian-geo:pilot)
stack=(docker compose --env-file "$d/staging.env" -p geo-staging -f compose.production.yaml -f compose.staging.yaml -f "$d/staging.image.yaml")
check=(bash deploy/check-release.sh staging)
echo '检查隔离配置'
export GEO_EXPECTED_REVISION="${GITHUB_SHA:?}"
if GEO_EXPECTED_REVISION=0000000000000000000000000000000000000000 "${check[@]}" config "$d/staging.env" "$origin" "$image"; then
  echo '错误的镜像来源未被拦截' >&2
  exit 1
fi
"${check[@]}" config "$d/staging.env" "$origin" "$image"
mkdir "$d/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=geo-staging.example.com \
  -addext subjectAltName=DNS:geo-staging.example.com -keyout "$d/tls/privkey.pem" -out "$d/tls/fullchain.pem" 2>/dev/null
sed -e 's/geo\.example\.com/geo-staging.example.com/g' -e 's/127\.0\.0\.1:3030/127.0.0.1:3031/g' \
    -e 's/listen 80;/listen 127.0.0.1:10080;/' -e 's/listen 443 ssl;/listen 127.0.0.1:10443 ssl;/' \
    deploy/nginx-geo.conf > "$d/site.conf"
if [[ "${GEO_CI_CROSSCHECK:-}" == true ]]; then
  # 仅回环监听。暂时将文档示例的管理员来源改为回环，便于核对销售编号。
  sed -i 's|allow 192.0.2.0/24;|allow 127.0.0.1;|' "$d/site.conf"
fi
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
if [[ "${GEO_CI_CROSSCHECK:-}" == true ]]; then
  export GEO_CI_CROSSCHECK
  bash deploy/check-entrypoints.sh "$origin"
fi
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

if [[ "${GEO_CI_CROSSCHECK:-}" == true ]]; then
  echo '仅在临时主机验证独立咨询密钥、合成留资与断网恢复'
  cat >> "$d/staging.env" <<'ENV'
GEO_PUBLIC_ENTITY=合成验收企业有限公司
GEO_PRIVACY_EMAIL=privacy@example.invalid
GEO_AI_DISCLOSURE=预发布合成演练
GEO_REQUIRE_ENTITLEMENTS=true
ALLOW_DETECTION=false
ALLOW_QUICK_DETECTION=false
ALLOW_GENERATION=false
ALLOW_RESEARCH=false
DOUBAO_ENABLED=false
QWEN_ENABLED=false
YUANBAO_ENABLED=false
DEEPSEEK_ENABLED=false
ALLOW_FEISHU_NOTIFY=false
ENV
  { printf 'GEO_LEAD_KEY='; openssl rand -hex 32; } >> "$d/staging.env"
  "${check[@]}" config "$d/staging.env" "$origin" "$image"
  "${stack[@]}" up -d --force-recreate --no-build --pull never --wait --wait-timeout 180
  "${check[@]}" ready "$d/staging.env" "$origin" "$image"
  "${https[@]}" -b "$d/cookies" "$origin/api/quick" > "$d/lead-ready.json"
  python3 - "$d" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
x=json.loads((p/'lead-ready.json').read_text())
assert x['leadReady'] and not x['enabled']
(p/'lead.json').write_text(json.dumps(dict(contact='13900000003',consent=True,channel='线下')))
PY
  post=("${https[@]}" -b "$d/cookies" -H "Origin: $origin" -H 'Content-Type: application/json' -H 'X-Geo-Request: 1')
  for i in 1 2; do
    "${post[@]}" --data-binary "@$d/lead.json" "$origin/api/quick/$task/lead" > "$d/receipt$i"
  done
  "${https[@]}" -b "$d/operator" "$origin/api/sales" > "$d/board"
  python3 - "$d" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
a,b,c=[json.loads((p/f).read_text()) for f in ['receipt1','receipt2','board']]
assert a['id']==b['id'] and len(c['leads'])==1 and c['leads'][0]['id']==a['id']
assert '13900000003' not in json.dumps(c) and '139****0003' in json.dumps(c)
print('HTTPS 咨询重复提交、后台编号、电话掩码通过')
PY
  test "$(docker volume ls -q --filter name=geo-staging_stage-db)" = geo-staging_stage-db
  # 单独只读挂载源卷，备份和恢复进程在无网络容器内，明文与备份专用随机凭据只留在 tmpfs。
  docker run --rm -i --network none --read-only --cap-drop ALL --security-opt=no-new-privileges \
    --mount type=volume,src=geo-staging_stage-db,dst=/source,readonly \
    --tmpfs /work:rw,size=512m,uid=1000,gid=1000,mode=0700 --tmpfs /tmp \
    "$image" sh -eu <<'SHELL'
umask 077
mkdir /work/recovery /work/scratch /work/vault
export GEO_BACKUP_KEY_FILE=/work/backup.key GEO_BACKUP_SCRATCH=/work/scratch
node -e "require('node:fs').writeFileSync(process.env.GEO_BACKUP_KEY_FILE,require('node:crypto').randomBytes(32).toString('hex'),{mode:0o400})"
archive=/work/vault/staging.geoenc
snapshot=/work/recovery/live.sqlite
node --import tsx scripts/secure-backup.ts backup /source/live.sqlite "$archive"
sha256sum "$archive" > /work/digest
sha256sum -c /work/digest
node --import tsx scripts/secure-backup.ts restore "$archive" "$snapshot"
node --input-type=module <<'JS'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const db = new DatabaseSync('/work/recovery/live.sqlite', {readOnly:true})
const count = table => db.prepare('SELECT count(*) n FROM '+table).get().n
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
assert.equal(count('sales_leads'), 1)
assert.equal(count('users'), 1)
assert(!db.prepare('SELECT contact FROM sales_leads').get().contact.includes('13900000003'))
for (const t of ['sessions','quick_tasks','quick_visits','costs','public_costs','shares WHERE revoked IS NULL']) assert.equal(count(t), 0)
db.close()
console.log('合成卷断网加密恢复与独立复读通过，咨询密文保留，活动会话、访客任务、活动分享和费用均为零')
JS
SHELL
  "${post[@]}" --data '{}' "$origin/api/quick/$task/lead/revoke" > "$d/withdrawal"
  "${https[@]}" -b "$d/operator" "$origin/api/sales" > "$d/after"
  python3 - "$d/after" <<'PY'
import json,sys
assert not json.load(open(sys.argv[1]))['leads']
print('原卷自助撤回、独立销售会话复核通过')
PY
fi
