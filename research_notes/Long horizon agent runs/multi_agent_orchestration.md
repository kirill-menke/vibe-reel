# Multi-agent orchestration for very long-horizon software tasks (> 6 h to weeks)

Research date: 2026-10-02. Every number below is the publisher's own claim unless an independent check is cited. Vendor claims are marked **(vendor claim)**.

## 1. Documented large runs: numbers and lessons

### Takeaway
The best-documented multi-day runs are Anthropic's C compiler (16 parallel Claude agents, ~2,000 sessions, 2 weeks, ~$20k, 100k LoC, builds Linux 6.9) and Cursor's browser and other runs (hundreds of agents for 1 to 3+ weeks, 1M+ LoC, ~1,000 commits/h at peak). Both converged on the same recipe: fresh sessions in a loop, state kept in git and files, and a strong external test oracle. Cursor's raw output was publicly criticised as not compiling. Factory's Missions data shows that multi-day runs are the long tail (14% > 24 h, longest 16 days), and Factory chose mostly-serial execution over broad parallelism.

### Cited Findings

**Anthropic: "Building a C compiler with a team of parallel Claudes" (Nicholas Carlini, 2026-02-05)**
- Scale: 16 parallel Claude instances, "nearly 2,000" Claude Code sessions over two weeks, 2 billion input tokens, 140 million output tokens, cost "just under $20,000", ~100,000 lines of Rust; model Opus 4.6 **(vendor claim)** — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Results: builds bootable Linux 6.9 on x86, ARM and RISC-V, plus QEMU, FFmpeg, SQLite, PostgreSQL, Redis and Doom; 99% pass rate on the GCC torture test suite **(vendor claim)** — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Harness: an infinite bash loop `while true; do claude --dangerously-skip-permissions -p "$(cat AGENT_PROMPT.md)" --model … &> agent_logs/agent_${COMMIT}.log; done`, with each agent in a Docker container on a mounted git repo. When a task finishes, the next session picks up the next one — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Coordination: agents claim tasks by writing lock text files into `current_tasks/` (e.g. `parse_if_statement.txt`). Git synchronisation ensures only one agent wins a claim. Agents merge others' work and then remove their lock. "Merge conflicts are frequent, but Claude is smart enough to figure that out" — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Failure mode on one big target: compiling the Linux kernel, "every agent would hit the same bug, fix that bug, and then overwrite each other's changes". The fix was to use GCC as an "online known-good compiler oracle": most kernel files were compiled with GCC and only a random subset with Claude's compiler, so agents fixed *different* bugs in *different* files. Delta debugging isolated failing file pairs — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- "Time blindness": models "will happily spend hours running tests instead of making progress". The fix was a `--fast` option that runs a deterministic random 1–10% sample of tests, which also keeps test output from polluting the context — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Specialist roles ran in parallel with the core compiler work: deduplication, performance, code-efficiency, documentation and code-quality critique agents — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- Limitations the author states himself: "New features and bugfixes frequently broke existing functionality". No 16-bit x86 backend (it calls GCC instead). The assembler and linker are buggy. Its output is less efficient than GCC with optimisations disabled. He also warns: "easy to see tests pass and assume the job is done, when this is rarely the case." Repo: github.com/anthropics/claudes-c-compiler — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)

