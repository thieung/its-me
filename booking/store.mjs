import {DatabaseSync} from "node:sqlite"
import {randomBytes, randomInt, createHash, createHmac, timingSafeEqual} from "node:crypto"

export const FEE = 4900000
export const MINUTE = 60000
export const vn = t => new Date(t + 420 * MINUTE).toISOString().slice(0,16)
const mac = (key, text) => createHmac("sha256",key).update(text).digest("base64url")
const digest = value => createHash("sha256").update(value).digest("hex")
const equal = (a,b) => Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b))
export function requireThat(ok, message, status=400) {
  if (!ok) throw Object.assign(new Error(message), {status})
}
const validDay = day => typeof day==="string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)
const text = (x, max, required=false) => {
  const v=x??""
  requireThat(typeof v==="string" && v.length<=max && !/[\x00-\x08\x0B-\x1F\x7F]/.test(v.replaceAll("\r\n","\n")) && (!required || v.trim()), "Kiểm tra thông tin và độ dài các trường.")
  return v.trim()
}
function intake(data, now) {
  const d={name:text(data.name,100,true),contact:text(data.contact,254,true),stuck:text(data.stuck,3000,true)}
  requireThat(/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(d.contact) || /^(?:https?:\/\/)?(?:(?:m|www)\.)?(?:facebook\.com|fb\.com)\/[^\s/?#][^\s]*$/i.test(d.contact),"Cần email hoặc link Facebook.")
  for (const k of ["role","time","level","toolOther","code"]) d[k]=text(data[k],k==="code"?64:300)
  const dates=data.dates??[], tools=data.tools??[]
  requireThat(Array.isArray(dates)&&dates.length<=60&&dates.every(day=>validDay(day)&&day>=vn(now).slice(0,10)), "Chọn tối đa 60 ngày từ hôm nay.")
  requireThat(Array.isArray(tools)&&tools.length<=12,"Kiểm tra công cụ đã chọn.")
  d.dates=[...new Set(dates)].sort()
  d.tools=[...new Set(tools.map(v=>text(v,100,true)))]
  return d
}
export function verifySePay(raw,headers,secret,now) {
  const stamp=headers["x-sepay-timestamp"],sig=headers["x-sepay-signature"]
  requireThat(secret && /^\d{10}$/.test(stamp) && Math.abs(now/1000-Number(stamp))<=300 &&
    typeof sig==="string" && equal(sig,"sha256="+createHmac("sha256",secret).update(stamp+".").update(raw).digest("hex")),
    "Chữ ký không hợp lệ.",401)
}
// SePay sends the primary account in accountNumber and the payment destination in subAccount.
const destination=bank=>bank.va||bank.account
export function qrUrl(bank,amount,ref) {
  const q=new URLSearchParams({acc:destination(bank),bank:bank.bank,amount:String(amount),des:ref})
  return "https://vietqr.app/img?"+q
}
export function openStore(path, cfg, clock=Date.now) {
  const db=new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings(
      id TEXT PRIMARY KEY, requestKey TEXT UNIQUE, fingerprint TEXT NOT NULL, form TEXT NOT NULL,
      state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, amount INTEGER NOT NULL,
      slot INTEGER, until INTEGER, ref TEXT UNIQUE, accepted INTEGER, meet TEXT, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS slots ON bookings(slot,state);
    CREATE TABLE IF NOT EXISTS invoices(
      ref TEXT PRIMARY KEY, booking TEXT NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL);
    INSERT OR IGNORE INTO invoices SELECT ref,id,amount FROM bookings WHERE ref IS NOT NULL;
    CREATE TABLE IF NOT EXISTS receipts(
      tx TEXT PRIMARY KEY, ref TEXT, amount INTEGER, result TEXT NOT NULL, received INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events(
      seq INTEGER PRIMARY KEY, booking TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL,
      created INTEGER NOT NULL, nextTry INTEGER NOT NULL, attempts INTEGER DEFAULT 0, sent INTEGER);
  `)
  const run=(sql,...a)=>db.prepare(sql).run(...a)
  const one=(sql,...a)=>db.prepare(sql).get(...a)
  const all=(sql,...a)=>db.prepare(sql).all(...a)
  const secretFor=key=>{
    run("INSERT OR IGNORE INTO settings VALUES(?,?)",key,randomBytes(32).toString("hex"))
    return one("SELECT value FROM settings WHERE key=?",key).value
  }
  const key=secretFor("links")
  const secret=cfg.mode==="local"?secretFor("local-webhook"):cfg.secret
  const binding=digest(JSON.stringify([cfg.mode,cfg.bank.bank,cfg.bank.account]))
  run("INSERT OR IGNORE INTO settings VALUES('binding',?)",binding)
  if(one("SELECT value FROM settings WHERE key='binding'").value!==binding) throw Error("Use a separate DB for each bank and mode")
  const token=(id,role)=>mac(key,role+":"+id)
  function check(id,role,supplied){
    requireThat(typeof supplied==="string" && equal(token(id,role),supplied),"Liên kết không hợp lệ.",403)
  }
  function transaction(op) {
    db.exec("BEGIN IMMEDIATE")
    try{const result=op(); db.exec("COMMIT");return result}
    catch(e){db.exec("ROLLBACK");throw e}
  }
  function get(id) {
    const row=one("SELECT * FROM bookings WHERE id=?",id)
    requireThat(row,"Không tìm thấy yêu cầu.",404)
    return {...row,form:JSON.parse(row.form)}
  }
  function notify(b,kind){
    run("INSERT INTO events(booking,version,kind,created,nextTry) VALUES(?,?,?,?,?)",b.id,b.version,kind,clock(),clock())
  }
  function update(b, changes, kind) {
    const keys=Object.keys(changes)
    run("UPDATE bookings SET "+keys.map(k=>k+"=?").join(",")+",version=version+1 WHERE id=?",...Object.values(changes),b.id)
    const updated=get(b.id)
    notify(updated,kind||updated.state)
    return updated
  }
  function expire(){
    const now=clock()
    for(const row of all("SELECT id FROM bookings WHERE until<=? AND state IN ('proposed','pending')",now))
      update(get(row.id),{state:"expired",until:null})
  }
  function create(data,requestKey){
    requireThat(typeof requestKey==="string"&&/^[a-f0-9]{64}$/.test(requestKey),"Thiếu mã gửi yêu cầu.")
    const now=clock(),form=JSON.stringify(intake(data,now)),hash=digest(requestKey)
    const prior=one("SELECT id,fingerprint FROM bookings WHERE requestKey=?",hash)
    if(prior){
      requireThat(prior.fingerprint===digest(form),"Yêu cầu này đã được gửi.",409)
      return get(prior.id)
    }
    const id=randomBytes(8).toString("hex")
    run("INSERT INTO bookings(id,requestKey,fingerprint,form,state,amount,created) VALUES(?,?,?,?,'waiting',?,?)",id,hash,digest(form),form,FEE,now)
    const b=get(id);notify(b,"waiting");return b
  }
  function noConflict(id,slot){
    requireThat(!one("SELECT id FROM bookings WHERE id<>? AND state IN ('proposed','pending','paid','confirmed','review') AND slot>? AND slot<?",id,slot-60*MINUTE,slot+60*MINUTE),
      "Khung giờ đã có người giữ. Vui lòng chọn giờ khác.",409)
  }
  function act(id,role,action,data){
    const b=get(id),now=clock()
    requireThat(data.version===b.version,"Trạng thái vừa thay đổi. Hãy tải lại.",409)
    if(role==="owner"){
      if(action==="decline" && ["waiting","proposed"].includes(b.state))return update(b,{state:"declined",until:null})
      if(action==="propose" && ["waiting","proposed","expired"].includes(b.state)){
        const {day,time,amount}=data
        requireThat(validDay(day)&&typeof time==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time),"Ngày hoặc giờ không hợp lệ.")
        const slot=Date.parse(day+"T"+time+":00+07:00")
        const weekend=[0,6].includes(new Date(day).getUTCDay())
        requireThat(slot>now && (weekend?data.openWeekend===true&&time>="13:00"&&time<="14:00":time>="20:00"&&time<="21:00"),"Giờ ngoài khung tư vấn, đã qua hoặc cuối tuần chưa mở.")
        requireThat(data.checked===true,"Cần kiểm tra lịch trước khi duyệt.")
        requireThat(Number.isSafeInteger(amount)&&amount>0&&amount<=FEE&& (amount===FEE||b.form.code),"Phí không hợp lệ hoặc thiếu mã ưu đãi.")
        noConflict(id,slot)
        return update(b,{state:"proposed",amount,slot,until:Math.min(slot,now+cfg.offerMinutes*MINUTE),ref:null,accepted:null})
      }
      if(action==="confirm" && b.state==="paid"){
        requireThat(typeof data.meet==="string" && /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(data.meet)&&data.checked===true,"Cần xác nhận sự kiện và link Google Meet.")
        requireThat(b.slot>now,"Giờ này đã qua. Cần trao đổi lại với khách.",409)
        noConflict(id,b.slot)
        return update(b,{state:"confirmed",meet:data.meet})
      }
    }
    if(role==="customer"){
      if(action==="change" && ["waiting","proposed","expired"].includes(b.state)){
        const form=JSON.stringify(intake(data.form,now))
        return update(b,{form,state:"waiting",amount:FEE,slot:null,until:null,ref:null,accepted:null})
      }
      if(action==="accept" && b.state==="proposed"){
        noConflict(id,b.slot)
        let ref
        do{ref="TL"+String(randomInt(1e12)).padStart(12,"0")}
        while(one("SELECT 1 FROM invoices WHERE ref=?",ref))
        run("INSERT INTO invoices VALUES(?,?,?)",ref,id,b.amount)
        return update(b,{state:"pending",ref,accepted:now,until:Math.min(b.slot,now+cfg.payMinutes*MINUTE)})
      }
    }
    requireThat(false,"Thao tác không phù hợp với trạng thái hiện tại.",409)
  }
  function receive(body){
    const {id,transferType,transferAmount:amount,content,code,accountNumber,subAccount,gateway}=body
    requireThat(Number.isSafeInteger(id)&&id>0&&Number.isSafeInteger(amount)&&amount>0&&typeof content==="string"&&
      typeof gateway==="string"&&typeof accountNumber==="string"&&["in","out"].includes(transferType),"Dữ liệu giao dịch không hợp lệ.")
    const tx=String(id)
    if(one("SELECT 1 FROM receipts WHERE tx=?",tx))return "duplicate"
    const refs=[...new Set(content.toUpperCase().match(/(?<![A-Z0-9])TL[0-9]{12}(?![A-Z0-9])/g)||[])]
    const ref=refs.length===1?refs[0]:null
    const found=ref&&one("SELECT booking AS id FROM invoices WHERE ref=?",ref)
    let result="ignored"
    if(transferType==="in"&&accountNumber===cfg.bank.account&&gateway.toLowerCase()===cfg.bank.bank.toLowerCase()&&found){
      const b=get(found.id)
      const at=typeof body.transactionDate==="string"&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(body.transactionDate)
        ?Date.parse(body.transactionDate.replace(" ","T")+"+07:00"):NaN
      // modernEngineer also scans the full memo for ME orders on a shared account.
      const mixedMemo=/ME[0-9]{8}/i.test(content)
      const vaMatches=!cfg.bank.va || (typeof subAccount==="string" && subAccount.trim().toUpperCase()===cfg.bank.va)
      if(vaMatches && !mixedMemo && b.ref===ref && b.state==="pending" && amount===b.amount && (!code||code===ref) &&
         at>=Math.floor(b.accepted/1000)*1000 && at<=clock()+300000 && at<b.until){
        result="paid";update(b,{state:"paid",until:null})
      }else{
        result="review"
        if(b.ref===ref && b.state==="pending")update(b,{state:"review",until:null})
        else notify(b,"review")
      }
    }
    run("INSERT INTO receipts VALUES(?,?,?,?,?)",tx,ref,amount,result,clock())
    return result
  }
  function link(b,role){
    const path=role==="owner"?"/owner#":"/#dat-lich/"
    return cfg.origin+path+b.id+"."+token(b.id,role)
  }
  function view(b,role){
    const {id,form,state,version,slot,until,amount,meet}=b
    const result={id,form,state,version,amount,meet,until,slot:slot?vn(slot):null,mode:cfg.mode}
    if(role==="owner"){
      result.customerLink=link(b,"customer")
      result.receipts=all("SELECT r.tx,r.ref,r.amount,r.result,r.received FROM receipts r JOIN invoices i ON r.ref=i.ref WHERE i.booking=? ORDER BY r.received",id)
    }else if(state==="pending"){
      const {name,bank}=cfg.bank
      result.payment={name,bank,account:destination(cfg.bank),ref:b.ref,qr:cfg.mode==="live"?qrUrl(cfg.bank,amount,b.ref):null}
    }
    return result
  }
  return {db,one,all,run,get,transaction,create,check,token,view,act,expire,link,secret,receive}
}
