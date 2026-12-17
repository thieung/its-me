// Read-only Dewee stdio MCP server. No user-provided text, money controls or booking links.
import http from "node:http"
import readline from "node:readline"
import {fileURLToPath} from "node:url"
const socketPath=process.env.BOOKING_SOCKET||fileURLToPath(new URL("./agenda.sock",import.meta.url))
const tool={name:"agenda",description:"Lịch tư vấn 1-1 của Thiệu. Lấy các mã đang chờ, ngày rảnh và giờ đã giữ, theo giờ Việt Nam. Không có thông tin liên hệ hoặc quyền ghi.",inputSchema:{type:"object",properties:{},additionalProperties:false}}
const read=()=>new Promise((resolve,reject)=>{
  const r=http.get({socketPath,path:"/agenda",timeout:4000},res=>{
    let text=""
    res.on("data",chunk=>text+=chunk)
    res.on("end",()=>{try{if(res.statusCode!==200)throw Error();resolve(JSON.parse(text))}catch{reject(Error())}})
  })
  r.on("error",reject);r.on("timeout",()=>r.destroy(Error()))
})
const date=n=>new Date(n+25200000).toISOString().slice(0,16)+"+07:00"
async function serve(line){
 let q
 try{q=JSON.parse(line)}catch{return}
 if(q.id===undefined)return
 const out={jsonrpc:"2.0",id:q.id}
 switch(q.method){
 case "initialize":
   out.result={protocolVersion:q.params?.protocolVersion||"2024-11-05",capabilities:{tools:{}},serverInfo:{name:"tieu-lich-booking",version:"1.0.0"}};break
 case "ping":out.result={};break
 case "tools/list":out.result={tools:[tool]};break
 case "tools/call":
   if(q.params?.name!==tool.name){out.error={code:-32602,message:"Unknown tool"};break}
   try{
     const {mode,truncated,items}=await read()
     const agenda=items.map(({id,state,dates,slot,until})=>({id,state,dates,start:slot?date(slot):null,end:slot?date(slot+3600000):null,expires:until?date(until):null}))
     out.result={content:[{type:"text",text:JSON.stringify({mode,truncated,agenda})}]}
   }catch{out.result={isError:true,content:[{type:"text",text:"Không tra được lịch giữ chỗ. Không được suy diễn giờ trống."}]}}
   break
 default:out.error={code:-32601,message:"Unknown method"}
 }
 process.stdout.write(JSON.stringify(out)+"\n")
}
for await(const line of readline.createInterface({input:process.stdin}))await serve(line)
