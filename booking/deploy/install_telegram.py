import json
import subprocess as sp
import sys
import urllib.request
from pathlib import Path

target = Path("/etc/credstore.encrypted/thieu-booking-telegram")
if target.exists():
    raise SystemExit("Existing Telegram credential")
cli = ["docker", "exec", "dewee-dewee-1", "dewee", "--tenant", "master"]
paired = json.loads(sp.check_output(cli + ["pairing", "list"]))["paired"]
chats = [
    str(x["chat_id"])
    for x in paired
    if x["channel"] == "tieu-lich-telegram" and str(x["chat_id"]).isdigit()
]
if len(chats) != 1:
    raise SystemExit("Check pairing")
token = sys.stdin.read().strip()
try:
    with urllib.request.urlopen(
        "https://api.telegram.org/bot" + token + "/getMe", timeout=10
    ) as resp:
        bot = json.load(resp)["result"]
    if bot["username"].lower() != "REPLACE_WITH_BOT_USERNAME".lower():
        raise SystemExit("Wrong bot")
except Exception:
    raise SystemExit("Could not validate bot")
settings = {"TIEU_LICH_CHAT_ID": chats[0], "TIEU_LICH_TELEGRAM_BOT_TOKEN": token}
sp.run(
    ["systemd-creds", "encrypt", "--name=notifications", "-", str(target)],
    input=json.dumps(settings).encode(),
    check=True,
)
