import {config} from "./server.mjs"
import {openStore,vn} from "./store.mjs"
import {join} from "node:path"
import {createHmac,randomInt} from "node:crypto"
const cfg=config()
const s=openStore(join(cfg.dir,"bookings.sqlite"),cfg)
const [cmd,id]=process.argv.slice(2)
if(cmd==="list"){
  console.table(s.all("SELECT id,state,amount,slot FROM bookings ORDER BY created DESC LIMIT 30"))
  console.table(s.all("SELECT seq,booking,kind,attempts FROM events WHERE sent IS NULL LIMIT 30"))
}else if(cmd==="owner"||cmd==="customer"){
  console.log(s.link(s.get(id),cmd))
}else if(cmd==="simulate"&&cfg.mode==="local"){
  const b=s.get(id)
  if(b.state!=="pending")throw Error("Accept a proposal first")
  const stamp=String(Math.floor(Date.now()/1000))
  const raw=JSON.stringify({id:randomInt(1e12),gateway:cfg.bank.bank,accountNumber:cfg.bank.account,transferType:"in",
    transactionDate:vn(Date.now()).replace("T"," ")+":"+new Date().toISOString().slice(17,19),content:b.ref,code:b.ref,transferAmount:b.amount})
  const signature="sha256="+createHmac("sha256",s.secret).update(stamp+"."+raw).digest("hex")
  const r=await fetch(cfg.origin+"/api/sepay/webhook",{method:"POST",headers:{"X-SePay-Timestamp":stamp,"X-SePay-Signature":signature,"Content-Type":"application/json"},body:raw})
  console.log(r.status,await r.json(),s.get(id).state)
}else throw Error("list | owner ID | customer ID | simulate ID (local only)")
s.db.close()
