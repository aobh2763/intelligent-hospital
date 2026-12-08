"""Performance evaluation of the whole agent, block by block.

    poetry run python src/benchmark.py            # 5 repetitions (about a minute)
    poetry run python src/benchmark.py --reps 1   # quick run

Measured on every scenario (small, medium and big hospital), replayed exactly
like src/agent_demo.py (execute until the first transfer, then each event with
3 actions in between, the last one to the end):

* quality of every decision: plan validated, allocation valid, A* cost == UCS cost
* time of each deliberation, split into reasoning (Block 2), search (Block 4)
  and planning (Block 5); time of each observed event (models + KB update)
* size of the problem: patients, resources, base and derived facts,
  states expanded by A* and UCS, plan length

and, separately, the unit latencies: model loading, one ML and one DL
prediction, one saturation of the knowledge base, one resolution proof, one
unification, and the in-process latency of the web API's main routes.

Writes docs/results/benchmark.json (every number quoted in the report).
"""

from __future__ import annotations

import argparse
import json
import platform
import resource
import statistics
import time
from pathlib import Path

from agent import Agent
from environment.scenario import Scenario
from reasoning.adapters import DLAdapter, MLAdapter
from reasoning.kb import KnowledgeBase

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "results" / "benchmark.json"
SCENARIOS = ["pdf_example", "icu_reallocation", "ambulance_arrivals",
             "medium_regional_hospital", "big_university_hospital"]


def ms(seconds: float) -> float:
    return round(seconds * 1000, 3)


def timed(fn, reps: int) -> dict:
    """Median and max of ``reps`` calls of ``fn``, in milliseconds."""
    t = []
    for _ in range(reps):
        t0 = time.perf_counter()
        fn()
        t.append(time.perf_counter() - t0)
    return {"median_ms": ms(statistics.median(t)), "max_ms": ms(max(t)), "n": reps}


# ---------------------------------------------------------------- scenarios

def replay(name: str) -> dict:
    """Replay one scenario like agent_demo.py and record every cycle."""
    scenario = Scenario.from_json(ROOT / "scenarios" / f"{name}.json")
    events, scenario.events = scenario.events, []
    t0 = time.perf_counter()
    agent = Agent(scenario, use_models=True)
    init_s = time.perf_counter() - t0
    observe_s = []

    agent.step()
    first = next((a for a in agent.plan if a.name == "TransferPatient"), None)
    agent.run(until=(lambda a: a == first) if first and events else None)
    for i, ev in enumerate(events, 1):
        t0 = time.perf_counter()
        agent.observe(ev)
        observe_s.append(time.perf_counter() - t0)
        agent.step()
        agent.run(max_steps=10_000 if i == len(events) else 3)
    if not events:
        agent.run()

    cycles = []
    for c in agent.cycles:
        d, u = c.decision.result, c.ucs.result if c.ucs else None
        cycles.append({
            "patients": len(c.requirements.get("patients", [])) if isinstance(c.requirements.get("patients"), list)
            else len(c.requirements.get("patients", {})),
            "reasoning_ms": ms(c.seconds["reasoning"]), "search_ms": ms(c.seconds["search"]),
            "planning_ms": ms(c.seconds["planning"]),
            "astar_expanded": d.expanded, "ucs_expanded": u.expanded if u else None,
            "astar_cost": d.cost, "ucs_cost": u.cost if u else None,
            "allocation_valid": c.decision.valid, "plan_valid": not c.plan_errors,
            "plan_length": len(c.plan.steps), "plan_expanded": c.plan.expanded,
        })
    return {
        "patients_end": len(agent.kb.patients()), "resources": len(scenario.resources),
        "events": len(events), "cycles": len(cycles), "actions_executed": len(agent.executed),
        "base_facts": len(agent.kb.base_facts()), "derived_facts": len(agent.kb.deductions()),
        "init_ms": ms(init_s), "observe_ms": [ms(s) for s in observe_s],
        "per_cycle": cycles,
    }


def summarise(runs: list[dict]) -> dict:
    """Keep the structure of the first run, timings as medians over runs."""
    first = runs[0]
    out = {k: v for k, v in first.items() if k not in ("per_cycle", "observe_ms", "init_ms")}
    out["init_ms"] = statistics.median(r["init_ms"] for r in runs)
    out["observe_ms"] = [statistics.median(r["observe_ms"][i] for r in runs) for i in range(len(first["observe_ms"]))]
    cycles = []
    for i, c in enumerate(first["per_cycle"]):
        c = dict(c)
        for k in ("reasoning_ms", "search_ms", "planning_ms"):
            c[k] = round(statistics.median(r["per_cycle"][i][k] for r in runs), 3)
        c["deliberation_ms"] = round(c["reasoning_ms"] + c["search_ms"] + c["planning_ms"], 3)
        cycles.append(c)
    out["per_cycle"] = cycles
    delib = [c["deliberation_ms"] for c in cycles]
    out["totals"] = {
        "all_plans_valid": all(c["plan_valid"] for c in cycles),
        "all_allocations_valid": all(c["allocation_valid"] for c in cycles),
        "astar_equals_ucs": all(c["astar_cost"] == c["ucs_cost"] for c in cycles),
        "astar_expanded": sum(c["astar_expanded"] for c in cycles),
        "ucs_expanded": sum(c["ucs_expanded"] for c in cycles),
        "deliberation_mean_ms": round(statistics.mean(delib), 2),
        "deliberation_max_ms": round(max(delib), 2),
        "reasoning_mean_ms": round(statistics.mean(c["reasoning_ms"] for c in cycles), 2),
        "search_mean_ms": round(statistics.mean(c["search_ms"] for c in cycles), 2),
        "planning_mean_ms": round(statistics.mean(c["planning_ms"] for c in cycles), 2),
        "observe_mean_ms": round(statistics.mean(out["observe_ms"]), 2) if out["observe_ms"] else None,
        "max_plan_length": max(c["plan_length"] for c in cycles),
    }
    return out


