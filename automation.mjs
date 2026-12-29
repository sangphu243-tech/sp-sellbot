import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
let rendering=false
export async function video(p){
 if(rendering)throw Error('busy')
 const dir=mkdtempSync(join(tmpdir(),'sp-'))
 rendering=true
 try{
 const wrap=t=>t.normalize().replace(/\s+/g,' ').match(/.{1,21}(?:\s|$)|.{1,21}/gu).join('\n')
 const labels=['SP SellBot   /   02',wrap(p.name),wrap(p.details.slice(0,94)+(p.details.length>94?'…':'')),p.price.toLocaleString('vi-VN')+' đ','Giá tham khảo • Xem tại sàn','Tiếp thị liên kết']
 const fx=['drawbox=y=96:x=60:w=100:h=9:c=0xC8F77E:t=fill']
 labels.forEach((t,i)=>{
 writeFileSync(join(dir,i+'.txt'),t)
 const start=[0,0,5,10,10,0][i],end=[15,5,10,15,15,15][i]
 fx.push("drawtext=font='DejaVu Sans':textfile="+i+".txt:expansion=none:fontsize="+[29,40,36,46,29,25][i]+":fontcolor="+(i%2?'white':'0xC8F77E')+":line_spacing=14:x=60:y='"+[145,430,420,490,590,1110][i]+"+40*exp(-3*(t-"+start+"))':enable='gte(t,"+start+")*lt(t,"+end+")'")
 })
 await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i','color=c=0x103E36:s=720x1280:r=24:d=15','-vf',fx.join(','),'-c:v','libx264','-preset','veryfast','-threads','2','-pix_fmt','yuv420p','out.mp4'],{cwd:dir,timeout:90000})
 return readFileSync(join(dir,'out.mp4'))
 }finally{rendering=false;rmSync(dir,{recursive:true,force:true})}
}
export function setup(db,sql,env){
 const cols=sql('pragma table_info(products)').all()
 for(const [k,v] of [['rate','real default 0'],['channel',"text default 'Khác'"]])if(!cols.some(c=>c.name===k))db.exec('alter table products add column '+k+' '+v)
 db.exec("create table if not exists jobs(id integer primary key autoincrement,pid integer,caption text,due integer,state text,channel text)")
 const hook=env.SP_WEBHOOK
 if(hook&&!hook.startsWith('https://'))throw Error('SP_WEBHOOK requires HTTPS')
 db.exec("update jobs set state='review' where state='sending'")
 async function tick(){
 const jobs=sql("select j.*,p.url,p.name from jobs j join products p on j.pid=p.id where p.active=1 and state='scheduled' and due<=? order by due limit 10").all(Date.now())
 for(const job of jobs){
 if(!sql("update jobs set state=? where id=? and state='scheduled'").run(hook?'sending':'ready',job.id).changes||!hook)continue
 let state='review'
 try{let r=await fetch(hook,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Idempotency-Key':'sp-'+job.id,...(env.SP_TOKEN?{Authorization:'Bearer '+env.SP_TOKEN}:{})},body:JSON.stringify({...job,state:'approved'}),signal:AbortSignal.timeout(12000)})
 if(r.ok)state='sent'}catch{}
 sql('update jobs set state=? where id=?').run(state,job.id)
 }}
 setInterval(()=>tick().catch(console.error),15000).unref()
 return {tick,hook:!!hook}
}
