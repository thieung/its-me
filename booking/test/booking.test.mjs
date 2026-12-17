import test from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {randomBytes,createHmac} from "node:crypto"
import {config,build} from "../server.mjs"
import {qrUrl} from "../store.mjs"
import {flush} from "../notify.mjs"

const customer={name:"Minh",contact:"minh@example.com",stuck:"Test",dates:["2027-01-04"],tools:["Codex"]}
const next=()=>randomBytes(32).toString("hex")
const proposal={day:"2027-01-04",time:"20:00",amount:4900000,version:1,checked:true}
async function fixture(t,fetchQR,env={}){
 const dir=mkdtempSync(join(tmpdir(),"thieu-test-"))
 const cfg=config({...env,BOOKING_DATA:dir})
 if(fetchQR)Object.assign(cfg,{mode:"live",secret:next()})
 let now=Date.parse("2027-01-01T11:00:00+07:00")
 const {s,server}=build(cfg,()=>now,fetchQR)
 await new Promise(r=>server.listen(0,"127.0.0.1",r))
 t.after(async()=>{await new Promise(r=>server.close(r));s.db.close();rmSync(dir,{recursive:true})})
 const url="http://127.0.0.1:"+server.address().port
 async function req(path,data,token,headers={}){
  const r=await fetch(url+path,{method:data?"POST":"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(token||""),...headers},body:data&&(typeof data==="string"?data:JSON.stringify(data))})
  return {...await r.json(),http:r.status}
 }
 const create=(data=customer,key=next())=>req("/api/bookings",data,null,{"Idempotency-Key":key})
 const owner=(b,action="",data)=>req("/api/owner/"+b.id+action,data,s.token(b.id,"owner"))
 const client=(b,action="",data)=>req("/api/customer/"+b.id+action,data,b.token)
 const pay=(b,patch={},options={})=>{
  const raw=JSON.stringify({id:10,gateway:"TestBank",accountNumber:"0000000000",transactionDate:"2027-01-01 11:00:00",content:"CK "+b.payment.ref,code:null,transferAmount:b.amount,transferType:"in",...patch},null,2)
  const stamp=String(now/1000+(options.offset||0))
  const sig="sha256="+createHmac("sha256",s.secret).update(stamp+"."+raw).digest("hex")
  return req("/api/sepay/webhook",raw+(options.tamper?" ":""),null,options.unsigned?{}:{"x-sepay-timestamp":stamp,"x-sepay-signature":sig})
 }
 async function pending(){
   const b=await create()
   assert.equal((await owner(b,"/propose",proposal)).state,"proposed")
   return {...await client(b,"/accept",{version:2}),token:b.token}
 }
 return {url,req,owner,client,create,pay,pending,s,cfg,advance:ms=>now+=ms,now}
}
test("Site icons load from the same origin with the expected formats and caching",async t=>{
 const {url}=await fixture(t)
 const page=await fetch(url)
 assert.match(page.headers.get("content-security-policy"),/img-src 'self'/)
 assert.equal(page.headers.get("cache-control"),"no-store")
 const html=await page.text()
 for(const [name,mime] of [["favicon.svg","image/svg+xml"],["favicon.ico","image/x-icon"],["favicon.png","image/png"],["apple-touch-icon.png","image/png"]]){
   assert.ok(html.includes('href="'+name+'?v=1"'))
   const res=await fetch(url+"/"+name+"?v=1")
   assert.equal(res.status,200)
   assert.equal(res.headers.get("content-type"),mime)
   assert.equal(res.headers.get("cache-control"),"public, max-age=86400")
   const bytes=Buffer.from(await res.arrayBuffer())
   assert.ok(bytes.length>100)
   const head=await fetch(url+"/"+name,{method:"HEAD"})
   assert.equal(head.status,200)
   assert.equal(Number(head.headers.get("content-length")),bytes.length)
   assert.equal((await head.arrayBuffer()).byteLength,0)
 }
})
test("The homepage serves the booking client without preview controls or simulated payment",async t=>{
 const {url}=await fixture(t)
 const html=await (await fetch(url)).text()
 assert.match(html,/data-booking-mode="local"/)
 assert.match(html,/id="copy-access"/)
 assert.match(html,/id="save-qr"/)
 assert.match(html,/data-problem=/)
 assert.doesNotMatch(html,/noindex|preview-mode|demo-paid|DEMO-07|sampleQR|Bản xem thử|Gửi yêu cầu thử/)
})
test("The index and legacy URLs serve the same booking page as the root",async t=>{
 const {url}=await fixture(t)
 const home=await (await fetch(url)).text()
 for(const path of ["/index.html","/Thieu-1-1.html"]){
   const response=await fetch(url+path,{redirect:"manual"})
   assert.equal(response.status,200)
   assert.ok((await response.text())===home)
 }
})
test("QR download uses the booking invoice and rechecks the hold after fetching the PNG",async t=>{
 const png=Buffer.from("89504e470d0a1a0a00000000","hex")
 let calls=0
 const {url,pending,advance,client}=await fixture(t,async (target,options)=>{
   assert.equal(target,b.payment.qr)
   assert.equal(options.redirect,"error")
   calls++
   if(calls===2)return new Response("unavailable",{status:503})
   if(calls===3)advance(31*60000)
   return new Response(png,{headers:{"Content-Type":"image/png"}})
 })
 const b=await pending()
 const get=()=>fetch(url+"/api/customer/"+b.id+"/qr",{headers:{Authorization:"Bearer "+b.token}})
 const image=await get()
 assert.equal(image.status,200)
 assert.equal(image.headers.get("content-type"),"image/png")
 assert.equal(image.headers.get("cache-control"),"no-store")
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),png)
 assert.equal((await get()).status,502)
 assert.equal((await get()).status,409)
 assert.equal((await get()).status,409)
 assert.equal((await client(b)).state,"expired")
 assert.equal(calls,3)
})
const ocb=()=>({
 BOOKING_MODE:"live",BOOKING_ORIGIN:"https://example.org",SEPAY_BANK:"OCB",
 SEPAY_ACCOUNT:"001234567",SEPAY_VA:"SEPTEST1234",SEPAY_BENEFICIARY:"Test",
 SEPAY_WEBHOOK_SECRET:next(),DEWEE_MESSAGE_URL:"http://127.0.0.1:18792/v1/webhooks/message",
 DEWEE_MESSAGE_SECRET:next(),TIEU_LICH_CHAT_ID:"123"
})
test("OCB live cannot silently use the primary account as its payment destination",()=>{
 const env=ocb()
 for(const va of [undefined,"","  ",env.SEPAY_ACCOUNT,"VA&other=2"]){
   assert.throws(()=>config({...env,SEPAY_VA:va}),/virtual account|SEPAY_VA/)
 }
 assert.equal(config({...env,SEPAY_VA:" septest1234 "}).bank.va,env.SEPAY_VA)
})
test("OCB QR and copy field use only the VA; matching signed primary + VA settles once",async t=>{
 const env=ocb()
 const {create,owner,client,pay,s}=await fixture(t,undefined,env)
 const b=await create({...customer,code:"INTERNAL"})
 assert.equal((await owner(b,"/propose",{...proposal,amount:10000})).state,"proposed")
 const invoice=await client(b,"/accept",{version:2})
 assert.equal(invoice.payment.account,env.SEPAY_VA)
 assert.ok(!JSON.stringify(invoice.payment).includes(env.SEPAY_ACCOUNT))
 const ref=invoice.payment.ref
 assert.deepEqual(Object.fromEntries(new URL(invoice.payment.qr).searchParams),
   {acc:env.SEPAY_VA,bank:"OCB",amount:"10000",des:ref})
 const event={gateway:"OCB",accountNumber:env.SEPAY_ACCOUNT,subAccount:env.SEPAY_VA,code:ref}
 await pay(invoice,{...event,id:81,accountNumber:env.SEPAY_VA})
 await pay(invoice,{...event,id:82,gateway:"OtherBank"})
 assert.equal((await client(b)).state,"pending")
 assert.equal((await pay(invoice,event,{tamper:true})).http,401)
 assert.equal((await client(b)).state,"pending")
 for(let i=0;i<2;i++)assert.equal((await pay(invoice,event)).http,200)
 assert.equal((await client(b)).state,"paid")
 assert.equal(s.one("SELECT count(*) n FROM events WHERE kind='paid'").n,1)
})
test("OCB never auto-confirms a missing or mismatched VA, wrong amount, or late receipt",async t=>{
 for(const patch of [{subAccount:undefined},{subAccount:null},{subAccount:""},{subAccount:"SEPOther"},{transferAmount:1},{late:true}]){
   const env=ocb()
   const {pending,pay,client,owner,advance,s}=await fixture(t,undefined,env)
   const b=await pending()
   if(patch.late)advance(31*60000)
   await pay(b,{gateway:"OCB",accountNumber:env.SEPAY_ACCOUNT,subAccount:env.SEPAY_VA,code:b.payment.ref,...patch})
   assert.equal((await client(b)).state,patch.late?"expired":"review")
   assert.equal((await owner(b)).receipts[0].result,"review")
   assert.equal(s.one("SELECT count(*) n FROM events WHERE kind='paid'").n,0)
 }
})
test("Validation, retry and separated roles",async t=>{
 const {create,req,owner,client}=await fixture(t)
 const key=next(), b=await create(customer,key)
 assert.equal(b.http,201);assert.equal((await create(customer,key)).id,b.id)
 assert.equal((await create({...customer,name:"Other"},key)).http,409)
 for(const bad of [{contact:"foo"},{dates:["2027-02-31"]},{name:" "},{dates:["2026-12-10"]},{tools:{"bad":true}}])
  assert.equal((await create({...customer,...bad})).http,400)
 assert.equal((await req("/api/owner/"+b.id,null,b.token)).http,403)
 assert.equal((await req("/api/customer/"+b.id,null,next())).http,403)
 assert.equal((await client(b,"/accept",{version:1})).http,409)
 assert.equal((await client(b,"/propose",proposal)).http,409)
 assert.equal((await owner(b,"/propose",{...proposal,amount:1})).http,400)
 assert.equal((await client(b)).payment,undefined)
})
test("Approval, discounts, exact version and conflicting holds",async t=>{
 const {create,owner,client}=await fixture(t)
 const a=await create({...customer,code:"TEST"}), b=await create()
 for(const data of [{time:"19:00"},{time:"21:01"},{day:"2027-01-02",time:"13:00"},{checked:false}])
  assert.equal((await owner(a,"/propose",{...proposal,...data})).http,400)
 const [one,two]=await Promise.all([owner(a,"/propose",{...proposal,amount:3000000}),owner(b,"/propose",{...proposal,time:"20:30"})])
 assert.deepEqual([one.http,two.http].sort(),[200,409])
 const winner=one.http===200?a:b
 assert.equal((await client(winner,"/accept",{version:1})).http,409)
 assert.equal((await client(winner,"/accept",{version:2,amount:1})).amount,winner===a?3000000:4900000)
 assert.equal((await client(winner,"/change",{version:3,form:customer})).http,409)
 const c=await create()
 assert.equal((await owner(c,"/propose",{...proposal,day:"2027-01-02",time:"13:30",openWeekend:true})).http,200)
})
test("Raw HMAC, correct bank, exact amount, transaction dedupe and Meet gate",async t=>{
 const {pending,pay,client,owner,s}=await fixture(t)
 const b=await pending()
 assert.match(b.payment.ref,/^TL\d{12}$/);assert.equal(b.payment.qr,null)
 const meet="https://meet.google.com/abc-defg-hij"
 assert.equal((await owner(b,"/confirm",{version:3,checked:true,meet})).http,409)
 for(const bad of [{unsigned:true},{tamper:true},{offset:-301},{offset:301}])assert.equal((await pay(b,{},bad)).http,401)
 let id=14
 for(const bad of [{accountNumber:"123"},{gateway:"Other"},{transferType:"out"},{content:"no code"},{content:b.payment.ref+"1"},{content:b.payment.ref+" TL999999999999"}]){
   assert.equal((await pay(b,{id:id++,...bad})).success,true)
   assert.equal((await client(b)).state,"pending")
 }
 const results=await Promise.all([pay(b),pay(b)])
 assert(results.every(r=>r.http===200&&r.success));assert.equal((await client(b)).state,"paid")
 assert.equal(s.one("select count(*) n from events where kind='paid'").n,1)
 assert.equal((await owner(b,"/confirm",{version:4,checked:true,meet:"https://example.com"})).http,400)
 assert.equal((await owner(b,"/confirm",{version:4,checked:true,meet})).http,200)
 await pay(b,{id:88})
 const c=await client(b);assert.equal(c.state,"confirmed");assert.equal(c.meet,meet)
 assert.equal(c.payment,undefined);assert.equal(c.receipts,undefined)
})
test("SePay dashboard preview requires a valid signature and cannot settle a real booking",async t=>{
 const {pending,pay,client,s}=await fixture(t)
 const b=await pending()
 assert.equal((await pay(b,{id:0},{unsigned:true})).http,401)
 assert.deepEqual(await pay(b,{id:0}),{http:200,success:true,processed:false})
 assert.equal((await client(b)).state,"pending")
 assert.equal(s.one("SELECT count(*) n FROM receipts").n,0)
 assert.equal((await pay(b,{id:-1})).http,400)
 assert.equal((await pay(b,{id:141})).http,200)
 assert.equal((await client(b)).state,"paid")
})
test("A modernEngineer receipt cannot settle a booking, even with both codes in the memo",async t=>{
 const {pending,pay,client,owner}=await fixture(t)
 const b=await pending()
 await pay(b,{id:51,content:"CK ME12345678",code:"ME12345678"})
 assert.equal((await client(b)).state,"pending")
 await pay(b,{id:52,content:b.payment.ref+" ckme12345678",code:b.payment.ref})
 assert.equal((await client(b)).state,"review")
 assert.equal((await owner(b)).receipts[0].result,"review")
})
test("Mismatch, expiry and rebooking never settle the wrong payment",async t=>{
 const {pending,pay,client,owner,advance}=await fixture(t)
 const b=await pending()
 await pay(b,{transferAmount:b.amount-1});assert.equal((await client(b)).state,"review")
 const x=await owner(b);assert.equal(x.receipts[0].result,"review")
 advance(31*60000)
 assert.equal((await client(b)).state,"review")
})
test("Late payment is flagged and cannot revive released holds",async t=>{
 const {pending,pay,client,create,owner,advance}=await fixture(t)
 const b=await pending();advance(31*60000);await pay(b)
 assert.equal((await client(b)).state,"expired")
 assert.equal((await owner(b)).receipts[0].result,"review")
 assert.equal((await owner(await create(),"/propose",proposal)).state,"proposed")
})
test("GWS channel notifications use a durable retry and redact form text",async t=>{
 const {create,s,cfg,now}=await fixture(t)
 const b=await create()
 const send={...cfg,chat:"123",notifyKey:"dummy",notifyUrl:"https://example.com/v1/webhooks/message"}
 let first
 await flush(s,send,async(url,p)=>{first=p;throw Error("offline")},now)
 assert.equal(s.one("select sent from events").sent,null)
 const msg=JSON.parse(first.body);assert.equal(msg.channel_name,"tieu-lich-telegram")
 assert(!msg.content.includes(customer.contact));assert(msg.content.includes(s.link(b,"owner")))
 await flush(s,send,async(url,p)=>{assert.equal(p.headers["Idempotency-Key"],first.headers["Idempotency-Key"]);return Response.json({status:"sent"})},now+6000)
 assert(s.one("select sent from events").sent)
})
test("QR binds amount, account, bank and unique memo; live refuses incomplete configuration",()=>{
 const qr=new URL(qrUrl({account:"00123",bank:"Bank"} ,4900000,"TL123456789012"))
 assert.deepEqual(Object.fromEntries(qr.searchParams),{acc:"00123",bank:"Bank",amount:"4900000",des:"TL123456789012"})
 assert.equal(qr.origin,"https://vietqr.app")
 assert.throws(()=>config({BOOKING_MODE:"live"}))
})
test("Expired memo cannot settle a replacement slot, old transfer remains visible for review",async t=>{
 const {pending,pay,client,owner,advance}=await fixture(t)
 const first=await pending()
 advance(31*60000)
 const expired=await client(first)
 const offer=await owner(first,"/propose",{...proposal,version:expired.version,time:"21:00"})
 const second=await client(first,"/accept",{version:offer.version})
 assert.notEqual(first.payment.ref,second.payment.ref)
 await pay(first,{transactionDate:"2027-01-01 11:31:00"})
 assert.equal((await client(first)).state,"pending")
 assert.equal((await owner(first)).receipts[0].result,"review")
 await pay(second,{id:11,transactionDate:"2027-01-01 11:31:00"})
 assert.equal((await client(first)).state,"paid")
})
test("Resuming a signed payment after a restart does not issue a second receipt",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"booking-db-"))
 const cfg=config({BOOKING_DATA:dir})
 const createDb=()=>build(cfg,()=>Date.parse("2027-01-01T11:00:00+07:00")).s
 let s=createDb()
 t.after(()=>{s.db.close();rmSync(dir,{recursive:true})})
 const a=s.create(customer,next()),key=s.token(a.id,"customer")
 s.act(a.id,"owner","propose",proposal)
 const b=s.act(a.id,"customer","accept",{version:2})
 const event={id:201,gateway:"TestBank",accountNumber:"0000000000",transactionDate:"2027-01-01 11:00:00",content:b.ref,transferType:"in",transferAmount:b.amount}
 assert.equal(s.transaction(()=>s.receive(event)),"paid")
 s.db.close()
 s=createDb()
 assert.equal(s.token(a.id,"customer"),key)
 assert.equal(s.get(a.id).state,"paid")
 assert.equal(s.transaction(()=>s.receive(event)),"duplicate")
})
test("Telegram direct notification is private and only acknowledges the paired chat",async t=>{
 const {create,s,cfg,now}=await fixture(t)
 const b=await create()
 const settings={...cfg,telegram:"dummy",chat:"123"}
 let payload
 await flush(s,settings,async(url,p)=>{
  payload=JSON.parse(p.body)
  return Response.json({ok:true,result:{chat:{id:456}}})
 },now)
 assert.equal(s.one("select sent from events").sent,null)
 assert.equal(payload.chat_id,"123")
 assert.equal(payload.link_preview_options.is_disabled,true)
 assert.equal(payload.protect_content,true)
 assert(payload.text.includes(s.link(b,"owner")))
 assert(!payload.text.includes(customer.contact))
 await flush(s,settings,async()=>Response.json({ok:true,result:{chat:{id:123}}}),now+6000)
 assert(s.one("select sent from events").sent)
})
