"""Write the medium and big hospital scenarios from the HLT-010 dataset.

The small hospital's scenarios are written by hand (scenarios/pdf_example.json,
icu_reallocation.json, ambulance_arrivals.json). The medium and big ones come
from real facility-days: the free beds, the staff on shift and the equipment
records of that day (a device that failed or was down that day starts out of
service), with Synthea + time-series patients. On top of that, each scenario
scripts a few ambulance arrivals, a breakdown and a discharge.

    poetry run python src/make_hospital_scenarios.py      # rewrites scenarios/{medium,big}_*.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from environment import datasets  # noqa: E402
from environment.hospital import facility_days, from_hospital_data  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scenarios"

HOSPITALS = {
    "medium": {
        "file": "medium_regional_hospital.json",
        "name": "Regional hospital (real data, FAC0001)",
        "facility": "FAC0001",
        "shift": "Night",
        "caps": {"icu": 4, "emergency": 6, "exam_room": 3, "doctors_per_specialty": 2, "nurses": 6,
                 "equipment_per_type": {"patient_monitor": 8, "infusion_pump": 6, "default": 3}},
        "specialists": ("cardiology", "pulmonology", "neurology"),
        "mix": ("Critical", "High", "Medium", "Low", "Medium", "High", "Medium", "Low"),
        "arrivals": ("Critical", "High", "Critical"),
        "breakdown": "ventilator",
        "story": "A short-staffed night: the second ambulance patient waits until a discharge frees a doctor, "
                 "and the third finds every doctor busy, so the agent escalates.",
    },
    "big": {
        "file": "big_university_hospital.json",
        "name": "University hospital (real data, FAC0003)",
        "facility": "FAC0003",
        "shift": "Day",
        "caps": {"icu": 8, "emergency": 12, "exam_room": 5, "doctors_per_specialty": 4, "nurses": 10,
                 "equipment_per_type": {"patient_monitor": 14, "infusion_pump": 10, "default": 4}},
        "specialists": ("cardiology", "cardiology", "pulmonology", "pulmonology", "neurology"),
        "mix": ("Critical", "High", "Medium", "Low", "Medium", "Low", "High", "Medium",
                "Critical", "Medium", "High", "Low", "Medium", "Low"),
        "arrivals": ("Critical", "Critical", "High", "Critical"),
        "breakdown": "icu",
        "story": "A busy day: an ICU bed breaks down with a patient in it (the agent moves them), and the fourth "
                 "ambulance patient needs a ventilator when the facility's only three are in use, so the agent escalates.",
    },
}


def first_day(facility: str, caps: dict) -> str:
    """The first census day with enough free beds for the caps (so none is cut)."""
    d = facility_days()
    d = d[(d.facility_id == facility) & (d.free_icu >= caps["icu"]) & (d.free_beds >= caps["emergency"])]
    if d.empty:
        raise SystemExit(f"{facility}: no day with {caps['icu']} free ICU and {caps['emergency']} free beds")
    return str(d.sort_values("census_date").iloc[0].census_date)


def summary(p) -> str:
    """A few words a paramedic would radio in."""
    v = p.vitals
    signs = []
    if (v.get("spo2") or 100) < 90:
        signs.append("low oxygen")
    if (v.get("sbp") or 120) < 90 or (v.get("map") or 90) < 65:
        signs.append("low blood pressure")
    if (v.get("hr") or 80) > 120:
        signs.append("racing heart")
    if (v.get("temp") or 37) >= 38.5:
        signs.append("high fever")
    if (v.get("lactate") or 0) >= 4:
        signs.append("very high lactate")
    if not signs:
        signs = [c.replace("_", " ") for c in p.conditions[:2]] or ["unwell"]
    return ", ".join(signs[:3])


def build(size: str, cfg: dict) -> dict:
    date = first_day(cfg["facility"], cfg["caps"])
    sc = from_hospital_data(cfg["facility"], date, shift=cfg["shift"], caps=cfg["caps"], patient_mix=cfg["mix"],
                            extra_specialists=cfg["specialists"], seed=7, hospital=size)
    d = sc.to_json()
    d["name"] = cfg["name"]
    down = [r.rid for r in sc.resources if not r.available]
    d["notes"] = [
        f"{size.capitalize()} hospital built from the HLT-010 dataset: {cfg['facility']}, {date}, {cfg['shift'].lower()} shift.",
        *sc.notes,
        *([f"Out of service that day in the dataset: {', '.join(down)}."] if down else []),
        "Patients pair a Synthea encounter (ML input) with an hourly vitals series of the same risk label (DL input).",
        cfg["story"],
        "The events are scripted on top of the data. Rebuild with: poetry run python src/make_hospital_scenarios.py",
    ]

    # ---- scripted events: ambulances, a breakdown, a discharge
    events = []
    n = len(sc.patients)
    for i, risk in enumerate(cfg["arrivals"], 1):
        p = datasets.combined_patient(f"P{n + i}", risk, 100 + i)
        age = f"{round(p.age)}" if p.age is not None else "age unknown"
        events.append({"description": f"Ambulance {i} arrives: {p.pid}, {age}, {summary(p)}",
                       "type": "new_patient", "patient": p.to_dict()})
        if i == 1:   # something breaks while the first ambulance patient is settled
            kind = cfg["breakdown"]
            pick = next((r.rid for r in sc.resources if r.available and (r.subtype == kind)), None)
            if pick:
                what = "an ICU bed" if kind == "icu" else f"a {kind.replace('_', ' ')}"
                events.append({"description": f"{pick} breaks down ({what} out of service)",
                               "type": "resource_unavailable", "id": pick})
        if i == 2:   # a stable patient goes home
            low = f"P{max(k for k, r in enumerate(cfg['mix'], 1) if r == 'Low')}"   # the last patient drawn as Low
            events.append({"description": f"{low} is well enough to go home", "type": "discharge", "pid": low})
    d["events"] = events
    d["predictions"] = {}
    return d


def main() -> None:
    for size, cfg in HOSPITALS.items():
        d = build(size, cfg)
        path = OUT / cfg["file"]
        path.write_text(json.dumps(d, indent=1, ensure_ascii=False) + "\n")
        kinds: dict[str, int] = {}
        for k, items in d["resources"].items():
            kinds[k] = len(items)
        print(f"{path.relative_to(ROOT)}: {len(d['patients'])} patients, {kinds}, {len(d['events'])} events")


if __name__ == "__main__":
    main()
