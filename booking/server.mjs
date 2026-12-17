import http from "node:http"
import {readFileSync, mkdirSync, chmodSync, existsSync, unlinkSync} from "node:fs"
import {join} from "node:path"
import {pathToFileURL} from "node:url"
import {openStore,verifySePay,requireThat} from "./store.mjs"
import {flush} from "./notify.mjs"

export function config(env=process.env){
  const mode=env.BOOKING_MODE||"local"
  const local=mode==="local"
  const port=Number(env.PORT||4317)
  const origin=env.BOOKING_ORIGIN||("http://127.0.0.1:"+port)
  const bank=local?{account:"0000000000",bank:"TestBank",name:"Không chuyển tiền"}:
    {account:env.SEPAY_ACCOUNT,bank:env.SEPAY_BANK,name:env.SEPAY_BENEFICIARY,va:env.SEPAY_VA?.trim().toUpperCase()}
  const dir=env.BOOKING_DATA||join(process.cwd(),"data",mode)
  const cfg={mode,port,origin,bank,dir,secret:env.SEPAY_WEBHOOK_SECRET,socket:env.BOOKING_SOCKET,
    notifyId:env.DEWEE_MESSAGE_ID,telegram:env.TIEU_LICH_TELEGRAM_BOT_TOKEN,
    offerMinutes:Number(env.OFFER_MINUTES||1440),payMinutes:Number(env.PAY_MINUTES||30),
    notifyUrl:env.DEWEE_MESSAGE_URL,notifyKey:env.DEWEE_MESSAGE_SECRET,chat:env.TIEU_LICH_CHAT_ID}
  if(!["local","test","live"].includes(mode)||new URL(origin).origin!==origin||
    ![cfg.offerMinutes,cfg.payMinutes].every(n=>Number.isSafeInteger(n)&&n>0&&n<=10080))throw Error("Check mode, origin and hold times")
  if(!local && (!origin.startsWith("https://")||!bank.name||!bank.bank||!/^\d{5,24}$/.test(bank.account)||!(cfg.secret?.length>=16)))throw Error("Set HTTPS origin, receiving bank, account, beneficiary and SePay HMAC secret")
  if(bank.va && (!/^[A-Z0-9]{5,24}$/.test(bank.va)||bank.va===bank.account))throw Error("Invalid SePay virtual account")
  if(mode==="live"&&bank.bank.toUpperCase()==="OCB"&&!bank.va)throw Error("OCB API requires SEPAY_VA")
  if(cfg.telegram && (!/^\d+$/.test(cfg.chat)||!/^\d{6,15}:[\w-]{30,60}$/.test(cfg.telegram)))throw Error("Invalid Telegram configuration")
  if(mode==="live" && ((!cfg.telegram&&(!cfg.notifyUrl||!cfg.notifyKey))||!cfg.chat||/^0+$/.test(bank.account)))throw Error("Live requires a real account and notification channel")
  if(cfg.notifyUrl && (!cfg.notifyKey||!/^\d+$/.test(cfg.chat)||!/^https:\/\/[^/]+\/v1\/webhooks\/message$/.test(cfg.notifyUrl) &&
    cfg.notifyUrl!=="http://127.0.0.1:18792/v1/webhooks/message"))throw Error("Incomplete Dewee configuration")
  return cfg
}
const types={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff",
  "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src 'self' data: https://vietqr.app; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}
function send(res,status,data){
  res.writeHead(status,{...types,"Content-Type":typeof data==="string"?"text/html; charset=utf-8":"application/json; charset=utf-8"})
  res.end(typeof data==="string"?data:JSON.stringify(data))
}
async function rawBody(req){
  const buffers=[]
  let size=0
  for await(const part of req){
    size+=part.length;requireThat(size<=32768,"Dữ liệu quá lớn.",413);buffers.push(part)
  }
  return Buffer.concat(buffers)
}
function parse(raw){
  let data
  try{data=JSON.parse(raw.toString("utf8"))}catch{}
  requireThat(data&&typeof data==="object"&&!Array.isArray(data),"Dữ liệu không hợp lệ.")
  return data
}
async function downloadQR(url,fetchQR){
  const error="Không tải được QR. Hãy thử lại hoặc dùng thông tin chuyển khoản."
  try{
    const image=await fetchQR(url,{redirect:"error",signal:AbortSignal.timeout(8000)})
    if(!image.ok||image.headers.get("content-type")?.split(";")[0]!=="image/png")throw Error()
    let size=0
    const chunks=[]
    for await(const chunk of image.body){
      size+=chunk.length
      if(size>2*1024*1024)throw Error()
      chunks.push(chunk)
    }
    const bytes=Buffer.concat(chunks)
    if(bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error()
    return bytes
  }catch{throw Object.assign(Error(error),{status:502})}
}
export function build(cfg,clock=Date.now,fetchQR=fetch){
  mkdirSync(cfg.dir,{recursive:true,mode:0o700})
  const s=openStore(join(cfg.dir,"bookings.sqlite"),cfg,clock)
  const page=readFileSync(new URL("../index.html",import.meta.url),"utf8")
    .replace('data-booking-mode="offline"','data-booking-mode="'+cfg.mode+'"')
    .replace('<span id="pay-minutes">30</span>','<span id="pay-minutes">'+cfg.payMinutes+'</span>')
  const admin=readFileSync(new URL("owner.html",import.meta.url),"utf8")
  const icons=new Map([
    ["favicon.svg","image/svg+xml"],["favicon.ico","image/x-icon"],
    ["favicon.png","image/png"],["apple-touch-icon.png","image/png"]
  ].map(([file,mime])=>["/"+file,{mime,bytes:readFileSync(new URL("../"+file,import.meta.url))}]))
  const limits=new Map()
  function limit(req,key,max){
    const bucket=key+":"+(cfg.mode==="local"?req.socket.remoteAddress:req.headers["x-real-ip"]||req.socket.remoteAddress)
    const now=clock()
    if(limits.size>10000)for(const [k,x] of limits)if(x.end<=now)limits.delete(k)
    let v=limits.get(bucket)
    if(!v||v.end<=now){v={count:0,end:now+60000};limits.set(bucket,v)}
    requireThat(++v.count<=max,"Bạn thao tác quá nhanh. Hãy thử lại sau ít phút.",429)
  }
  const server=http.createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    try{
      const {method}=req
      const url=req.url.split("?",1)[0]
      const reading=method==="GET"||method==="HEAD"
      if(reading && icons.has(url)){
        const {mime,bytes}=icons.get(url)
        res.writeHead(200,{...types,"Content-Type":mime,"Content-Length":bytes.length,"Cache-Control":"public, max-age=86400"})
        return res.end(method==="HEAD"?undefined:bytes)
      }
      if(reading && url==="/healthz")return send(res,200,{ok:true,mode:cfg.mode})
      if(reading && url==="/owner")return send(res,200,admin)
      // Keep bookmarks to the original file working, including booking fragments.
      if(reading && ["/","/index.html","/Thieu-1-1.html"].includes(url))return send(res,200,page)
      if(method==="POST" && url==="/api/sepay/webhook"){
        const raw=await rawBody(req)
        verifySePay(raw,req.headers,s.secret,clock())
        const payload=parse(raw)
        // SePay's dashboard can send a signed preview without a real transaction ID.
        // Acknowledge the connectivity check without touching bookings or receipts.
        if(payload.id===0)return send(res,200,{success:true,processed:false})
        s.transaction(()=>{s.expire();s.receive(payload)})
        return send(res,200,{success:true})
      }
      requireThat(!req.headers.origin||req.headers.origin===cfg.origin,"Nguồn gửi không hợp lệ.",403)
      if(method==="POST")requireThat(req.headers["content-type"]?.split(";")[0]==="application/json","Cần gửi JSON.",415)
      if(method==="POST"&&url==="/api/bookings"){
        limit(req,"create",10)
        const data=parse(await rawBody(req))
        const b=s.transaction(()=>s.create(data,req.headers["idempotency-key"]))
        return send(res,201,{...s.view(b,"customer"),token:s.token(b.id,"customer")})
      }
      const match=url.match(/^\/api\/(customer|owner)\/([0-9a-f]{16})(?:\/(accept|change|propose|confirm|decline|qr))?$/)
      requireThat(match,"Không tìm thấy.",404)
      const [,role,id,action]=match
      limit(req,"booking",240)
      s.check(id,role,req.headers.authorization?.match(/^Bearer ([a-zA-Z0-9_-]{43})$/)?.[1])
      if(action==="qr"){
        requireThat(method==="GET"&&role==="customer","Không tìm thấy.",404)
        limit(req,"qr",20)
        const snapshot=()=>s.transaction(()=>{s.expire();return s.get(id)})
        const b=snapshot(),qr=s.view(b,role).payment?.qr
        requireThat(qr,"Mã QR không còn hiệu lực. Hãy kiểm tra lại trạng thái.",409)
        const bytes=await downloadQR(qr,fetchQR)
        const latest=snapshot()
        requireThat(latest.version===b.version&&latest.state==="pending","Trạng thái đã thay đổi. Hãy kiểm tra lại.",409)
        res.writeHead(200,{...types,"Content-Type":"image/png","Content-Disposition":'attachment; filename="VietQR.png"'})
        return res.end(bytes)
      }
      requireThat(action?method==="POST":method==="GET","Sai phương thức.",405)
      const data=action?parse(await rawBody(req)):null
      if(data&&action==="change")requireThat(data.form&&typeof data.form==="object","Thiếu thông tin.")
      const b=s.transaction(()=>{s.expire();return action?s.act(id,role,action,data):s.get(id)})
      const result=s.view(b,role)
      if(role==="customer")result.serverTime=clock()
      return send(res,200,result)
    }catch(err){
      if(!err.status)console.error("Booking error",err.code||err.name)
      send(res,err.status||500,{success:false,message:err.status?err.message:"Chưa xử lý được. Vui lòng thử lại."})
    }
  })
  return {s,server}
}

