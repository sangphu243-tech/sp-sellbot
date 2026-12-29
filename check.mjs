import {spawn} from 'node:child_process'
import {rmSync} from 'node:fs'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
const DB=randomUUID()+'.db',ADMIN_KEY=randomUUID(),PORT=18929
let child
async function start(){
 child=spawn(process.execPath,['server.mjs'],{env:{...process.env,DB,PORT,ADMIN_KEY,HOST:'127.0.0.1',MODEL:'',SP_WEBHOOK:''}})
 await once(child.stdout,'data')
}
async function post(path,obj={},code=200,k=ADMIN_KEY){
 let r=await fetch('http://127.0.0.1:'+PORT+'/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+k},body:JSON.stringify(obj)})
 assert.equal(r.status,code);return r.json()
}
async function stop(){child.kill();await once(child,'exit')}
try{
 await start()
 await post('manage',{},401,'abc')
 assert.equal((await post('ask',{q:'chuột dưới 150k'})).picks.length,1)
 const p={name:'Tai nghe',price:200000,details:'nghe nhạc',url:'https://example.org/?ref=test'}
 await post('add',{...p,url:'javascript:alert()'},400)
 await post('add',p)
 assert.equal((await post('ask',{q:'tai nghe dưới 200k'})).picks.length,0)
 assert.equal((await post('go',{id:1})).url,p.url)
 const b={id:1,ref:'abc',amount:500}
 await post('earn',b);await post('earn',b,400)
 await stop();await start()
 const a=await post('manage')
 for(const route of ['/','/admin','/app.webmanifest'])assert.match(await (await fetch('http://127.0.0.1:'+PORT+route)).text(),/SP SellBot/)
 await post('offer',{id:1,price:230000,rate:101},400)
 const draft=await post('draft',{id:1})
 assert.match(draft.caption,/Tai nghe/)
 const j={id:1,due:Date.now()+60000,caption:draft.caption}
 assert.equal((await post('schedule',j)).jobs[0].state,'scheduled')
 assert.equal((await post('offer',{id:1,price:230000,rate:12})).jobs[0].state,'cancelled')
 assert.equal((await post('schedule',{...j,due:Date.now()})).jobs[1].state,'ready')
 assert.equal((await post('done',{id:2})).jobs[1].state,'manual')
 await post('schedule',j)
 assert.equal((await post('toggle',{id:1})).jobs.filter(j=>j.state==='scheduled').length,0)
 await post('toggle',{id:1})
 assert.equal(a.rows[0].clicks,1);assert.equal(a.ledger[0].amount,500)
 await post('toggle',{id:1});await post('go',{id:1},404)
 console.log('PASS')
}finally{if(child.exitCode===null&&!child.signalCode)await stop();rmSync(DB,{force:true})}
