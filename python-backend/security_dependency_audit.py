"""Queried OSV for resolved Java and installed Python package versions; never transmitted application data."""
import importlib.metadata as md
import json
from datetime import datetime, timezone
from pathlib import Path
import re
import requests
packages=[]
for d in md.distributions():
    packages.append({"package":{"name":d.metadata["Name"],"ecosystem":"PyPI"},"version":d.version})
for line in Path("../java-backend/target/security-dependencies.txt").read_text(encoding="utf-8").splitlines():
    m=re.match(r"\s+([^: ]+):([^: ]+):[^: ]+:([^: ]+):(compile|runtime|test)",line)
    if m:
        group,artifact,version,scope=m.groups()
        if scope!="test": packages.append({"package":{"name":f"{group}:{artifact}","ecosystem":"Maven"},"version":version})
results=[]
for start in range(0,len(packages),100):
    batch=packages[start:start+100]
    response=requests.post("https://api.osv.dev/v1/querybatch",json={"queries":batch},timeout=40)
    response.raise_for_status()
    for package,result in zip(batch,response.json()["results"]):
        results.append({**package,"advisories":[v["id"] for v in result.get("vulns",[])]})
path=Path("../frontend/build/qa/security-dependency-osv.json")
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(json.dumps({"source":"https://api.osv.dev/v1/querybatch","date":datetime.now(timezone.utc).date().isoformat(),"scope":"Resolved Maven compile/runtime packages and all installed Python environment packages, including development tools","results":results},indent=2),encoding="utf-8")
print(json.dumps({"packages":len(results),"affected":[r for r in results if r["advisories"]]},indent=2))
