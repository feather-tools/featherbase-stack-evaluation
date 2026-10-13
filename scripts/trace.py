#!/usr/bin/env python3
"""Check that spec scenarios and tests name each other.

Reads every scenario in openspec/changes/*/specs/**/spec.md, works out which
scenarios each task in tasks.md covers, and collects the tests:

- pytest tests marked @pytest.mark.scenario("<scenario name>") under server/tests,
- Playwright tests in web/e2e whose title is a scenario name,
- tests marked @pytest.mark.technical("<what>"), listed separately.

It fails when
- a test names a scenario that doesn't exist,
- a scenario of a finished task ([x] in tasks.md) has no test,
- a scenario is covered by no task at all (the task parsing is wrong).

    python3 scripts/trace.py            # summary and failures
    python3 scripts/trace.py --list     # also list every scenario with its tests
"""

from __future__ import annotations

import ast
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHANGES = ROOT / "openspec" / "changes"
PY_TESTS = ROOT / "server" / "tests"
E2E_TESTS = ROOT / "web" / "e2e"

# Scenarios this build doesn't implement, with the decision that says so.
NOT_APPLICABLE = {
    "An .xls file, where .xls is read": "V17: this build refuses .xls",
}
# Waiting for automations (tasks.md 7.3).
WAITING_REQUIREMENTS = {"Automations during an import"}


@dataclass
class Requirement:
    feature: str
    name: str
    scenarios: list[str] = field(default_factory=list)


def read_specs() -> tuple[dict[str, Requirement], dict[str, str]]:
    """Requirements by name, and scenario name -> requirement name."""
    requirements: dict[str, Requirement] = {}
    scenario_requirement: dict[str, str] = {}
    for spec in sorted(CHANGES.glob("*/specs/**/spec.md")):
        feature = spec.parent.name
        current: Requirement | None = None
        for line in spec.read_text().splitlines():
            if m := re.match(r"^### Requirement: (.+)$", line):
                current = Requirement(feature, m.group(1).strip())
                requirements[current.name] = current
            elif m := re.match(r"^#### Scenario: (.+)$", line):
                name = m.group(1).strip()
                if name in scenario_requirement:
                    sys.exit(f"Duplicate scenario name: {name}")
                assert current is not None
                current.scenarios.append(name)
                scenario_requirement[name] = current.name
    return requirements, scenario_requirement


FEATURE_TITLES = {
    "Reading cell values": "reading-cell-values",
    "Rows to fix": "rows-to-fix",
}


@dataclass
class Task:
    number: str
    done: bool
    text: str
    scenarios: set[str] = field(default_factory=set)


def _clean(item: str) -> str:
    item = item.split(". ")[0]  # drop trailing notes such as "This waits until…"
    item = re.sub(r"\(.*?\)", "", item)
    item = re.sub(r",\s*(for|checked)\b.*$", "", item)
    item = item.replace("the remaining rows of", "")
    return item.strip(" .,")


def parse_tasks(requirements, scenario_requirement) -> list[Task]:
    tasks: list[Task] = []
    claimed: set[str] = set()
    for tasks_md in sorted(CHANGES.glob("*/tasks.md")):
        for line in tasks_md.read_text().splitlines():
            m = re.match(r"^- \[( |x)\] (\d+\.\d+) (.+)$", line)
            if not m:
                continue
            task = Task(m.group(2), m.group(1) == "x", m.group(3))
            # "A; B: c; d" pieces: a piece with its own "Name: ..." prefix
            # starts a new context; others continue the previous one.
            context: str | None = None
            all_of = False
            for piece in re.split(r";\s*", task.text.split(". ")[0]):
                if ":" in piece:
                    head, rest = piece.split(":", 1)
                    head = head.strip()
                    all_of = head.endswith("all scenarios of")
                    head = re.sub(r",?\s*all scenarios of$", "", head).strip()
                    if "," in head:  # "Rows to fix, Fix a row"
                        head = head.split(",", 1)[1].strip()
                    context = head if head in requirements else None
                    piece = rest
                item = _clean(piece)
                if not item:
                    continue
                item = re.sub(r",\s*all scenarios$", "", item)
                if item in ("all scenarios", "all remaining scenarios") or re.match(
                    r"(and )?all remaining scenarios", item
                ):
                    if context:
                        task.scenarios |= set(requirements[context].scenarios) - claimed
                    continue
                if " and all remaining scenarios" in item:
                    item = item.replace(" and all remaining scenarios", "").strip(" ,")
                    if context:
                        task.scenarios |= set(requirements[context].scenarios) - claimed
                if item in scenario_requirement:
                    task.scenarios.add(item)
                elif item in requirements:
                    # A requirement named as an item: all its scenarios, or,
                    # under "all scenarios of", likewise.
                    task.scenarios |= set(requirements[item].scenarios)
                elif all_of and item in requirements:
                    task.scenarios |= set(requirements[item].scenarios)
                else:
                    sys.exit(f"tasks.md {task.number}: can't resolve {item!r}")
            claimed |= task.scenarios
            tasks.append(task)
    return tasks


