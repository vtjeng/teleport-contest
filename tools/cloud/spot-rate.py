#!/usr/bin/env python3
"""Print the spot price, in US dollars an hour, of a Compute Engine machine type in each zone.

Usage: python3 tools/cloud/spot-rate.py MACHINE_TYPE ZONE [ZONE ...]

Prints one line per zone whose price the catalog has, as `<rate> <zone>`, in the order given, and
exits 1 when it has none. The cloud scripts call it to order zones by price and to price each run
for the docs/cloud.md ledger.

A predefined machine type's spot price is its vCPUs times the family's spot price per vCPU, plus
its billed memory times the family's spot price per GiB, in the zone's region. Both unit prices
come from the Cloud Billing Catalog (Compute Engine's SKUs). Reading the catalog took 7 minutes
on 2026-12-01, so the unit prices for every region are kept in .cache/spot-prices.json (ignored
by Git) and read again when that file is a day old; if that read fails, the old file is used
and the script says so on stderr. The billed
memory is the family's nominal GiB per vCPU, which can exceed what the VM reports: a
c3d-highcpu-30 reports 59 GiB and is billed for 60. Custom, sole-tenant and committed-use SKUs
are skipped.

It reads with the active gcloud configuration (the cloud scripts set
CLOUDSDK_CONFIG=$HOME/.gcp/teleport-gcloud, which acts as the teleport-replay service account),
and bills the API call to that configuration's project, which must have the Cloud Billing API
enabled.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".cache", "spot-prices.json")
MAX_AGE_SECONDS = 24 * 3600

COMPUTE = "services/6F81-5844-456A"  # Compute Engine in the Cloud Billing Catalog
# A family's vCPU and memory SKUs: "[Spot Preemptible ]<family words> [Instance ]Core|Ram running
# in <place>".
SKU = re.compile(r"^(Spot Preemptible )?(.+?) (?:Instance )?(Core|Ram)(?: running in .*)?$")
SKIP = re.compile(r"Sole Tenancy|Commitment|Custom|Extended|DWS|Premium|Licens|GPU|Reserved", re.I)
# Description words to family names, where the first word is not the family.
NAMES = {"Compute optimized": "C2", "N1 Predefined": "N1", "Memory-optimized": "M1/M2"}
# Billed GiB per vCPU by shape kind, with the families whose ratio differs.
BILLED_GIB_PER_VCPU = {"highcpu": 2, "standard": 4, "highmem": 8, ("N2", "highcpu"): 1, ("E2", "highcpu"): 1}


def gcloud(*args):
    return subprocess.run(["gcloud", *args], capture_output=True, text=True, check=True).stdout.strip()


def fetch_spot_unit_prices():
    """{"family region": [per-vCPU, per-GiB]} of spot prices in every region, from the catalog."""
    project = gcloud("config", "get-value", "project")
    token = gcloud("auth", "print-access-token")
    prices, page = {}, ""
    while True:
        url = f"https://cloudbilling.googleapis.com/v1/{COMPUTE}/skus?pageSize=5000" + (f"&pageToken={page}" if page else "")
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "x-goog-user-project": project})
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
        for s in d.get("skus", []):
            cat, desc = s.get("category", {}), s.get("description", "")
            m = SKU.match(desc)
            if cat.get("resourceFamily") != "Compute" or cat.get("usageType") != "Preemptible" or not m or not m.group(1) or SKIP.search(desc):
                continue
            rate = s["pricingInfo"][0]["pricingExpression"]["tieredRates"][-1]["unitPrice"]
            if rate.get("currencyCode") != "USD":
                continue
            words = m.group(2)
            family = NAMES.get(words, words.split()[0])
            for region in s.get("serviceRegions", []):
                prices.setdefault(f"{family} {region}", [None, None])[0 if m.group(3) == "Core" else 1] = \
                    int(rate.get("units", "0")) + rate.get("nanos", 0) / 1e9
        page = d.get("nextPageToken", "")
        if not page:
            return prices


def spot_unit_prices():
    """The cached unit prices, read again from the catalog when the cache is a day old."""
    try:
        with open(CACHE) as f:
            cached = json.load(f)
    except (OSError, ValueError):
        cached = None
    if cached and time.time() - cached["read_at"] < MAX_AGE_SECONDS:
        return cached["prices"]
    try:
        prices = fetch_spot_unit_prices()
    except Exception as e:  # network, auth or API error: fall back to the old cache
        if not cached:
            raise
        print(f"spot-rate.py: catalog read failed ({e}); using prices read at "
              f"{time.strftime('%Y-%m-%d %H:%M', time.localtime(cached['read_at']))}", file=sys.stderr)
        return cached["prices"]
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    tmp = f"{CACHE}.{os.getpid()}"
    with open(tmp, "w") as f:
        json.dump({"read_at": time.time(), "prices": prices}, f)
    os.replace(tmp, CACHE)  # a concurrent reader sees the old file or the new one, never part of one
    return prices


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__.split("\n\n")[1])
    machine, zones = sys.argv[1], sys.argv[2:]
    m = re.fullmatch(r"([a-z0-9]+)-(highcpu|standard|highmem)-([0-9]+)", machine)
    if not m:
        sys.exit(f"{machine}: not a predefined highcpu, standard or highmem machine type")
    family, kind, vcpus = m.group(1).upper(), m.group(2), int(m.group(3))
    gib = vcpus * BILLED_GIB_PER_VCPU.get((family, kind), BILLED_GIB_PER_VCPU[kind])
    prices = spot_unit_prices()
    found = False
    for zone in zones:
        per_vcpu, per_gib = prices.get(f"{family} {zone.rsplit('-', 1)[0]}", (None, None))
        if per_vcpu is not None and per_gib is not None:
            print(f"{vcpus * per_vcpu + gib * per_gib:.4f} {zone}")
            found = True
    sys.exit(0 if found else 1)


if __name__ == "__main__":
    main()
