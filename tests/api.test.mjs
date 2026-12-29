import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('..', import.meta.url))
const key = randomUUID()
let tmp, child, base, mock, mockMode='success', mockRequests=[]
const product = {name:'Tai nghe thử nghiệm',price:249000,rate:10,channel:'Shopee',details:'Nghe nhạc, học online',url:'https://example.org/?ref=test'}
async function start(extra={}){
  child=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,DB:join(tmp,'test.db'),PORT:'0',HOST:'127.0.0.1',ADMIN_KEY:key,MODEL:'',SP_WEBHOOK:'',...extra},stdio:['ignore','pipe','pipe']})
  let stderr=''
  child.stderr.on('data',c=>stderr+=c)
  base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Server startup timed out: '+stderr)),10000)
    child.once('exit',code=>{clearTimeout(timer);reject(Error('Server exited: '+code+' '+stderr))})
    child.stdout.on('data',c=>{const m=String(c).match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0])}})
  })
}
async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done}}
async function request(path,body={},auth=key,headers={}){
  const r=await fetch(base+'/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth,...headers},body:JSON.stringify(body)})
  return {status:r.status,data:await r.json()}
}
async function post(path,body={},status=200,auth=key){const r=await request(path,body,auth);assert.equal(r.status,status,JSON.stringify(r.data));return r.data}
const get=async path=>(await fetch(base+'/'+path)).json()
before(async()=>{tmp=await mkdtemp(join(tmpdir(),'sp-sellbot-test-'));await start()})
after(async()=>{await stop();if(mock){mock.closeAllConnections();await new Promise(r=>mock.close(r))}if(tmp)await rm(tmp,{recursive:true,force:true})})
test('HTTP: customer/admin HTML, manifest and icon are served',async()=>{
 for(const route of ['', 'admin','app.webmanifest','icon.svg']){const r=await fetch(base+'/'+route);assert.equal(r.status,200);assert.equal(r.headers.get('x-content-type-options'),'nosniff')}
})
test('GET unknown route returns 404',async()=>assert.equal((await fetch(base+'/not-found')).status,404))
test('HTTP method and media validation',async()=>{
 assert.equal((await fetch(base+'/ask',{method:'PUT'})).status,405)
 assert.equal((await request('ask',{q:'chuột'},key,{'Content-Type':'text/plain'})).status,415)
 assert.equal((await request('ask',{q:'chuột'},key,{'Content-Type':'application/json; charset=utf-8'})).status,200)
})
test('Demo: exactly three marked sample products',async()=>{const d=await get('products');assert.equal(d.length,3);assert.ok(d.every(x=>x.id<0))})
test('Search: Vietnamese keyword and strict budget',async()=>{const d=await post('ask',{q:'chuột dưới 150k'});assert.equal(d.picks.length,1);assert.equal(d.picks[0].price,129000);assert.equal(d.ai,false)})
test('Search: no unrelated fallback (SB-01)',async()=>{assert.deepEqual((await post('ask',{q:'máy giặt'})).picks,[])})
test('Search: budget only remains supported',async()=>{const d=await post('ask',{q:'ngân sách dưới 200 nghìn'});assert.equal(d.picks.length,2);assert.ok(d.picks.every(p=>p.price<200000))})
test('Search: exactly equal excluded from under-budget',async()=>assert.equal((await post('ask',{q:'chuột dưới 129k'})).picks.length,0))
test('Search: no affordable option',async()=>assert.deepEqual((await post('ask',{q:'tai nghe dưới 50k'})).picks,[]))
test('Search: blank, whitespace, missing and oversized input rejected (SB-02)',async()=>{for(const q of ['', '   ',null, 'a'.repeat(301)])await post('ask',{q},400);await post('ask',{},400)})
test('Malformed payloads rejected',async()=>{for(const b of [null,[],true])await post('ask',b,400);assert.equal((await fetch(base+'/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:'{bad'})).status,400)})
test('Admin: wrong key is rejected',async()=>{await post('manage',{},401,'wrong');await post('add',product,401,'wrong')})
test('Product: URL, commission and integer price validation',async()=>{for(const p of [{url:'javascript:alert(1)'},{url:'http://example.org'},{rate:101},{price:0},{price:1.5},{url:'https://user:pass@example.org'}])await post('add',{...product,...p},400)})
test('Product: add and replace demo catalog',async()=>{const d=await post('add',product);assert.equal(d.rows.length,1);assert.equal(d.rows[0].id,1);assert.equal((await get('products'))[0].name,product.name)})
test('Affiliate: real selection increments click once and returns approved URL',async()=>{const d=await post('go',{id:1});assert.equal(d.url,product.url);assert.equal((await post('manage')).rows[0].clicks,1)})
test('Admin: nonexistent product rejected (SB-03)',async()=>{for(const path of ['offer','toggle','draft','schedule','earn'])await post(path,{id:9999,price:999,rate:5},404);await post('offer',{id:'1',price:999,rate:5},400)})
test('Caption: generated template uses verified product fields',async()=>{const d=await post('draft',{id:1});assert.equal(d.ai,false);assert.match(d.caption,/Tai nghe thử nghiệm/);assert.match(d.caption,/249[.]000/);assert.match(d.caption,/#TiepThiLienKet/)})
const ffmpeg=spawnSync('ffmpeg',['-version'],{stdio:'ignore'}).status===0
const ffprobe=spawnSync('ffprobe',['-version'],{stdio:'ignore'}).status===0
test('Video: actual H.264 portrait MP4, 15 seconds',{skip:!(ffmpeg&&ffprobe),timeout:100000},async()=>{
 const r=await fetch(base+'/video',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({id:1})})
 assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'video/mp4')
 const file=join(tmp,'video.mp4');await writeFile(file,Buffer.from(await r.arrayBuffer()))
 const result=spawnSync('ffprobe',['-v','error','-show_entries','stream=width,height,codec_name:format=duration','-of','json',file],{encoding:'utf8'})
 assert.equal(result.status,0,result.stderr)
 const p=JSON.parse(result.stdout);assert.equal(p.streams[0].width,720);assert.equal(p.streams[0].height,1280);assert.equal(p.streams[0].codec_name,'h264');assert.equal(Number(p.format.duration),15)
})
test('Schedule: invalid or expired dates rejected',async()=>{for(const due of [NaN,Date.now()-120000,Date.now()+367*86400000])await post('schedule',{id:1,caption:'test',due},400)})
test('Schedule: price change cancels unposted work',async()=>{let d=await post('schedule',{id:1,caption:'draft',due:Date.now()+60000});const id=d.jobs[0].id;assert.equal(d.jobs[0].state,'scheduled');d=await post('offer',{id:1,price:259000,rate:12});assert.equal(d.jobs.find(j=>j.id===id).state,'cancelled')})
test('Schedule: due job is ready, confirm manual, reject invalid transition',async()=>{let d=await post('schedule',{id:1,caption:'draft',due:Date.now()});const id=d.jobs.find(j=>j.state==='ready').id;d=await post('done',{id});assert.equal(d.jobs.find(j=>j.id===id).state,'manual');await post('done',{id},409);await post('cancel',{id:9999},409)})
test('Commission: add, deduplicate, correct with negative adjustment',async()=>{const row={id:1,ref:'test-ref',amount:24900};await post('earn',row);await post('earn',row,400);let d=await post('earn',{...row,ref:'adjustment',amount:-100});assert.equal(d.ledger.reduce((n,r)=>n+r.amount,0),24800)})
test('Hide product cancels pending schedule and blocks redirect',async()=>{let d=await post('schedule',{id:1,caption:'draft',due:Date.now()+120000});const id=d.jobs.find(j=>j.state==='scheduled').id;d=await post('toggle',{id:1});assert.equal(d.jobs.find(j=>j.id===id).state,'cancelled');await post('go',{id:1},404);assert.ok((await get('products')).every(p=>p.id<0));await post('toggle',{id:1})})
test('DB persistence after server restart',async()=>{await stop();await start();const d=await post('manage');assert.equal(d.rows[0].clicks,1);assert.equal(d.rows[0].price,259000);assert.equal(d.ledger.length,2)})
test('Ollama integration contract using local mock (not a real model)',async()=>{
 await stop()
 mock=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;mockRequests.push(JSON.parse(raw));res.writeHead(mockMode==='success'?200:503,{'Content-Type':'application/json'});res.end(JSON.stringify({message:{content:'Phản hồi kiểm thử'}}))})
 mock.listen(0,'127.0.0.1');await once(mock,'listening')
 await start({MODEL:'test-model',OLLAMA_URL:'http://127.0.0.1:'+mock.address().port})
 let d=await post('ask',{q:'tai nghe'});assert.equal(d.ai,true);assert.equal(d.reply,'Phản hồi kiểm thử')
 d=await post('draft',{id:1});assert.equal(d.ai,true);assert.match(d.caption,/Phản hồi kiểm thử/)
 assert.equal(mockRequests.length,2);assert.equal(mockRequests[0].model,'test-model');assert.equal(mockRequests[0].stream,false)
 mockMode='error';d=await post('ask',{q:'tai nghe'});assert.equal(d.ai,false);assert.ok(d.picks.length);d=await post('draft',{id:1});assert.equal(d.ai,false)
})
