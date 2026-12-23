# Single-agent harnesses for long-horizon (>6 h, multi-day) AI coding runs

Research date: 2026-10-02. Vendor duration claims are marked **[claim]**: vendor-reported, not independently verified. Where only a secondary source could be reached (openai.com returned HTTP 403 to the fetcher), that is noted.

## 1. What Anthropic officially recommends, and what durations it claims

### Takeaway
Anthropic's guidance treats a long run as a series of fresh-context sessions handed off through files. An initializer agent sets up the environment. Each later coding session reads `claude-progress.txt`, the git log and a JSON feature list, implements one feature, tests it end to end, commits, and updates the progress file. Claude Code wraps this in several features: auto-compaction with SessionStart re-injection, Stop hooks, `/goal`, `/loop`/ScheduleWakeup, the official Ralph Wiggum plugin, auto mode, headless `-p` and checkpoints. Claimed autonomous durations rose from about 7 h (Opus 4, May 2025) to 30+ h (Sonnet 4.5, Sep 2025). Customer anecdotes for Opus 5.5 (Sep 2026) report 18 h overnight runs and multi-day sessions.

### Cited Findings
**"Effective harnesses for long-running agents" (Justin Young, Anthropic Engineering, 2025-11-26, tested with Claude Opus 4.5)**
- The core problem: "imagine a software project staffed by engineers working in shifts, where each new engineer arrives with no memory of what happened on the previous shift." — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Two-part architecture:
  - An **initializer agent** runs in the first session only and creates `init.sh` (starts the dev server), `claude-progress.txt` (the session log) and an initial git commit.
  - A **coding agent** runs every later session and is told to make "incremental progress in every session, while leaving clear artifacts for the next session." — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- **Feature list JSON**: 200+ features for a claude.ai clone, each with `category`, `description`, `steps` and `passes` (initially all `false`). The prompt says: "It is unacceptable to remove or edit tests because this could lead to missing or buggy functionality." JSON was chosen because the model "is less likely to inappropriately change or overwrite JSON files compared to Markdown files." — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- **Session startup protocol**:
  1. Run `pwd`.
  2. Read `git log --oneline -20` and the progress file.
  3. Read the feature list and pick the highest-priority failing feature.
  4. Run `init.sh`.
  5. Run a basic end-to-end smoke test, to catch bugs the previous session left undocumented.
  6. Implement the feature.

  Source: [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- **Failure modes and fixes**:

  | Failure mode | Fix |
  |---|---|
  | "One-shotting" (trying to build the whole app and running out of context) | Feature list plus a one-feature-per-session rule |
  | Premature "done" | Every feature starts as failing |
  | Broken or undocumented state left between sessions | Git commits plus progress-file updates |
  | Marking a feature done without end-to-end testing | Puppeteer MCP browser automation with screenshots, "test like a human user" |
  | Setup friction | A pre-written `init.sh` |

  Source: [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Stated limitations:
  - Claude cannot see browser-native alert modals through Puppeteer MCP.
  - Vision limits hide some bugs.
  - It is "still unclear whether a single, general-purpose coding agent performs best across contexts, or if better performance can be achieved through a multi-agent architecture."

  Source: [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)

**"Effective context engineering for AI agents" (Anthropic Engineering, 2025-09-29)**
- **Context rot** and the "attention budget": "as the number of tokens in the context window increases, the model's ability to accurately recall information from that context decreases." — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Three long-horizon techniques, with the recommended use for each — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents):
  - **Compaction**: summarize and reinitialize. Suited to long back-and-forth.
  - **Structured note-taking**: memory files outside the context window. Suited to iterative development with milestones. The example given is Claude playing Pokémon keeping tallies across thousands of steps.
  - **Sub-agent architectures**: "detailed search context remains isolated within sub-agents", which return condensed summaries. Suited to research and parallel exploration.
- Other techniques from the same post — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents):
  - **Just-in-time retrieval**: keep identifiers such as paths and queries, and load the content on demand.
  - Claude Code takes a hybrid approach: CLAUDE.md is preloaded, and grep/glob fetch the rest just in time.
  - **Tool-result clearing** is "one of the safest lightest touch forms of compaction".
  - The **memory tool** (public beta) lets agents "maintain project state across sessions".

