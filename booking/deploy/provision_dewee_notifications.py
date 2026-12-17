"""Run once on the Dewee VPS. Pipe the dedicated channel secret to systemd-creds."""

import json
import os
import subprocess as sp
from pathlib import Path
from uuid import UUID

dest = Path("/etc/credstore.encrypted/thieu-booking-notifications")
if dest.exists():
    raise SystemExit("Already provisioned")
dewee = ["docker", "exec", "-i", "dewee-dewee-1"]
cli = dewee + ["dewee", "--tenant", "master"]
agent = str(UUID(os.environ["DEWEE_AGENT_ID"]))
channel = str(UUID(os.environ["DEWEE_CHANNEL_ID"]))
tenant = str(UUID(os.environ["DEWEE_TENANT_ID"]))
channels = json.loads(sp.check_output(cli + ["channels", "list", "--json"]))
if not any(
    x["id"] == channel
    and x["agent_id"] == agent
    and x["name"] == "tieu-lich-telegram"
    and x["enabled"]
    for x in channels
):
    raise SystemExit("Channel mismatch")
pairs = json.loads(sp.check_output(cli + ["pairing", "list"]))["paired"]
targets = [
    r["chat_id"]
    for r in pairs
    if r["channel"] == "tieu-lich-telegram" and str(r["chat_id"]).isdigit()
]
if len(targets) != 1:
    raise SystemExit("Need exactly one paired private chat")
script = """
const endpoint="http://127.0.0.1:18790/v1/webhooks"
const headers={Authorization:"Bearer "+process.env.GOCLAW_GATEWAY_TOKEN,"X-GoClaw-User-Id":"system","X-GoClaw-Tenant-Id":"__TENANT__","Content-Type":"application/json"}
const list=await fetch(endpoint,{headers})
if(!list.ok||(await list.json()).some(w=>w.name==="thieu-booking"&&!w.revoked))process.exit(2)
const r=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify({kind:"message",name:"thieu-booking",channel_id:"__CHANNEL__",require_hmac:true,rate_limit_per_min:25})})
if(r.status!==201){console.error("Dewee setup HTTP",r.status);process.exit(3)}
const data=await r.json()
if(!data.secret||!data.id||!data.require_hmac||data.channel_id!=="__CHANNEL__")process.exit(4)
process.stdout.write(JSON.stringify({DEWEE_MESSAGE_ID:data.id,DEWEE_MESSAGE_SECRET:data.secret}))
"""
script = script.replace("__CHANNEL__", channel).replace("__TENANT__", tenant)
result = sp.check_output(
    dewee + ["node", "--input-type=module", "-"], input=script.encode()
)
conf = json.loads(result)
conf.update(
    TIEU_LICH_CHAT_ID=str(targets[0]),
    DEWEE_MESSAGE_URL="http://127.0.0.1:18792/v1/webhooks/message",
)
sp.run(
    ["systemd-creds", "encrypt", "--name=notifications", "-", str(dest)],
    input=json.dumps(conf).encode(),
    check=True,
)
print("Created encrypted webhook for the paired private chat")