**Cursor: "Scaling long-running autonomous coding" (Wilson Lin, 2026-01-14)**
- "Hundreds of concurrent agents on a single project", "trillions of tokens" in total. The browser (repo `github.com/wilsonzlin/fastrender`) ran ~1 week and reached 1M+ LoC across ~1,000 files **(vendor claim)** — [Cursor](https://cursor.com/blog/scaling-agents)
- Other runs **(vendor claims)** — [Cursor](https://cursor.com/blog/scaling-agents):

  | Run | Duration / commits | Size |
  | --- | --- | --- |
  | Solid→React migration | 3+ weeks | +266K/−193K edits |
  | Video rendering | — | 25× performance gain (Rust) |
  | Java LSP | 7.4K commits | 550K LoC |
  | Windows 7 emulator | 14.6K commits | 1.2M LoC |
  | Excel clone | 12K commits | 1.6M LoC |
- Models: GPT-5.2 is "better at extended autonomous work: following instructions, keeping focus, avoiding drift". Opus 4.5 "tends to stop earlier and take shortcuts when convenient". GPT-5.2 beat GPT-5.1-Codex as planner. Different models suit different roles **(vendor claim)** — [Cursor](https://cursor.com/blog/scaling-agents)
- "The harness and models matter, but the prompts matter more." "The best system is often simpler than you'd expect." "We still need periodic fresh starts to combat drift and tunnel vision." — [Cursor](https://cursor.com/blog/scaling-agents)

**Cursor: "Towards self-driving codebases" (Wilson Lin, 2026-02-05)**
- Peak ~1,000 commits/hour, several hundred agents per run (thousands in total), one week of continuous operation, ~10M tool calls; GPT-5.1 and GPT-5.2 **(vendor claim)** — [Cursor](https://cursor.com/blog/self-driving-codebases)
- The architecture went through six stages:
  1. single agent, which lost context;
  2. manual multi-agent, with no communication;
  3. self-coordination through a shared file, which hit lock contention;
  4. planner–executor–workers–judge, which was too rigid and bottlenecked on the slowest worker;
  5. a "continuous executor" holding all roles, which showed pathological behaviour;
  6. the final design: recursive planners plus independent workers with handoffs.

  — [Cursor](https://cursor.com/blog/self-driving-codebases)
- Lesson on error tolerance: requiring 100% commit correctness serialised the system. Allowing slack meant "Errors arise then get fixed quickly. The error rate remains small and constant, perhaps rarely completely clean but steady and manageable" — [Cursor](https://cursor.com/blog/self-driving-codebases)
- Lessons on prompting: vague directives sent agents after obscure features. Explicit constraints ("No TODOs, no partial implementations") and concrete quantities ("generate 20–100 tasks") worked better. "Don't instruct for things models inherently know." — [Cursor](https://cursor.com/blog/self-driving-codebases)
- Cursor's own caveat: "This browser was not intended to be used externally and we expected the code to have imperfections" — [Cursor](https://cursor.com/blog/self-driving-codebases)
- Independent criticism: the released code reportedly failed `cargo build`/`cargo check` with dozens of errors, critics cited an 88% CI job failure rate, and some accused the project of leaning on Servo (Lin disputed that). The CEO's public framing was "three million lines of code" — [The Register, 2026-01-22](https://www.theregister.com/2026/01/22/cursor_ai_wrote_a_browser/). Note the conflict: the blog says 1M+ LoC; The Register quotes the CEO's 3M.

**Anthropic: "How we built our multi-agent research system" (2025-06-13)** — a research system, not coding, but the founding orchestrator–worker data point
- A lead agent (Opus 4) spawns parallel subagents (Sonnet 4), plus a CitationAgent. It scored 90.2% better than single-agent Opus 4 on Anthropic's internal research eval **(vendor claim)** — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Token cost: agents use ~4× the tokens of chat, multi-agent systems ~15×. Token usage alone explains 80% of performance variance on BrowseComp — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Failure modes seen: spawning 50+ subagents for simple queries, and duplicated work when task boundaries were unclear. The fix was explicit delegation (objective, output format, boundaries) and scaling rules embedded in the prompt (1 agent for a simple fact, 10+ for complex research) — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- Long-horizon engineering:
  - rainbow deployments, so running agents aren't broken by an update;
  - durable execution that resumes from checkpoints;
  - the plan saved to external memory before the 200k-token context fills up.

  Synchronous subagents (the lead waits for all of them) are named as a bottleneck; asynchronous execution was left as future work — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)

**Anthropic: "Effective harnesses for long-running agents" (2025-11-26)** — a single agent across many context windows, the base pattern that multi-agent runs build on
- An initializer agent sets up `init.sh`, `claude-progress.txt` and a JSON list of 200+ features each marked pass/fail. Later coding sessions read the progress log and git history, work incrementally and commit. "It is unacceptable to remove or edit tests." — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Failure modes it addresses: one-shotting the whole project, declaring victory early, leaving undocumented bugs, marking features done without verifying them. Fixes: the feature list, browser automation (Puppeteer MCP) for end-to-end checks, and a startup routine (pwd, git log, run basic tests). Open question in the post: one general agent versus specialist testing/QA/cleanup agents — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)

**Factory: Missions (date reported as 2025-02-26; the models named imply 2026 — see Gaps)**
- Roles and models: orchestrator Opus 4.6 (plan, coordinate, re-scope); workers Sonnet/Opus 4.6; validators GPT-5.3-Codex (regressions, integration); research agents Kimi K2.5. Work is grouped into milestones that each end in a validation phase, and validation failures become follow-up work. Persistent "Droid Computers" keep packages, repos and services between sessions **(vendor claim)** — [Factory](https://factory.com/news/missions); [Factory docs](https://docs.factory.ai/missions/overview)
- "Serial execution with targeted parallelization has worked better than broad parallelism". Parallelism is used mainly in validation, where "coordination overhead is low" — [Factory](https://factory.com/news/missions)
- Durations:
  - median mission ~2 h;
  - 37% run > 4 h, 14% > 24 h;
  - longest 16 days.

  Examples: COBOL→Java migration 33.8 h, Rust benchmarking tool 22.3 h, Tauri+React desktop app 30 h. Median token use is 12× a normal session (~45K tokens/min, 19K tokens per message versus 11K). No cost or success-rate figures — [Factory](https://factory.com/news/missions)
- Open problems Factory names: orchestrators "scope too broadly sometimes", and workers "get stuck on edge cases a human would navigate easily" — [Factory](https://factory.com/news/missions)

**OpenAI: Symphony (2026-04-28, Apache 2.0)**
- An open-source spec and reference implementation that makes a Linear board the control plane. Each open issue gets its own agent workspace, and ticket status works as a state machine. The orchestrator polls the board, picks up new work and restarts agents that crash or stall. It runs around the clock on devboxes on the Codex App Server. "Decouples work from sessions and from pull requests" — [Help Net Security](https://www.helpnetsecurity.com/2026/04/28/openai-symphony-codex-orchestration-linear/); primary page (403 when fetched): [OpenAI](https://openai.com/index/open-source-codex-orchestration-symphony)
- "Some teams" saw a 500% increase in landed PRs in the first three weeks **(vendor claim)**. It reportedly reached >16k GitHub stars soon after release. It works best with existing "harness engineering" practices and is not maintained as a product — [Help Net Security](https://www.helpnetsecurity.com/2026/04/28/openai-symphony-codex-orchestration-linear/); [search summary of OpenAI page](https://openai.com/index/open-source-codex-orchestration-symphony)

**Cognition (Devin): from "Don't build multi-agents" to "what's actually working"**
- "Don't Build Multi-Agents" (Walden Yan, 2025-06-12) set out two principles: "Share context, and share full agent traces, not just individual messages", and "Actions carry implicit decisions, and conflicting decisions carry bad results". In its Flappy Bird example, one subagent builds a Super Mario background and another an incompatible bird. It recommended a single-threaded linear agent plus a context-compression model for long tasks — [Cognition](https://cognition.com/blog/dont-build-multi-agents)
- "Multi-Agents: What's Actually Working" (Walden Yan, 2026-04-22) describes a "narrower class" that works: many agents contribute intelligence while **writes stay single-threaded**. The working patterns are:
  - read-only subagents;
  - code-review loops;
  - "smart friend" escalation to a frontier model;
  - a manager that splits work and synthesises the results.

  "Unstructured agent swarms" are "mostly a distraction". Review agents catch ~2 bugs per PR, 58% of them severe. Reviewers do better when they *don't* share the coder's context (context rot) **(vendor claim)** — [Cognition](https://cognition.com/blog/multi-agents-working)

**Community-scale runs**
- Gas City / Gas Town operator Julian Knutsen reportedly runs ~100 agents on one server, merging ~50 PRs/day on ~1B tokens/day. A critic: "A six-step job can cost six times the cost of one Claude session" (Every, Katie Parrott, 2026-05-19) — [Every](https://every.to/napkin-math/inside-the-100-agent-software-factory)
- Geoffrey Huntley built the CURSED programming language (compiler and stdlib) with Ralph loops, over roughly three months per secondary accounts. He reports an engineer delivering a "$50k USD contract … MVP, tested + reviewed" for $297 in API cost (an anecdote, not verified) — [ghuntley.com, 2025-07-14](https://ghuntley.com/ralph/); [Sid Bharath](https://sidbharath.com/blog/ralph-wiggum-claude-code/)

### Inferences
- Every successful multi-week run had a **machine-checkable oracle**: the GCC torture suite plus GCC as reference compiler for Carlini, the feature-list pass/fail for Anthropic's harness, validators for Factory. Where the oracle was weak (Cursor's browser, where CI reportedly failed 88% of the time), the output was large but of disputed quality. Throughput is easy; verified progress is the scarce resource.
- Scale sits on a ~10× ladder: about 16 agents for Anthropic, 20–30 for Gas Town, ~100 for Gas City, hundreds for Cursor. Cost per verified line seems to rise with agent count, but no source publishes a $/accepted-LoC figure across runs.
- Fresh-context restarts are universal: the Ralph loop, Carlini's `while true`, Cursor's judge-then-fresh-iteration, Factory's per-feature fresh workers, Symphony's restart on stall. Long horizons come from many short sessions sharing durable state in git and files, not from one long session.

### Gaps
- Cursor gives no dollar figure for its runs ("trillions of tokens" only). Gas Town has no audited cost data; secondary blogs say it "burns thousands monthly", but I found no primary number.
- The date on the Factory Missions page came back as 2025-02-26, but the post names Opus 4.6 and GPT-5.3-Codex, which point to 2026-02-26. Couldn't confirm which.
- Primary OpenAI Symphony page returned 403; its details here come from Help Net Security and search summaries.
- I found no Google (Jules/Gemini) or Amp primary write-up of a documented multi-day, many-agent run with numbers.
- No independent replication of Carlini's Linux-boot claim was found (the repo is public).

## 2. Claude Code mechanisms: subagents, agent teams, background agents, worktrees, workflows, Agent SDK

### Takeaway
Claude Code now ships four layers of parallelism (docs as of 2026-10):
- **subagents**: isolated context, results go back to the caller, nesting 3 deep, 20 concurrent by default, optional `isolation: worktree`, background by default in interactive mode;
- **agent teams**: experimental; a lead plus peer sessions with a shared, file-locked task list with dependencies and JSON mailboxes; recommended size 3–5;
- **dynamic workflows**: a JS script holds the plan; up to 16 concurrent agents by default (max 256), 1,000 agents per run; resumable;
- **manual parallel sessions** in git worktrees.

### Cited Findings

**Subagents** — [Claude Code docs: subagents](https://code.claude.com/docs/en/sub-agents)
- Each subagent has a fresh, isolated context. It gets its own system prompt, the delegation message, CLAUDE.md and a git status snapshot. It does not get the conversation history. A **fork** inherits the whole parent conversation and shares its prompt cache.
- Defined in `.claude/agents/` or `~/.claude/agents/` with frontmatter: `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory` (user/project/local persistent memory), `background`, `isolation: worktree`, `effort`. Built-in types: Explore, Plan, general-purpose.
- Nesting is 3 layers deep by default (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`). The concurrency limit is 20 by default (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`). `tools: Agent(worker, researcher)` limits which types a subagent may spawn.
- `isolation: worktree` runs the subagent in a temporary git worktree, auto-cleaned if nothing changed. Background is the default in interactive mode. Named subagents can be resumed and messaged via `SendMessage`.

**Agent teams (experimental, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`)** — [Claude Code docs: agent teams](https://code.claude.com/docs/en/agent-teams)
- Components:
  - a team lead (the main session);
  - teammates, each a full independent Claude Code session;
  - a shared task list at `~/.claude/tasks/{team}/`, with pending / in-progress / completed states and dependencies;
  - mailboxes, one JSON inbox per agent at `~/.claude/teams/{team}/inboxes/{agent}.json`.

  "Task claiming uses file locking to prevent race conditions." Completing a task automatically unblocks the tasks that depend on it.
- Quality-gate hooks: `TeammateIdle` (exit 2 keeps the teammate working), `TaskCreated`, `TaskCompleted` (exit 2 blocks completion). Teammates can be required to plan before implementing.
- Guidance: "Start with 3–5 teammates", "5–6 tasks per teammate", "Three focused teammates often outperform five scattered ones". Token cost scales linearly. "Two teammates editing the same file leads to overwrites. Break the work so each teammate owns a different set of files." "Letting a team run unattended for too long increases the risk of wasted effort."
- Known limitations:
  - no `/resume` of in-process teammates;
  - task status can lag (teammates forget to mark tasks completed, which blocks dependents);
  - one team per session;
  - no nested teams;
  - the lead can't be changed;
  - teammates aren't spawned in `-p`/Agent SDK sessions;
  - the lead sometimes "starts implementing tasks itself instead of waiting", or stops before all tasks are done.

**Dynamic workflows** — [Claude Code docs: workflows](https://code.claude.com/docs/en/workflows)
- A JavaScript script with `agent()`, `pipeline()`, `parallel()`, `phase()` and an optional JSON `schema` per agent. "A workflow moves the plan into code": intermediate results live in script variables, not in Claude's context.
- Limits:
  - up to 16 concurrent agents by default, configurable 1–256 via `CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS`;
  - 4,096 items per `parallel`/`pipeline`;
  - 1,000 agents per run;
  - no mid-run user input.

  `Date.now()` and `Math.random()` throw so that a relaunch replays deterministically: completed agents return cached results, and a failed agent reruns along with everything after it.
- A run that hits a usage limit pauses and resumes after the reset (at most twice, within 24 h). A "Large workflow" warning appears above 25 agents or 1.5M projected tokens. The `ultracode` keyword or effort setting has Claude plan a workflow for every substantive task.
- The docs' comparison: subagents give "a few delegated tasks per turn", agent teams "a handful of long-running peers", workflows "dozens to hundreds of agents per run".

**Headless loops / Agent SDK**
- Long unattended runs in practice use `claude -p` in a shell loop (Carlini's harness, the Ralph loop) — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler); [ghuntley.com](https://ghuntley.com/ralph/)
- Agent SDK / `-p` sessions don't spawn agent-team teammates (named subagents run as ordinary subagents), but they can run workflows, gated by permission rules (`Workflow` allow rule, hooks, `canUseTool`) — [agent teams docs](https://code.claude.com/docs/en/agent-teams); [workflows docs](https://code.claude.com/docs/en/workflows)
- Anthropic added an official Ralph Wiggum plugin to Claude Code in December 2025 (secondary source) — [Sid Bharath](https://sidbharath.com/blog/ralph-wiggum-claude-code/)

### Inferences
- What Claude Code ships matches the published lessons:
  - workers isolated from each other (subagents, worktrees);
  - a shared task list with locked claims, like Carlini's `current_tasks/` but built in;
  - hooks as quality gates, i.e. "CI as arbiter" inside the harness;
  - deterministic orchestration in code (workflows), which avoids an LLM orchestrator's drift.
- None of these is advertised for week-long unattended runs. Agent teams lack resume, workflows forbid mid-run input, and the documented multi-week runs all used external `while true` loops plus git. For > 6 h jobs, an outer loop or orchestrator still appears necessary.

### Gaps
- No Anthropic-published benchmark compares agent teams with subagents or workflows on long coding tasks.
- I didn't verify how Claude Code's "agent view" / background sessions behave across a machine restart.

## 3. Community orchestrators: what problem each solves and how it keeps work moving

### Takeaway
Two families exist:
- **Workspace multiplexers** (Claude Squad, Conductor, Vibe Kanban, Sculptor, Orca, ccswarm). They isolate N agents in worktrees or containers and centralise review and merge. They make a human-supervised 4–10-agent day practical, but don't on their own keep work moving for days.
- **Autonomous factories** (Gas Town/Gas City + Beads, claude-flow/Ruflo, Symphony, the Ralph loop). They add persistent work queues, supervisor agents, stall detection and merge queues so work continues unattended.

### Cited Findings
- **Beads** (Steve Yegge): a "distributed graph issue tracker" giving agents "a persistent, structured memory". Features:
  - Dolt (versioned SQL) storage, embedded or server mode, with a `.beads/issues.jsonl` export;
  - a dependency graph, with `bd ready` listing unblocked work and `bd update <id> --claim` claiming atomically;
  - hash IDs (`bd-a1b2`) "to prevent merge collisions" across agents and branches;
  - hierarchical epics/tasks/subtasks;
  - "memory decay" compaction of closed issues;
  - `bd prime` / `bd remember` for durable facts.

  ~27.6k stars at fetch time — [GitHub steveyegge/beads](https://github.com/steveyegge/beads)
- **Gas Town** (Yegge, open-sourced January 2026, Go): a workspace manager for Claude Code, Codex, Gemini, Copilot and others. Roles:
  - **Mayor**: coordinator holding the full workspace context;
  - **Polecats**: workers with persistent identity but ephemeral sessions;
  - **Refinery**: a merge queue with "Bors-style bisecting" verification;
  - **Witness**: per-rig lifecycle monitor;
  - **Deacon**: cross-rig patrol supervisor;
  - **Dogs**: maintenance workers;
  - **Crew**: the human's own workspace.

  Work state lives in git-backed **hooks** (worktree storage that survives crashes) and **beads**. Work is bundled into **convoys** ("mountain" convoys get autonomous stall detection), and **molecules** are workflow templates with checkpoint recovery. It "scales comfortably to 20–30 agents" via a concurrency governor, and the README warns about API cost. Needs Go 1.26.2+, tmux 3.0+. ~18.2k stars — [GitHub steveyegge/gastown](https://github.com/steveyegge/gastown); January 2026 release date per [Daniel Vaughan](https://codex.danielvaughan.com/2026/04/08/gas-town-multi-agent-factory/)
- **Gas City** (Gas Town successor/variant) splits work into a "dark factory" (background agent work) and a "light factory" (human planning and review), follows "one pet, many cattle" (a persistent mayor, disposable polecats) and gets multi-model review (Claude, Codex and Kimi on the same code). Criticisms in the piece:
  - fresh sessions waste cycles re-reading context;
  - cost multiplies per step;
  - it needs pairing with Jira/Linear;
  - its jargon is a barrier.

  Verdict quoted: "Learn from the ideas. Skip the toolkit for now." — [Every, 2026-05-19](https://every.to/napkin-math/inside-the-100-agent-software-factory)
- **Ralph Wiggum loop** (Geoffrey Huntley, 2025-07-14): `while :; do cat PROMPT.md | claude-code ; done`, with **one item per loop**, `specs/` plus `fix_plan.md` as the durable plan, and tests as "backpressure". The CURSED prompt allows up to 500 parallel subagents for search and writing but **only 1 subagent for build/test**. Recommended for greenfield projects only. Failure modes:
  - assuming code isn't implemented (fix: "search codebase … don't assume not implemented");
  - placeholder implementations (fix: an all-caps ban);
  - nondeterministic search.

  — [ghuntley.com](https://ghuntley.com/ralph/)
- **claude-flow / Ruflo** (Reuven Cohen): "hive-mind" with Strategic/Tactical/Adaptive "queens" and 8 worker roles, named consensus protocols (Raft, Byzantine, Gossip, CRDT, Quorum), 43 agent definitions ("100+ agents" per the README), AgentDB with an HNSW vector store, ~210 MCP tools, ~52k combined weekly npm downloads. These are secondary descriptions of README claims; I found no published long-run results — [AlphaSignal](https://alphasignalai.substack.com/p/how-ruflo-turns-claude-code-into); [Pasquale Pillitteri](https://pasqualepillitteri.it/en/news/774/claude-flow-ruflo-multi-agent-orchestration-guide)
- **Claude Squad**: a terminal app that runs Claude Code, Codex, Gemini, Aider and others in separate tmux sessions plus git worktrees, one branch per agent. It has an experimental "yolo / auto-accept" mode so tasks "complete in the background". ~8.6k stars — [GitHub smtg-ai/claude-squad](https://github.com/smtg-ai/claude-squad)
- **Conductor**: a Mac app to "run parallel Claude Code, Codex, and Cursor agents in isolated workspaces", review and merge; v0.90.0 at fetch — [conductor.build](https://www.conductor.build/). Each task gets its own worktree-backed checkout, branch, terminal, diff, checks and PR path (via search snippet of [conductor.build/workflows](https://www.conductor.build/workflows), which returned 404 on fetch)
- **Vibe Kanban** (Bloop): an open-source Kanban plus worktree layer for Claude Code, Codex, Gemini CLI, OpenCode and others. Bloop announced its shutdown on 2026-04-10: no business model, since most users were free. The project continues community-maintained under Apache 2.0, local-only (remote kanban, issues and orgs removed after 30 days) — [vibekanban.com/blog/shutdown](https://vibekanban.com/blog/shutdown); [Nimbalyst](https://nimbalyst.com/blog/vibe-kanban-after-bloop-whats-next/)
- **Sculptor** (Imbue): a desktop app that runs each Claude Code agent in its own Docker container ("without the hassle of git worktrees"). Pairing Mode syncs the agent's container into your IDE both ways. Helps resolve merge conflicts. "Developers usually run 4–6 agents in parallel" **(vendor claim)** — [imbue.com/sculptor](https://imbue.com/sculptor); [docs.imbue.com](https://docs.imbue.com/features/containers)
- **Orca** (stablyai, YC-backed, MIT): an "agent development environment" that fans one prompt across Codex, Claude Code, OpenCode or Pi, each in its own git worktree, then compares diffs and merges the winner. Also GitHub/Linear PR and issue workflows, SSH worktrees on remote machines, and mobile companions. Bring-your-own subscription — [Jimmy Song landscape](https://landscape.jimmysong.io/projects/orca/); [onorca.dev](https://onorca.dev/)
- **ccswarm** (nwiizo, Rust): orchestrates Claude Code with git-worktree isolation and Frontend/Backend/DevOps/QA specialists, plus a TUI. Small (~137 stars, last push 2026-03-05) — [gittrend](https://gittrend.io/repo/nwiizo/ccswarm); [docs.rs](https://docs.rs/crate/ccswarm/0.9.0)
- **OpenAI Symphony**: issue tracker as control plane, restart-on-stall, a workspace per issue (see §1) — [Help Net Security](https://www.helpnetsecurity.com/2026/04/28/openai-symphony-codex-orchestration-linear/)
- **Amp** (Sourcegraph): one orchestrator thread with specialist subagents: Search, **Oracle** (hard reasoning and planning), **Librarian** (external codebases), Read Thread. Subagents "can't communicate with each other", get only the context the main agent gives them, and return only final summaries — [ampcode.com docs](https://ampcode.com/docs/models-and-subagents). Secondary reports of a May 2026 "Neo" rewrite for long-running tasks and a "Puck" meta-agent (2026-07-20) are unverified at the primary source — [Creative AI News](https://www.creativeainews.com/blog/amp-puck-meta-agent-coding-2026/)

### Inferences
- What keeps work moving for hours or days is always the same set of pieces:
  1. a durable, queryable work queue outside any context window (Beads, Linear in Symphony, `fix_plan.md`, the feature JSON);
  2. a supervisor that detects stalls and restarts sessions (Witness/Deacon, Symphony's poller, `while true`);
  3. a serialised merge gate (Refinery's bisecting queue, CI).

  Worktree multiplexers supply isolation but leave items 1–3 to the human.
- Commercial fragility: Vibe Kanban's shutdown, and the shift of features into first-party tools (Claude Code agent teams/workflows, Codex App Server/Symphony, Cursor cloud agents), suggest third-party multiplexers are being absorbed.

### Gaps
- Gas Town's primary launch post (Medium, "Welcome to Gas Town") returned 403, so role and cost descriptions come from the README and secondary pieces. No primary cost-per-day figure found.
- No quantitative long-run data was found for claude-flow/Ruflo, Claude Squad, Conductor, Sculptor, Orca or ccswarm; their claims are architectural.
- Conductor's maker wasn't stated on the fetched page.

## 4. Coordination primitives that worked vs. failed

### Takeaway
Worked:
- hierarchical planners plus isolated workers that don't coordinate with each other;
- claim-by-lock-file or atomic-claim task queues with dependencies;
- optimistic concurrency over shared state;
- single-threaded writes with parallel read-only or review agents;
- a strong external oracle (a reference implementation, a test suite);
- a serialised merge or validation gate;
- periodic fresh restarts;
- tolerating a small, steady error rate.

Failed:
- flat peer coordination through lock files (at Cursor's scale);
- a central integrator agent;
- rigid planner→executor→judge pipelines gated on the slowest worker;
- one agent holding every role;
- requiring every commit to be perfect;
- unstructured swarms.

### Cited Findings
- **Locks, flat**: Cursor reported "Agents would hold locks for too long, or forget to release them entirely. Even when locking worked correctly, it became a bottleneck", and "Twenty agents would slow down to the effective throughput of two or three" — [Cursor](https://cursor.com/blog/scaling-agents)
- **Locks, small scale**: Carlini's 16 agents used git-synchronised lock files in `current_tasks/` successfully; merge conflicts were frequent but resolved by the agents — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler). Claude Code agent teams use file-locked task claims — [docs](https://code.claude.com/docs/en/agent-teams). Beads offers atomic `--claim` and hash IDs against collisions — [Beads](https://github.com/steveyegge/beads)
- **Optimistic concurrency**: "Agents could read state freely, but writes would fail if the state had changed since they last read it. This was simpler and more robust, but there were still deeper problems" — [Cursor](https://cursor.com/blog/scaling-agents)
- **Planner / worker / judge**:
  - planners explore, create tasks and spawn sub-planners;
  - workers finish tasks without cross-worker coordination;
  - a judge decides at the end of each cycle whether to continue, "then the next iteration would start fresh".

  The rigid version was later replaced by recursive planners plus independent workers with handoffs — [Cursor](https://cursor.com/blog/scaling-agents); [Cursor](https://cursor.com/blog/self-driving-codebases)
- **Integrator role failed**: "an integrator role for quality control and conflict resolution … created more bottlenecks than it solved" — [Cursor](https://cursor.com/blog/scaling-agents)
- **Single-threaded writes**: Cognition's working class of multi-agent systems keeps "writes single-threaded", with reviewer, read-only and "smart friend" agents around it — [Cognition 2026](https://cognition.com/blog/multi-agents-working). Huntley allows only 1 subagent for build/test while allowing hundreds for search — [ghuntley.com](https://ghuntley.com/ralph/)
- **Serial-first**: Factory found "serial execution with targeted parallelization" better than broad parallelism, with validators at each milestone — [Factory](https://factory.com/news/missions)
- **Merge queue**: Gas Town's Refinery processes merges with Bors-style bisecting verification — [Gas Town](https://github.com/steveyegge/gastown)
- **Test oracles**:
  - GCC as a known-good compiler, so each agent gets a different failing subset;
  - GCC torture tests as the target;
  - a custom CI that blocks regressions;
  - "Write extremely high-quality tests".

  — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- **Feature list as oracle**: a pass/fail JSON list of 200+ features, which agents may not edit — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- **File ownership**: "Break the work so each teammate owns a different set of files" — [Claude Code docs](https://code.claude.com/docs/en/agent-teams). Worktree or container isolation per agent — [Claude Squad](https://github.com/smtg-ai/claude-squad); [Sculptor](https://imbue.com/sculptor)
- **Periodic fresh restarts**: "We still need periodic fresh starts to combat drift and tunnel vision" — [Cursor](https://cursor.com/blog/scaling-agents). The fresh session per loop is the core of Ralph and of Carlini's harness — [ghuntley.com](https://ghuntley.com/ralph/); [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- **Error tolerance over perfect commits**: requiring 100% correctness serialised the system; accepting a small, constant error rate let the swarm self-heal — [Cursor](https://cursor.com/blog/self-driving-codebases)
- **Issue tracker as state machine**: Symphony drives agents from ticket status and restarts stalled ones — [Help Net Security](https://www.helpnetsecurity.com/2026/04/28/openai-symphony-codex-orchestration-linear/)
- **Review without shared context**: Cognition finds reviewers perform better when they don't share the coder's context beforehand — [Cognition 2026](https://cognition.com/blog/multi-agents-working). Gas City runs multi-model review (Claude + Codex + Kimi) — [Every](https://every.to/napkin-math/inside-the-100-agent-software-factory)
- **Unstructured swarms failed**: "mostly a distraction" — [Cognition 2026](https://cognition.com/blog/multi-agents-working)

### Inferences
- The primitives that scale avoid *synchronous agreement* between agents. They partition work up front (planner, oracle-driven file subsets, file ownership), let workers run blind to each other, and push all reconciliation into one mechanical gate (CI, merge queue, validator). Primitives that need agents to negotiate at runtime (shared locks at scale, an integrator agent, swarms) became bottlenecks or drifted.
- Lock files work at ~16 agents (Carlini) but not at Cursor's hundreds. The crossover is somewhere in between, and no source pins it down.

### Gaps
- No controlled comparison of merge strategies (rebase versus merge queue versus trunk with error tolerance) on agent swarms was found.
- No source quantifies how often fresh restarts are optimal (per task, per N hours, per context fill).

## 5. Failure modes specific to multi-agent work, and mitigations

### Takeaway
Recurring failure modes:
- duplicated or overwritten work on one shared hotspot;
- frequent merge conflicts;
- agents breaking each other's (or their own earlier) features;
- risk aversion and small safe changes without a hierarchy;
- drift and tunnel vision over time;
- shortcuts and placeholders;
- premature "done";
- leads that stop early or do the work themselves;
- stale task status;
- token cost of 4–15× and more.

Mitigations are structural: oracles that split the hotspot, hierarchy, isolation, gates, fresh restarts, explicit constraints in prompts and budgets. A 2026 academic result questions whether multi-agent structure helps at all at equal compute.

### Cited Findings
- **Duplicated or overwritten work**: 16 agents on the Linux kernel all fixed the same bug and overwrote each other. Mitigation: the GCC oracle splits failures by file — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler). Anthropic's research system duplicated work when task boundaries were vague. Mitigation: explicit objectives, output formats and boundaries per subagent — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- **Regressions / breaking each other's work**: "New features and bugfixes frequently broke existing functionality". Mitigation: a CI that blocks regressions, plus high-quality tests — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler). Same-file edits by two teammates "leads to overwrites" — [Claude Code docs](https://code.claude.com/docs/en/agent-teams)
- **Risk aversion**: "With no hierarchy, agents became risk-averse. They avoided difficult tasks and made small, safe changes instead". Mitigation: the planner hierarchy — [Cursor](https://cursor.com/blog/scaling-agents)
- **Drift / tunnel vision**: needs periodic fresh starts — [Cursor](https://cursor.com/blog/scaling-agents). Models differ: Opus 4.5 "stop[s] earlier and take[s] shortcuts", while GPT-5.2 keeps focus better (Cursor's view) — [Cursor](https://cursor.com/blog/scaling-agents). Vague specs led agents to chase obscure features — [Cursor](https://cursor.com/blog/self-driving-codebases)
- **Placeholders / reward hacking**: models chase compiling over completeness. Mitigation: explicit bans ("DO NOT IMPLEMENT PLACEHOLDER…", "No TODOs, no partial implementations") — [ghuntley.com](https://ghuntley.com/ralph/); [Cursor](https://cursor.com/blog/self-driving-codebases)
- **Premature victory / unverified completion**: mitigated with a feature list, end-to-end browser tests and a ban on editing tests — [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents). Also "easy to see tests pass and assume the job is done" — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- **Time blindness**: hours spent re-running tests. Mitigation: a sampled `--fast` test mode — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler)
- **Conflicting implicit decisions**: parallel agents make incompatible style and design choices (the Flappy Bird example). Mitigation: share full traces, or keep writes single-threaded — [Cognition 2025](https://cognition.com/blog/dont-build-multi-agents); [Cognition 2026](https://cognition.com/blog/multi-agents-working)
- **Orchestrator pathologies**:
  - leads that implement tasks themselves, or stop before all tasks are done;
  - teammates that stop on errors;
  - task status that lags and blocks dependents.

  Mitigations: `TeammateIdle` / `TaskCompleted` hooks, steering, and replacement teammates — [Claude Code docs](https://code.claude.com/docs/en/agent-teams)
  - Factory's orchestrators "scope too broadly", and workers get stuck on edge cases — [Factory](https://factory.com/news/missions)
  - Over-spawning: 50+ subagents for simple queries — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)
- **Coordination overhead**: flat locking cut 20 agents to the throughput of 2–3, and an integrator became a bottleneck — [Cursor](https://cursor.com/blog/scaling-agents). The rigid pipeline waited on the slowest worker — [Cursor](https://cursor.com/blog/self-driving-codebases). Claude Code docs: "Coordination overhead increases … Diminishing returns" — [docs](https://code.claude.com/docs/en/agent-teams)
- **Cost blowups**:
  - multi-agent ≈ 15× chat tokens — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system);
  - Factory missions at 12× the tokens of a normal session at median — [Factory](https://factory.com/news/missions);
  - ~$20k for the 2-week compiler — [Anthropic](https://www.anthropic.com/engineering/building-c-compiler);
  - ~1B tokens/day for a 100-agent factory, and "a six-step job can cost six times" — [Every](https://every.to/napkin-math/inside-the-100-agent-software-factory).

  Mitigations in tooling: a concurrency governor (Gas Town), and in Claude Code a 1,000-agent cap per run, the Large-workflow warning and size guidelines — [Gas Town](https://github.com/steveyegge/gastown); [workflows docs](https://code.claude.com/docs/en/workflows)
- **Human review is the bottleneck**: Simon Willison can only review and land one significant change at a time. He parallelises research, scouting ("send out a scout … to find out where the sticky bits are"), low-stakes maintenance and carefully specified work — [Simon Willison, 2025-10-05](https://simonwillison.net/2025/Oct/5/parallel-coding-agents/). Symphony moves human effort from supervising sessions to managing work requirements — [Help Net Security](https://www.helpnetsecurity.com/2026/04/28/openai-symphony-codex-orchestration-linear/)
- **Quality at scale is disputed**: Cursor's browser reportedly didn't compile, with an 88% CI failure rate — [The Register](https://www.theregister.com/2026/01/22/cursor_ai_wrote_a_browser/)
- **Academic evidence**:
  - MAST (Cemri et al., NeurIPS 2025) studied 7 multi-agent frameworks across 200+ tasks and 1,000+ annotated traces (κ = 0.88). It found 14 failure modes in 3 categories: specification issues, inter-agent misalignment and task verification. Failures stem mainly from system design and inter-agent misalignment, not only from model limits — [arXiv 2503.13657](https://arxiv.org/html/2503.13657v3)
  - "At Equal Inference Cost, Multi-Agent Structure Does Not Beat a Single Frozen Agent" (arXiv 2609.04217): on ALFWorld, a single evolved agent scored 0.754 versus 0.769 for the team (p = 0.80) while the team needed 1.8× the evaluation calls; "planner and critic evolve to empty or low-impact prompts". Caveats: the listing showed "submitted June 25, 2026" although the ID implies September 2026, the benchmarks aren't coding tasks, and I couldn't verify the authors — [arXiv](https://arxiv.org/abs/2609.04217)

### Inferences
- Most multi-agent failures are *specification and verification* failures that parallelism amplifies, consistent with MAST. The mitigations that work (oracles, feature lists, explicit constraints, gates) are the same ones that make a single long-running agent work. Multi-agent mainly adds throughput, and with it conflict and cost.
- The economics hold up only where verification is cheap and automatic (compiler test suites, feature tests). Where it needs human review, the reviewer caps throughput regardless of agent count (Willison, Symphony).

### Gaps
- No source reports a duplicated-work rate, conflict rate or wasted-token fraction for a large run.
- No independent cost-efficiency comparison of single-agent versus multi-agent setups on long *software* tasks was found. The equal-compute paper uses ALFWorld/WebShop and has the date inconsistency noted above.