**Claude Code features for long runs (code.claude.com docs, read 2026-10-02)**
- **Stop hooks** — [Claude Code hooks docs](https://code.claude.com/docs/en/hooks):
  - A Stop hook can block the end of a turn with `{"decision":"block","reason":…}` or exit code 2 (the reason is fed back to Claude, e.g. "Build failed, fix errors before continuing").
  - `hookSpecificOutput.additionalContext` gives non-blocking feedback.
  - SubagentStop works the same way.
  - A `stop_hook_active` flag exists to prevent infinite loops. The fetched summary of its exact semantics was garbled; check the docs page before relying on its details.
- **Re-injection after compaction**: "SessionStart hooks also run again after compaction (with source `'compact'`) so they can re-inject context that compaction removed". The documented example re-injects the branch, the count of uncommitted files and recent commits. `PreCompact` can block compaction. — [Claude Code hooks docs](https://code.claude.com/docs/en/hooks)
- **`/goal <condition>`** — [Claude Code /goal docs](https://code.claude.com/docs/en/goal):
  - It is a session-scoped prompt-based Stop hook. After each turn, a small fast model judges the condition from the transcript and returns "not yet met" (keep going), "met" or "impossible".
  - Docs: "completion is decided by a fresh model rather than the one doing the work."
  - The evaluator "doesn't run commands or read files", so the condition must be something Claude's own output can demonstrate (e.g. "`npm test` exits 0").
  - It stops if there is no tool use for several turns in a row.
  - Unrecoverable errors clear the goal: auth failure, exhausted credit, a context overflow that auto-compaction couldn't clear, an unavailable model.
  - Transient errors are retried (3×). Rate or usage limits pause the goal, which resumes when the limit resets.
  - Background work defers evaluation, with check-ins at 30 min, then 1 h, then every 2 h.
  - It works headless: `claude -p "/goal …"`, with `--output-format stream-json --verbose` to see progress.
  - It survives `--resume`.
  - Docs: "auto mode removes per-tool prompts, and `/goal` removes per-turn prompts."
- **`/loop` and the cron tools** — [Claude Code scheduled-tasks docs](https://code.claude.com/docs/en/scheduled-tasks):
  - `/loop 5m <prompt>` runs on a fixed cron interval.
  - `/loop <prompt>` is self-paced: Claude picks a 1 min–1 h delay each iteration via `ScheduleWakeup`, and `stop: true` ends the loop.
  - A bare `/loop` runs a built-in maintenance prompt (continue unfinished work, tend the PR, then do cleanup), or `.claude/loop.md` if present.
  - Session-scoped constraints: up to 50 tasks; recurring tasks expire after **7 days**; no catch-up for missed fires; tasks fire only while the session is open and idle.
  - For durable scheduling the docs point to cloud **Routines** (min 1 h, no machine needed), Desktop scheduled tasks, or GitHub Actions.
  - The Monitor tool (streaming a background script's output) is described as often more token-efficient than polling.
- **Official Ralph Wiggum plugin** (`anthropics/claude-code/plugins/ralph-wiggum`) — [plugin README](https://raw.githubusercontent.com/anthropics/claude-code/main/plugins/ralph-wiggum/README.md):
  - A Stop hook intercepts exit and re-injects the same prompt, so Claude sees its prior work through files and git.
  - Commands: `/ralph-loop "<prompt>" --max-iterations N --completion-promise "TEXT"` and `/cancel-ralph`.
  - "--completion-promise uses exact string matching", so `--max-iterations` is "the primary safety mechanism".
  - Suited to clear success metrics, greenfield work, TDD and automatic verification. Not suited to judgment calls, ambiguous criteria or production debugging.
- VentureBeat (2026-01-06) attributes the plugin to Boris Cherny, head of Claude Code, and says the docs advise `--max-iterations` of 20–50. — [VentureBeat](https://venturebeat.com/ai/how-ralph-wiggum-went-from-the-simpsons-to-the-biggest-name-in-ai-right-now)
- **Checkpoints, Agent SDK, context editing, memory tool** (all launched with Sonnet 4.5, 2025-09-29):
  - Checkpoints "save your progress and allow you to roll back instantly".
  - "The Claude Agent SDK is the same infrastructure that powers Claude Code".
  - Context editing and the memory tool were added "that lets agents run even longer".

  Source: [Anthropic Sonnet 4.5 launch](https://www.anthropic.com/news/claude-sonnet-4-5)

**Duration claims [all vendor claims]**
- Sonnet 4.5: "maintaining focus for more than 30 hours on complex, multi-step tasks" — [Anthropic, 2025-09-29](https://www.anthropic.com/news/claude-sonnet-4-5)
- Axios gives the comparison point: "a big step up from the seven hours of autonomous work with Claude Opus 4". — [Axios, 2025-09-29](https://www.axios.com/2025/09/29/anthropic-claude-sonnet-coding-agent)
- Opus 5 (2026-07-24): the launch post makes no hour claim. Its customer quote is "Over one weekend I gave it a chief-of-staff role over my dev environments… it built its own monitor, drove each box, and pulled me in only for the judgment calls." — [Anthropic Opus 5](https://www.anthropic.com/news/claude-opus-5)
- Opus 5.5 (2026-09-22), customer quotes — [Anthropic Opus 5.5](https://www.anthropic.com/news/claude-opus-5-5):
  - Clio: "a large engineering task across six of our repositories… run overnight, unattended. It stayed on task for over 18 hours".
  - A tester did a "680,000-line code migration in less than a day".
  - Stripe: "a multi-day rebase of 40 stacked pull requests, one Claude Opus 5.5 session directed a dozen more sessions".
  - Quantium: "38 prompts over four days came in at 11 prompts over three hours".
  - Pricing: $4/$20 per M input/output tokens.

### Inferences
- Anthropic's recommended pattern is "relay" rather than "one infinite context". State lives in git, a progress log and a machine-checkable feature list. Each session re-derives its context from those files and re-verifies before adding work. Compaction plus SessionStart re-injection is the in-session complement.
- Claude Code has three increasingly formal ways to say "keep going". In order: the Ralph plugin (string match), `/goal` (an LLM evaluator) and custom Stop hooks (deterministic scripts such as running tests). Only the last one gives real back-pressure without trusting a model's judgment of the transcript.

### Gaps
- No Anthropic primary source gives an independent measurement of the 30 h or 18 h runs: task, success criteria or interventions.
- Claude Code auto-compaction thresholds were not fetched in this pass. The `/goal` docs only reference "auto-compact window".
- The exact semantics of `stop_hook_active` should be checked against the hooks page; the fetched summary was ambiguous.

## 2. OpenAI (Codex) and Google (Jules / Gemini CLI)

### Takeaway
OpenAI's published method for multi-hour Codex runs is durable markdown project memory: PLANS.md "ExecPlans" with living Progress, Surprises, Decision Log and Retrospective sections, or Prompt/Plan/Implement/Documentation files. It adds milestone-level validation commands and a stop-and-fix rule, plus native compaction in the -Max models. OpenAI claims >7 h (GPT-5-Codex, Sep 2025), >24 h (GPT-5.1-Codex-Max) and a ~25 h, 13M-token demo run (GPT-5.3-Codex). Google's material found here covers async VM-based Jules and file checkpoints in Gemini CLI, not multi-hour single-agent methodology.

### Cited Findings
- **ExecPlans (OpenAI Cookbook, "Using PLANS.md for multi-hour problem solving")** — [OpenAI Cookbook](https://developers.openai.com/cookbook/articles/codex_exec_plans):
  - The technique "enabled Codex to work for more than seven hours from a single prompt" **[claim]**.
  - AGENTS.md entry: "When writing complex features or significant refactors, use an ExecPlan (as described in .agent/PLANS.md) from design to implementation."
  - Rules: "Every ExecPlan must be fully self-contained" and must "enable a complete novice to implement the feature end-to-end". Required living sections: Progress (checkboxes plus timestamps), Surprises & Discoveries, Decision Log, Outcomes & Retrospective.
  - Acceptance must be "demonstrably working behavior, not merely code changes", e.g. "run tests and expect [N] passed; the new test [name] fails before the change and passes after". Milestones must be independently verifiable.
  - The page gives no date or author.
- **"Run long horizon tasks with Codex" (OpenAI developers blog, ~early 2026)** — [OpenAI developers blog](https://developers.openai.com/blog/run-long-horizon-tasks-with-codex):
  - GPT-5.3-Codex at "Extra High" reasoning "ran for about 25 hours uninterrupted, used about 13M tokens, and generated about 30k lines of code" **[claim]**.
  - Harness files:
    - `Prompt.md`: the spec, goals, constraints and done criteria.
    - `Plan.md`: milestones with acceptance criteria and validation commands.
    - `Implement.md`: the runbook (follow the plan, scope diffs, run validations, update docs).
    - `Documentation.md`: the live status log, decisions and known issues.
  - After each milestone it runs lint, typecheck, tests, build and export, under a "Stop-and-fix rule: if validation fails, repair before moving on."
  - "The most important technique was durable project memory." The point is maintaining "coherence for longer" and recovering "from errors without losing the thread".
- **GPT-5-Codex (2025-09-15)**: OpenAI reported seeing it "work independently for more than 7 hours at a time" on large tasks, iterating on test failures **[claim]**. — [SiliconANGLE](https://siliconangle.com/2025/09/15/openai-debuts-gpt-5-codex-model-automate-time-consuming-coding-tasks/) (the openai.com primary returned 403 to the fetcher)
- **GPT-5.1-Codex-Max**:
  - Observed in internal evals "working on tasks for more than 24 hours" **[claim]**, with native **compaction** across context windows. — [OpenAI](https://openai.com/index/gpt-5-1-codex-max/) (title and snippet from search; body 403)
  - Secondary summary: [codex.danielvaughan.com](https://codex.danielvaughan.com/2026/03/29/codex-max-long-horizon-tasks/)
- **Codex usage limits**: OpenAI suspended the 5-hour usage window for Plus, Business and Pro on 2026-07-12. On 2026-08-24 it announced the window would return for Plus. This is a practical constraint on long runs under subscriptions. — [explainx.ai](https://explainx.ai/blog/codex-plus-5-hour-limit-returns-chatgpt-work-august-2026) (secondary; via search snippet)
- **Google**:
  - Jules "works in the background in a virtual machine" (clones the repo, installs dependencies, edits files) and is available as a Gemini CLI extension (Oct 2025) for async tasks. — [Google Developers Blog](https://developers.googleblog.com/en/introducing-the-jules-extension-for-gemini-cli/)
  - Gemini CLI "checkpointing" snapshots modified files as restore points separate from git. — [inventivehq](https://inventivehq.com/knowledge-base/gemini/how-to-use-checkpointing) (secondary)

### Inferences
- OpenAI and Anthropic converge on the same mechanism: a self-contained spec, a milestone plan with executable acceptance checks, an append-only progress or decision log the agent rereads, and test/lint gates between milestones. Model-side compaction (Codex-Max) and harness-side files are complementary, not alternatives.

### Gaps
- openai.com primary pages (GPT-5-Codex, GPT-5.1-Codex-Max) could not be fetched (403), so their exact wording rests on secondary sources and search snippets.
- No Google primary source with multi-hour duration claims or long-run methodology for Jules or Gemini CLI was found.

## 3. The Ralph loop (Geoffrey Huntley)

### Takeaway
Ralph is a deliberately dumb outer loop, `while :; do cat PROMPT.md | claude-code ; done` (Huntley, 2025-07-14). Every iteration starts a fresh context that re-reads specs, a prioritized `fix_plan.md` and an `AGENT.md` of build/test learnings. It does one item, then relies on tests, type checkers and other back-pressure. Prompts are tuned by adding "signs" when the agent misbehaves. Reported results (the CURSED compiler, 6 YC-hackathon repos overnight, a "$50k contract for $297", ~$10/h) are self- or community-reported. Anthropic's plugin variant runs inside one session via a Stop hook, not as fresh processes.

### Cited Findings
- **Loop**: `while :; do cat PROMPT.md | claude-code ; done` (post dated 2025-07-14). — [ghuntley.com/ralph](https://ghuntley.com/ralph/)
- **Persistent state** — [ghuntley.com/ralph](https://ghuntley.com/ralph/):
  - `@specs/`: the requirements.
  - `@fix_plan.md`: a prioritized todo list.
  - `@AGENT.md`: compiled learnings about how to build and test.
  - Each loop does one focused item.
- **Subagents for context offload**: "use up to 500 parallel subagents for all operations but only 1 subagent for build/tests of rust", i.e. parallelize search and summaries but serialize validation. — [ghuntley.com/ralph](https://ghuntley.com/ralph/)
- **Back-pressure**: unit tests, type checkers for dynamic languages (Dialyzer, Pyright), static analyzers and security scanners, and test docs that capture *why* an assertion matters. — [ghuntley.com/ralph](https://ghuntley.com/ralph/)
- **Failure modes and tuning** — [ghuntley.com/ralph](https://ghuntley.com/ralph/):
  - Placeholder implementations, countered with forceful prompt text.
  - Wrong "not implemented" conclusions from code search, countered with "don't assume not implemented".
  - Context exhaustion, countered with subagents.
  - Tuning means watching for misbehavior and adding "signs" to the prompt.
- **Reported results [self-reported]**:
  - CURSED, an esoteric-language compiler that became self-hosting.
  - "6 repos shipped overnight" at a YC hackathon.
  - "$50k contract delivered for $297".

  Source: [ghuntley.com/ralph](https://ghuntley.com/ralph/); repeated in the [plugin README](https://raw.githubusercontent.com/anthropics/claude-code/main/plugins/ralph-wiggum/README.md) and [VentureBeat](https://venturebeat.com/ai/how-ralph-wiggum-went-from-the-simpsons-to-the-biggest-name-in-ai-right-now)
- **Cost**: Huntley claims about "US $10 of compute and/or SaaS resources each hour". The Register gives no model or token basis for the figure. It also reports that results were weak without complete specs and that feeding in vendor docs helped. — [The Register, 2026-01-27](https://www.theregister.com/2026/01/27/ralph_wiggum_claude_loops/)
- **Community report**: a 14-hour autonomous React v16→v19 upgrade. — [VentureBeat, 2026-01-06](https://venturebeat.com/ai/how-ralph-wiggum-went-from-the-simpsons-to-the-biggest-name-in-ai-right-now)
- **Bash loop vs. plugin**:
  - The original pipes output back "without sanitization" as fresh runs.
  - The plugin uses a Stop hook plus a completion promise inside the session.
  - Both need `--dangerously-skip-permissions`, and sandboxing is recommended.

  Source: [VentureBeat](https://venturebeat.com/ai/how-ralph-wiggum-went-from-the-simpsons-to-the-biggest-name-in-ai-right-now)
- **Scaling limits (critic)**: "freeform markdown tracking breaks down" as projects grow, and Ralph forces agents "to infer these relationships from prose". The author argues for explicit JSON dependency arrays (Taskmaster). — [xr0am, 2026-01-24](https://xr0am.substack.com/p/what-ralph-wiggum-loops-are-missing)
- The HN wave was Jan–Feb 2026. Examples: "What Ralph Wiggum loops are missing" (25 points/25 comments), "Securing the Ralph Wiggum Loop" (DevSecOps), and Ralph for Cursor and Kiro specs. — [HN Algolia](https://hn.algolia.com/api/v1/search?query=ralph%20wiggum%20loop&tags=story&hitsPerPage=10)

### Inferences
- Ralph works because the outer loop removes the context-window horizon entirely. Each iteration is a short, fresh session, and all continuity lives on disk (specs, plan, learnings, git). It fails when back-pressure is weak (placeholders and false "done") or the spec is incomplete.

### Gaps
- None of the Ralph outcomes (CURSED, $297, $10/h) were found in an independent audit.
- Huntley's later posts (e.g. a CURSED write-up or Ralph follow-ups) did not surface in search.

## 4. Context management: compaction vs. fresh restarts, notes, sub-agents, context-rot evidence

### Takeaway
The evidence (Chroma, July 2025; 18 models) shows performance degrading with input length even on trivial tasks. That is the argument for keeping each working context small. In practice there are two camps. In-session compaction is offered by Anthropic Claude Code, OpenAI Codex-Max native compaction and Cognition's compression model. Fresh-context restarts driven from files are used by Ralph and Anthropic's initializer/coding relay. Both rely on structured external notes, and sub-agents isolate exploratory context.

### Cited Findings
- **Chroma "Context Rot"** (Kelly Hong, Anton Troynikov, Jeff Huber; 2025-07-14) — [Chroma](https://www.trychroma.com/research/context-rot):
  - 18 LLMs tested, including GPT-4.1, Claude 4, Gemini 2.5 and Qwen3.
  - "Models do not use their context uniformly; instead, their performance grows increasingly unreliable as input length grows."
  - Lower needle-question similarity makes the degradation steeper.
  - Even a single distractor hurts, and more so at length.
  - Shuffled haystacks beat coherent ones.
  - On LongMemEval there is a large gap between focused (~300 tokens) and full (~113k tokens) inputs.
  - In a repeated-words task, output degrades with length, including fabrication and refusals.
- **Anthropic's three techniques** (compaction, note-taking, sub-agents), tool-result clearing and the memory tool: see section 1. — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Cognition (Walden Yan), "Don't Build Multi-Agents" (June 2025)** — [Cognition](https://cognition.ai/blog/dont-build-multi-agents):
  - "Context engineering… is effectively the #1 job of engineers building AI agents."
  - Principle: "Share context, full agent traces, not just individual messages."
  - For truly long tasks, use a dedicated compression model that distills actions and decisions. Cognition "fine-tuned a smaller model" for this.
- **Compaction loses instructions**: in auto mode the classifier re-reads user-stated boundaries from the transcript, so "a boundary can be lost if context compaction removes the message that stated it. For a hard guarantee, add a deny rule." — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes)
- **Recovering what compaction drops**: SessionStart `compact` hooks re-inject dynamic state (branch, uncommitted files, recent commits). — [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- **Todo lists and progress logs as the memory spine**:
  - Anthropic: `claude-progress.txt` plus the feature JSON. — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
  - OpenAI: ExecPlan Progress and Decision Log, and Documentation.md. — [OpenAI Cookbook](https://developers.openai.com/cookbook/articles/codex_exec_plans), [OpenAI blog](https://developers.openai.com/blog/run-long-horizon-tasks-with-codex)
  - Ralph: `fix_plan.md` and `AGENT.md`. — [ghuntley.com/ralph](https://ghuntley.com/ralph/)

### Inferences
- What survives a context boundary in every successful harness is the same set of things: git history, a machine-checkable task list, a human-readable progress or decision log, and a short learnings file (AGENTS.md, CLAUDE.md or AGENT.md). Anything that lives only in the conversation (user constraints, decisions) is at risk at each compaction. It should be written to files or enforced as settings or hooks.
- JSON for the task list (Anthropic) and explicit dependencies (the Taskmaster critique) both address the same risk: the agent rewriting or misreading prose state.

### Gaps
- No controlled head-to-head comparison of compaction vs. fresh-context restart on multi-hour coding tasks was found.

## 5. Verification and back-pressure

### Takeaway
Every vendor and practitioner source names automated verification as the gate that keeps long runs from drifting: tests, type checks, lint and build after each unit of work, end-to-end browser checks, and "fails before / passes after" acceptance. The observed failure modes without it are premature "done", placeholder implementations, untested features and broken handoff states.

### Cited Findings
- Anthropic:
  - Without explicit prompting and tools, Claude marked features complete without end-to-end tests.
  - Puppeteer MCP with screenshots ("as a human user would") and a smoke test at session start fixed this.
  - Features start as `passes:false`, and editing or removing tests is forbidden.

  Source: [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- OpenAI:
  - Acceptance phrased as observable behavior: "the new test [name] fails before the change and passes after". — [OpenAI Cookbook](https://developers.openai.com/cookbook/articles/codex_exec_plans)
  - Per-milestone lint/typecheck/tests/build and the "Stop-and-fix rule". — [OpenAI blog](https://developers.openai.com/blog/run-long-horizon-tasks-with-codex)
- Huntley:
  - Back-pressure from tests, type checkers, static analyzers and security scanners.
  - Builds and tests serialized to a single subagent.
  - Without it, placeholders appear.

  Source: [ghuntley.com/ralph](https://ghuntley.com/ralph/)
- Claude Code mechanisms:
  - A Stop hook that blocks until a build or tests pass ("Build failed, fix errors before continuing"). — [hooks docs](https://code.claude.com/docs/en/hooks)
  - A `/goal` condition should state its check (e.g. "`npm test` exits 0", "`git status` is clean") plus constraints ("no other test file is modified"), because the evaluator only reads the transcript. — [/goal docs](https://code.claude.com/docs/en/goal)
- Auto mode's classifier blocks "Commenting out, deleting, or force-passing a test or assertion that guards security behavior". — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes)
- The plugin README lists "automatic verification" as a prerequisite for using Ralph, and says not to use it for ambiguous success criteria. — [plugin README](https://raw.githubusercontent.com/anthropics/claude-code/main/plugins/ralph-wiggum/README.md)

### Inferences
- An LLM judging success from a transcript (`/goal`, a completion promise) is weaker back-pressure than a deterministic script (a Stop hook running the test suite). For multi-hour unattended runs the verification should be executable and should run outside the agent's own claims.

### Gaps
- No quantitative study was found measuring how long-run success rates vary with test-suite strength.
- "Oracle" comparisons (diffing against a reference implementation) were not covered by any fetched primary source.

## 6. Permissions, sandboxing and cost for unattended runs

### Takeaway
Anthropic's docs reserve `--dangerously-skip-permissions`/`bypassPermissions` for isolated containers or VMs run as a non-root user. They position **auto mode** as the hands-off default for local work. Auto mode uses a classifier model that blocks risky actions and pauses after 3 consecutive or 20 total blocks. Published per-hour cost data is thin: Huntley's ~$10/h claim, OpenAI's ~13M tokens over ~25 h, and Opus 5.5 at $4/$20 per M tokens.

### Cited Findings
- Mode table: `bypassPermissions` runs "Everything" and is for "Isolated containers and VMs only". Deny rules still apply in every mode. — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes)
- Fully unattended recipe: `claude -p "<prompt>" --dangerously-skip-permissions`, with a container, VM or the sandbox runtime "Required". On Linux and macOS, run it as a non-root user. — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes)
- Auto mode — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes):
  - "A separate classifier model reviews actions before they run, blocking anything that escalates beyond your request, targets unrecognized infrastructure, or appears driven by hostile content".
  - It is the built-in starting mode from v2.1.283.
  - It pauses back to prompting after 3 consecutive or 20 total blocks (not configurable).
  - It blocks by default: `git reset --hard`/`clean -fd`, and "Launching an autonomous agent loop that runs without human approval or a sandbox, such as one started with `--dangerously-skip-permissions`".
- The built-in Bash sandbox (macOS/Linux/WSL2) has no network by default. In auto mode, per-command allowed domains are reviewed by the classifier. — [Claude Code permission modes](https://code.claude.com/docs/en/permission-modes)
- Ralph practitioners run with `--dangerously-skip-permissions` and recommend sandboxed environments. — [VentureBeat](https://venturebeat.com/ai/how-ralph-wiggum-went-from-the-simpsons-to-the-biggest-name-in-ai-right-now)
- There is a DevSecOps project for Ralph. — [GitHub agairola/securing-ralph-loop via HN](https://github.com/agairola/securing-ralph-loop)
- Cost data points:
  - Huntley: "about US $10 of compute and/or SaaS resources each hour" **[claim; no basis given]**. — [The Register](https://www.theregister.com/2026/01/27/ralph_wiggum_claude_loops/)
  - OpenAI: ~13M tokens for a ~25 h run. — [OpenAI blog](https://developers.openai.com/blog/run-long-horizon-tasks-with-codex)
  - Opus 5.5: $4 input / $20 output / $0.20 cache-read per M tokens. — [Anthropic](https://www.anthropic.com/news/claude-opus-5-5)
  - `/goal` evaluator tokens are "typically negligible". — [/goal docs](https://code.claude.com/docs/en/goal)
  - Subscription windows (Codex's 5-hour limit, Claude usage limits) pause long runs. `/goal` resumes automatically when a usage limit resets. — [/goal docs](https://code.claude.com/docs/en/goal), [explainx.ai](https://explainx.ai/blog/codex-plus-5-hour-limit-returns-chatgpt-work-august-2026)

### Inferences
- One rough figure: ~13M tokens over 25 h, if mostly cached input, would cost tens of dollars at Opus 5.5 rates. This is an inference only, because the cache and output split was not published.
- A safe multi-day setup combines a container or VM, a non-root user, deny rules for hard constraints (not conversational instructions, which compaction can drop), and either auto mode or bypass-inside-sandbox.

### Gaps
- No vendor-published $/hour figure for Claude Code or Codex long runs was found.
- The Anthropic devcontainer reference page was not fetched in this pass.
- METR time-horizon measurements of these models were not gathered here.