// The bridge runs on a private Unix socket only. No customer text or approval links enter model context.
export function bridge(s,path,mode="local"){
  if(typeof path==="string" && existsSync(path))unlinkSync(path)
  const api=http.createServer((req,res)=>{
    if(req.method!=="GET"||req.url!=="/agenda")return send(res,404,{})
    const items=s.transaction(()=>{
      s.expire()
      return s.all("SELECT id,state,slot,until,form FROM bookings WHERE state IN ('waiting','proposed','pending','review','paid','confirmed') AND (slot IS NULL OR slot+3600000>?) ORDER BY created DESC LIMIT 101",Date.now())
    })
    send(res,200,{mode,truncated:items.length>100,items:items.slice(0,100).map(({form,...row})=>({...row,dates:JSON.parse(form).dates}))})
  })
  if(typeof path==="string")api.listen(path,()=>chmodSync(path,0o660))
  else api.listen(path)
  return api
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077)
  const env={...process.env}
  if(env.CREDENTIALS_DIRECTORY){
    for(const f of ["notifications","sepay"]){
      const path=join(env.CREDENTIALS_DIRECTORY,f)
      if(existsSync(path))Object.assign(env,JSON.parse(readFileSync(path,"utf8")))
    }
  }
  const cfg=config(env),{s,server}=build(cfg)
  server.listen(cfg.port,"127.0.0.1",()=>console.log("Booking",cfg.mode,cfg.origin))
  if(env.LISTEN_PID===String(process.pid)&&env.LISTEN_FDS==="1")bridge(s,{fd:3},cfg.mode)
  else if(cfg.socket)bridge(s,cfg.socket,cfg.mode)
  let active=false
  setInterval(async()=>{
    if(active)return
    active=true
    try{s.transaction(s.expire);if(cfg.notifyUrl||cfg.telegram)await flush(s,cfg)}
    catch(err){console.error("Worker",err.code||err.name)}
    finally{active=false}
  },3000).unref()
}