# ---------------------------------------------------------------- unit latencies

def unit_latencies(reps: int) -> dict:
    out = {}
    t0 = time.perf_counter()
    ml = MLAdapter()
    out["load_ml_ms"] = ms(time.perf_counter() - t0)
    t0 = time.perf_counter()
    dl = DLAdapter()
    out["load_dl_ms"] = ms(time.perf_counter() - t0)

    big = Scenario.from_json(ROOT / "scenarios" / "big_university_hospital.json")
    patients = big.patients
    with_history = [p for p in patients if dl.sequence(p) is not None]
    n = reps * 20
    out["ml_predict"] = timed(lambda: [ml.predict(p) for p in patients], n)
    out["ml_predict"]["per_patient_ms"] = round(out["ml_predict"]["median_ms"] / len(patients), 3)
    out["dl_predict"] = timed(lambda: [dl.predict(p) for p in with_history], n)
    out["dl_predict"]["per_patient_ms"] = round(out["dl_predict"]["median_ms"] / max(1, len(with_history)), 3)
    out["patients_predicted"] = {"ml": len(patients), "dl": len(with_history)}

    for name in ("pdf_example", "big_university_hospital"):
        sc = Scenario.from_json(ROOT / "scenarios" / f"{name}.json")
        kb = KnowledgeBase()
        kb.load_scenario(sc)
        kb.update()
        out[f"saturate_{name}"] = timed(lambda: (kb.set_available(sc.resources[0].rid, True), kb.update()), n)
        out[f"saturate_{name}"]["base_facts"] = len(kb.base_facts())
        out[f"saturate_{name}"]["derived_facts"] = len(kb.deductions())
        if name == "pdf_example":
            kb.set_prediction("P1", "dl", "Critical", 0.91)
            kb.update()
            out["prove_requires_icu"] = timed(lambda: kb.prove("RequiresICU(P1)"), n)
            out["prove_failure_tree"] = timed(lambda: kb.prove("RequiresICU(P3)"), n)
            out["unify"] = timed(lambda: kb.unify("ML_Risk(x, l, p)", "ML_Risk(P1, High, 0.87)"), n)
    return out


def api_latencies(reps: int) -> dict:
    from web_server import Api
    api = Api("pdf_example.json", use_models=True)
    out = {"GET /api/state": timed(lambda: api.handle("GET", "/api/state", {}), reps * 20)}

    def admit_and_reset():
        api.handle("POST", "/api/reset", {"scenario": "pdf_example.json", "use_models": True})
        api.handle("POST", "/api/step", {})
        t0 = time.perf_counter()
        api.handle("POST", "/api/patients", {"age": 70, "sex": "m", "low_bp": True,
                                              "vitals": {"hr": 130, "spo2": 86, "temp": 38.9}, "symptoms": ["chest_pain"]})
        return time.perf_counter() - t0
    t = [admit_and_reset() for _ in range(reps * 4)]
    out["POST /api/patients (admit + deliberate)"] = {"median_ms": ms(statistics.median(t)), "max_ms": ms(max(t)),
                                                      "n": len(t)}
    t0 = time.perf_counter()
    api.handle("POST", "/api/reset", {"scenario": "big_university_hospital.json", "use_models": True})
    out["POST /api/reset (big hospital)"] = {"median_ms": ms(time.perf_counter() - t0), "n": 1}
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reps", type=int, default=5)
    args = ap.parse_args(argv)

    started = time.perf_counter()
    results = {"machine": {"cpu": _cpu(), "python": platform.python_version(), "os": platform.system()},
               "reps": args.reps, "scenarios": {}}
    for name in SCENARIOS:
        runs = [replay(name) for _ in range(args.reps)]
        results["scenarios"][name] = s = summarise(runs)
        t = s["totals"]
        print(f"{name:26} cycles={s['cycles']:2} patients={s['patients_end']:2} res={s['resources']:3} "
              f"delib={t['deliberation_mean_ms']:7.1f} ms (max {t['deliberation_max_ms']:7.1f})  "
              f"A*={t['astar_expanded']:5} UCS={t['ucs_expanded']:5}  valid={t['all_plans_valid']} "
              f"same_cost={t['astar_equals_ucs']} alloc_valid={t['all_allocations_valid']}")
    results["units"] = unit_latencies(args.reps)
    results["api"] = api_latencies(args.reps)
    results["peak_memory_mb"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
    results["wall_seconds"] = round(time.perf_counter() - started, 1)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(results, indent=2))
    print(json.dumps({k: results[k] for k in ("units", "api", "peak_memory_mb", "wall_seconds")}, indent=2))
    print(f"wrote {OUT.relative_to(ROOT)}")
    return 0


def _cpu() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "unknown"


if __name__ == "__main__":
    raise SystemExit(main())
