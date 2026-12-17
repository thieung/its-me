import test from "node:test"
import assert from "node:assert/strict"
import {execFile} from "node:child_process"
import {once} from "node:events"
import {randomBytes} from "node:crypto"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {mkdtempSync,rmSync} from "node:fs"
import {build,bridge,config} from "../server.mjs"
test("Tiểu Lịch MCP exposes only calendar metadata via private socket",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"tl-")),path=join(dir,"a.sock")
 const {s}=build(config({BOOKING_DATA:dir}))
 const date=new Date(Date.now()+3*86400000).toISOString().slice(0,10)
 const b=s.create({name:"Private",contact:"minh@example.com",stuck:"Do not share",dates:[date]},randomBytes(32).toString("hex"))
 const local=bridge(s,path);await once(local,"listening")
 t.after(()=>{local.close();s.db.close();rmSync(dir,{recursive:true})})
 const output=await new Promise((ok,fail)=>{
   const proc=execFile(process.execPath,["agenda.mjs"],{env:{BOOKING_SOCKET:path}},(err,out)=>err?fail(err):ok(out))
   proc.stdin.end(["initialize","tools/list","tools/call","tools/call"].map((method,id)=>JSON.stringify({jsonrpc:"2.0",method,id,params:{name:id===3?"write":"agenda"}})).join("\n")+"\n")
 })
 const replies=output.trim().split("\n").map(JSON.parse)
 assert.equal(replies[1].result.tools.length,1)
 const data=JSON.parse(replies[2].result.content[0].text)
 assert.equal(data.mode,"local")
 assert.equal(data.agenda[0].id,b.id)
 assert.deepEqual(data.agenda[0].dates,[date])
 assert(!output.includes("example.com")&&!output.includes("Do not share")&&!output.includes("Private"))
 assert.equal(replies[3].error.code,-32602)
})
