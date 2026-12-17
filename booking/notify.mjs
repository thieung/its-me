import {vn} from "./store.mjs"
import {createHmac} from "node:crypto"
const label={
  waiting:"Yêu cầu mới hoặc đã cập nhật", proposed:"Đã đề xuất giờ", pending:"Khách đã chốt giờ, đang chờ chuyển khoản",
  paid:"Đã đối soát đủ phí, cần tạo lịch và Meet",confirmed:"Đã xác nhận lịch",expired:"Đã hết thời gian giữ chỗ",
  declined:"Đã từ chối",review:"Cần kiểm tra giao dịch, không xác nhận tự động"
}
export async function flush(s,cfg,deliver=fetch,now=Date.now()){
  const event=s.transaction(()=>{
    const row=s.one("SELECT * FROM events WHERE sent IS NULL AND nextTry<=? ORDER BY seq LIMIT 1",now)
    if(row)s.run("UPDATE events SET attempts=attempts+1,nextTry=? WHERE seq=?",now+60000,row.seq)
    return row
  })
  if(!event)return
  const b=s.get(event.booking)
  if(event.version<b.version&&event.kind!=="review"&&event.kind!=="paid"){
    s.run("UPDATE events SET sent=? WHERE seq=?",now,event.seq);return
  }
  const content=[cfg.mode==="live"?"Tư vấn 1-1":"THỬ NGHIỆM · Không thu tiền",label[event.kind], "Mã "+b.id,
    b.slot?"Giờ VN "+vn(b.slot).replace("T"," "):"Ngày khách rảnh "+(b.form.dates.join(", ")||"linh hoạt"),
    event.kind==="waiting"?"Nhắn Tiểu Lịch kiểm tra lịch với mã trên.":"",
    "Mở riêng để xem và xử lý",s.link(b,"owner")].filter(Boolean).join("\n")
  const body=JSON.stringify(cfg.telegram?
    {chat_id:String(cfg.chat),text:content,link_preview_options:{is_disabled:true},protect_content:true}:
    {channel_name:"tieu-lich-telegram",chat_id:String(cfg.chat),content})
  const time=Math.floor(now/1000)
  const auth=cfg.telegram?{}:cfg.notifyId?{
    "X-Webhook-Id":cfg.notifyId,
    "X-GoClaw-Signature":"t="+time+",v1="+createHmac("sha256",cfg.notifyKey).update(time+"."+body).digest("hex")
  }:{Authorization:"Bearer "+cfg.notifyKey}
  try{
    const endpoint=cfg.telegram?"https://api.telegram.org/bot"+cfg.telegram+"/sendMessage":cfg.notifyUrl
    const r=await deliver(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{"Content-Type":"application/json",...auth,"Idempotency-Key":"booking-"+b.id+"-"+event.seq},body})
    const reply=await r.json()
    if(!r.ok||(cfg.telegram?reply.ok!==true||String(reply.result?.chat?.id)!==String(cfg.chat):reply.status!=="sent"))throw Error("delivery")
    s.run("UPDATE events SET sent=? WHERE seq=?",Date.now(),event.seq)
  }catch{
    s.run("UPDATE events SET nextTry=? WHERE seq=?",now+Math.min(3600000,5000*2**event.attempts),event.seq)
  }
}
