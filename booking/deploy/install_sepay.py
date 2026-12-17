"""Receive bank settings and one SePay secret from an approved stdin delivery."""

import json
import subprocess
import sys
from pathlib import Path

dest = Path("/etc/credstore.encrypted/thieu-booking-sepay")
if dest.exists():
    raise SystemExit("Payment credential already exists; no changes made.")
data = json.load(sys.stdin)
fields = {"SEPAY_ACCOUNT", "SEPAY_BANK", "SEPAY_BENEFICIARY", "SEPAY_WEBHOOK_SECRET"}
if set(data) != fields or not all(
    isinstance(v, str) and v.strip() == v and v for v in data.values()
):
    raise SystemExit("Invalid payment settings")
if not data["SEPAY_ACCOUNT"].isdigit() or len(data["SEPAY_WEBHOOK_SECRET"]) < 16:
    raise SystemExit("Check bank account and secret")
subprocess.run(
    ["systemd-creds", "encrypt", "--name=sepay", "-", str(dest)],
    input=json.dumps(data).encode(),
    check=True,
)
print("Encrypted SePay settings saved. Live mode has not been switched on.")
