#!/bin/sh
set -eu
image=${1:-jilian-geo:local}
check_geo_container() {
  demo="$1"
  id=$(docker run --rm -d --network none --read-only --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 -e ENABLE_DEMO="$demo" "$image")
  trap 'docker stop -t 10 "$id" >/dev/null 2>&1 || true' EXIT INT TERM
  docker exec -i "$id" node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
const base='http://127.0.0.1:3000'
const demo=process.env.ENABLE_DEMO==='true'
assert.notEqual(process.getuid(),0)
for(let i=0;i<200;i++){
 if(await fetch(base+'/api/ready').then(r=>r.ok,()=>false))break
 await delay(300)
}
const get=(path,cookie='')=>fetch(base+path,{headers:{cookie}})
assert.equal((await (await get('/api/health')).json()).ok,true)
assert.equal((await (await get('/api/ready')).json()).ok,true)
for(const route of ['/','/login','/quick','/sales','/entitlements','/control']){
 const page=await fetch(base+route,{redirect:'manual'})
 assert.equal(page.status,200,route)
 assert.match(page.headers.get('content-type')||'',/^text\/html/i)
 const html=await page.text()
 assert.match(html,/基连互动/)
 assert.match(html,/src="\/assets\/[^"]+\.js"/)
}
assert.equal((await (await get('/api/session')).json()).demoEnabled,demo)
const resp=await fetch(base+'/api/demo',{method:'POST',headers:{'Content-Type':'application/json','x-geo-request':'1'},body:JSON.stringify({role:'customer'})})
assert.equal(resp.status,demo?200:404)
if(demo){
 const cookie=resp.headers.get('set-cookie').split(';')[0]
 const {projects}=await (await get('/api/session',cookie)).json()
 const path='/api/projects/'+projects[0].id
 const {summary,round}=await (await get(path,cookie)).json()
 assert.equal(summary.FOUND,68)
 assert.equal(summary.valid,580)
 const pdf=await get(path+'/export/'+round.id+'/pdf',cookie)
 assert.equal(pdf.status,200)
 assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF')
 console.log('独立演示库、客户登录、统计、中文 PDF 通过')
}else console.log('正式模式、空会话、演示关闭通过')
NODE
  docker logs "$id"
  docker stop -t 10 "$id" >/dev/null
  trap - EXIT INT TERM
}
check_geo_container false
check_geo_container true
