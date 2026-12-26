#!/bin/bash
# Is feat/agent-depth better than main on deep questions and on the imports that go wrong?
# All 46 L4-L6 cases and 34 import cases per version. About 19 million tokens and half an hour.
# Run it again to resume: finished cases are kept, and it stops by itself when the allowance is spent.
set -e
cd "$(dirname "$0")/.."

imports=$(node -e 'import("./evals/import/cases.ts").then(({ cases }) => console.log(cases.filter((c) => ["memory", "duplicates", "ambiguity", "local"].includes(c.area)).map((c) => c.id).join(",")))')
run() { node evals/run.ts run --reps 1 --parallel 4 "$@" < /dev/null; }

run --ref feat/agent-depth --label depth-v --suite analytics --levels 4,5,6
# main-levels already holds part of these for main; only the rest is run.
run --ref main --label main-levels --suite analytics --levels 4,5,6
run --ref feat/agent-depth --label depth-v --suite import --only "$imports"
run --ref main --label main-levels --suite import --only "$imports"
node evals/run.ts compare main-levels depth-v
