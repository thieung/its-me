#!/usr/bin/python3 -I
"""Forward the new SePay HMAC configuration to the private VPS credential store."""

import json
import subprocess
import sys

try:
    config = json.load(sys.stdin)
    assert set(config) == {
        "SEPAY_BANK",
        "SEPAY_ACCOUNT",
        "SEPAY_BENEFICIARY",
        "SEPAY_WEBHOOK_SECRET",
    }
    assert config["SEPAY_BANK"] in {"MBBank", "OCB"}
    assert (
        config["SEPAY_ACCOUNT"].isdigit() and len(config["SEPAY_WEBHOOK_SECRET"]) >= 16
    )
except (AttributeError, TypeError, ValueError, AssertionError):
    raise SystemExit("Invalid payment profile")
p = subprocess.run(
    [
        "/usr/bin/ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=10",
        "booking-vps",
        "python3 /opt/thieu-booking/booking/deploy/install_sepay.py",
    ],
    input=json.dumps(config).encode(),
    capture_output=True,
    timeout=40,
)
print(
    "SePay configuration encrypted"
    if p.returncode == 0
    else "SePay configuration not installed"
)
sys.exit(p.returncode)
