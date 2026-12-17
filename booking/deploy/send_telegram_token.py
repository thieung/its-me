#!/usr/bin/python3 -I
"""Only deliver the designated bot to the booking credential installer."""

import re
import subprocess
import sys

token = sys.stdin.read().strip()
if not re.fullmatch(r"[0-9]{6,15}:[A-Za-z0-9_-]{30,60}", token):
    raise SystemExit("Unexpected token format")
cmd = [
    "/usr/bin/ssh",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "booking-vps",
    "python3 /opt/thieu-booking/booking/deploy/install_telegram.py",
]
result = subprocess.run(cmd, input=token.encode(), timeout=45, capture_output=True)
print(
    "Telegram configuration delivered"
    if not result.returncode
    else "Telegram configuration failed"
)
sys.exit(result.returncode)