UNNAMED: list[str] = []  # tests that name neither a scenario nor a technical reason


def python_tests() -> tuple[dict[str, list[str]], list[str]]:
    by_scenario: dict[str, list[str]] = {}
    technical: list[str] = []
    for path in sorted(PY_TESTS.rglob("test_*.py")):
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            named = any(
                isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute)
                and d.func.attr in ("scenario", "technical")
                for d in node.decorator_list
            )
            if isinstance(node, ast.FunctionDef) and node.name.startswith("test_") and not named:
                UNNAMED.append(f"{path.relative_to(ROOT)}::{node.name}")
            for deco in node.decorator_list:
                if not (isinstance(deco, ast.Call) and isinstance(deco.func, ast.Attribute)):
                    continue
                kind = deco.func.attr
                if kind not in ("scenario", "technical") or not deco.args:
                    continue
                arg = deco.args[0]
                if not (isinstance(arg, ast.Constant) and isinstance(arg.value, str)):
                    continue
                where = f"{path.relative_to(ROOT)}::{node.name}"
                if kind == "scenario":
                    by_scenario.setdefault(arg.value, []).append(where)
                else:
                    technical.append(f"{where}  ({arg.value})")
    return by_scenario, technical


def e2e_tests() -> dict[str, list[str]]:
    by_scenario: dict[str, list[str]] = {}
    if not E2E_TESTS.exists():
        return by_scenario
    pattern = re.compile(r"""\btest\(\s*(["'`])(.+?)\1""")
    for path in sorted(E2E_TESTS.rglob("*.spec.ts")):
        for m in pattern.finditer(path.read_text()):
            by_scenario.setdefault(m.group(2), []).append(f"{path.relative_to(ROOT)} (browser)")
    return by_scenario


def main() -> int:
    requirements, scenario_requirement = read_specs()
    tasks = parse_tasks(requirements, scenario_requirement)
    py, technical = python_tests()
    e2e = e2e_tests()
    tests: dict[str, list[str]] = {}
    for source in (py, e2e):
        for name, where in source.items():
            tests.setdefault(name, []).extend(where)

    failures: list[str] = []
    e2e_titles_unknown = {n for n in e2e if n not in scenario_requirement}
    for name in sorted(set(py) - set(scenario_requirement)):
        failures.append(f"test names no scenario: {name!r} ({', '.join(py[name])})")
    # Browser tests may also be titled after a "Try it"; only scenario-shaped
    # titles that don't exist are errors.
    for name in sorted(e2e_titles_unknown):
        if not name.startswith("Try it"):
            failures.append(f"browser test names no scenario: {name!r}")

    for where in UNNAMED:
        failures.append(f"test names neither a scenario nor a technical reason: {where}")

    covered_by_tasks = set().union(*(t.scenarios for t in tasks)) if tasks else set()
    for name, req in scenario_requirement.items():
        if name in NOT_APPLICABLE or req in WAITING_REQUIREMENTS:
            continue
        if name not in covered_by_tasks:
            failures.append(f"scenario in no task: {name!r}")

    done = [t for t in tasks if t.done]
    for task in done:
        for name in sorted(task.scenarios):
            if name in NOT_APPLICABLE:
                continue
            if name not in tests:
                failures.append(f"task {task.number} is done but {name!r} has no test")

    total = len(scenario_requirement)
    with_tests = sum(1 for n in scenario_requirement if n in tests)
    print(f"Scenarios: {total}; with a test: {with_tests}; "
          f"not applicable: {len(NOT_APPLICABLE)}")
    print(f"Tasks done: {', '.join(t.number for t in done) or 'none'}")
    print(f"Technical tests (no scenario): {len(technical)}")
    if "--list" in sys.argv:
        for name, req in scenario_requirement.items():
            where = tests.get(name) or ([f"n/a: {NOT_APPLICABLE[name]}"] if name in NOT_APPLICABLE else ["-"])
            print(f"  [{req}] {name}: {'; '.join(where)}")
        for line in technical:
            print(f"  technical: {line}")
    for failure in failures:
        print(f"FAIL {failure}")
    print("trace: OK" if not failures else f"trace: {len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
