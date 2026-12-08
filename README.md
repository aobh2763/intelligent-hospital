# Integrated intelligent agent for emergency management

GL4 Artificial Intelligence project, INSAT 2026. One agent that represents an
emergency department, learns risk from patient data, reasons with logic rules,
searches for a resource allocation, plans the actions, and adapts when the
situation changes. A teaching simulation, not a medical device.

## Run with Docker

The image contains SWI-Prolog, the Python packages, the trained models and the
data, so nothing else needs to be installed (the `data/` folder and
`prediction/ml/models/hgb_model.joblib` must be present, they are not in git).
From this folder:

```bash
docker compose up
```

The first run builds the image (about 15 minutes); then the web interface is
on http://localhost:8000. Stop it with `docker compose down`, and use
`docker compose up --build` after changing the code. Any other command runs in
the same image, for example the tests, the terminal demo or the benchmark:

```bash
docker run --rm intelligent-hospital python -m unittest discover -s tests
```

```bash
docker run --rm -it intelligent-hospital python src/agent_demo.py
```

```bash
docker run --rm intelligent-hospital python src/benchmark.py --reps 1
```

## Setup (once)

1. SWI-Prolog: `sudo pacman -Syu swi-prolog` on Arch, or the installer from
   https://www.swi-prolog.org/download/stable.
2. Python packages, from this folder: `poetry install`
   (`janus-swi` compiles against SWI-Prolog, so install SWI-Prolog first).
3. Nothing else: the web interface is plain HTML/CSS/JS served by the Python
   server, so no Node.js is needed. PyTorch is only needed to retrain the DL
   model (`prediction/dl/export_model.py`); the agent runs the trained model with NumPy.

## Run the web interface

```bash
poetry run python src/web_server.py
```

Open http://127.0.0.1:8000.

The department is drawn as a 2D floor plan: patients wait on chairs or lie in
beds, doctors and nurses walk to them, equipment moves from the store to the
bed, and ambulances bring new arrivals.

- **Option 1, end-to-end demo:** "Run to next transfer" (or "Play"), then
  "Play next event" three times (ICU1 lost, a second Critical patient, P2
  deteriorating). Each time, the four blocks light up in turn and the
  "Decision" panel shows the predictions, the rules, A* vs UCS and the plan.
- **Ambulance arrivals** (Simulation menu, Scenario): a quiet night, then
  three ambulances. Two critical patients fill both ICU beds, one patient
  goes home, the cardiac patient stabilises, and the third ambulance (a road
  accident) makes the agent move that patient out of the ICU to free a bed.
- **Three hospitals** (Simulation menu, Hospital): each scenario names its
  hospital. *Small* is the floor plan above (PDF example, ICU reallocation,
  Ambulance arrivals). *Medium* (13 beds, night shift) and *Big* (25 beds,
  imaging room) are real facilities from the HLT-010 dataset, with their staff
  on shift and their broken equipment that day, plus scripted ambulances.
  Scroll on the map to zoom, drag to move, "Fit" to see it all. Rebuild them
  with `poetry run python src/make_hospital_scenarios.py`.
- **Option 2, your own patient:** "Admit a patient" opens the triage desk
  (or "Load an example patient"). The ML/DL estimates and what the agent
  changed are shown at once, then the patient arrives by ambulance.
- Click a bed, staff member or piece of equipment to take it out of service.
  Click a patient for their chart: vitals, deductions, resolution proof, new
  vitals or discharge. "History" replays past decisions; "Ask the rules"
  queries the Prolog knowledge base.

Options: `--given` uses the scenario's written predictions instead of the
models; `--port 8080`; `--scenario icu_reallocation.json`; `--frontend DIR`
serves another UI folder (default `front/frontend/`). The API is documented in
`docs/api.md`.

## Run in the terminal

```bash
poetry run python src/agent_demo.py        # option 1, end to end (--pause for a live demo)
poetry run python src/agent_cli.py         # option 2, add patients interactively
poetry run python src/patient_cli.py       # one patient: ML, DL, Prolog reasoning and proofs
poetry run python src/block2_demo.py       # Block 2 alone: deduction, resolution, unification
poetry run python src/block4_demo.py       # Block 4 alone: UCS vs A* on the scenarios
poetry run python src/search_compare.py    # UCS vs A* on 4 to 20 patients (CSV + figure)
poetry run python -m unittest discover -s tests
```

## Where things are

| Block         | Code                                                              | Write-up                                         |
| ------------- | ----------------------------------------------------------------- | ------------------------------------------------ |
| 1 Environment | `src/patient.py`, `src/environment/`                              | `docs/block2_reasoning.md` (data sources)        |
| 2 Reasoning   | `src/reasoning/` (Prolog rules in `prolog/`)                      | `docs/block2_reasoning.md`, `docs/predicates.md` |
| 3 Learning    | `prediction/` (ML notebooks, DL GRU), `src/reasoning/adapters.py` | `prediction/report/`                             |
| 4 Search      | `src/search/`                                                     | `docs/block4_search.md`                          |
| 5 Planning    | `src/planning/`                                                   | `docs/block5_planning.md`                        |
| 6 Agent       | `src/agent/`, `src/web_server.py`, `front/frontend/`              | `docs/block6_agent.md`, `docs/api.md`            |
