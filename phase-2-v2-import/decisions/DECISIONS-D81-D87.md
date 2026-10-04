# Stack evaluation: design decisions D81 to D87

The v2 Import builds. Taken from the evaluation's DECISIONS.md, which also
holds D1 to D80 ([`../../phase-1-todo-tables/DECISIONS.md`](../../phase-1-todo-tables/DECISIONS.md)).

- **D81 — Display column and key column (owner, Q79).** "Title column" is
  renamed **display column**: what a record shows as, which needn't be unique.
  New optional **key column**, the owner's term used with everyone: one per
  table, required and unique, the default match for imports and what links
  match when a value is pasted or typed. The hidden id stays the real key.
  Added to change 08 (S31). The owner chose the proposed review order: hands-on
  spec review at 07, side by side, first; the comparison report after.
  (Owner, 2026-09-30)

- **D82 — How we think about requirements (owner, 2026-09-30).** The levels
  are area → feature → requirement → scenario. Traditional function points map
  onto them: a screen, big action, report or business rule becomes a
  requirement. Requirement text is a summary for people; only scenarios are
  enforced. CSV and Excel import are one feature. A change folder may hold
  research.md, prototype.html and data-model.md. The data model uses plain
  words, or standard database types, never ORM syntax. Tasks are vertical
  slices, each ending with "Try it:". No requirement tags for now. The rules
  for agents live in spec/openspec/config.yaml; SPEC-CONVENTIONS.md explains
  them. Draft is pending the owner's review.

- **D83 — The v2-rewrite branch (owner, 2026-09-30).** The featherbase repo
  gets an orphan branch, `v2-rewrite`, that grows only with matured, approved
  artifacts:
  1. install OpenSpec;
  2. the spec conventions;
  3. then, per approved change: its spec, the chosen stack's accepted
     implementation as one squashed commit linking its verification record,
     and an archive step;
  4. an ADR for the stack choice.

  `main` stays today's Featherbase until v2-rewrite replaces it; the old main
  is then kept as an archive. For now the branch is local only, in
  featherbase/.claude/worktrees/v2-rewrite; pushing is the owner's call.
  Commits so far: 50de11e (install OpenSpec 1.13.2) and 0f9f939 (how we write
  specs). The top level is named domain (also called area or module).

- **D84 — V2 builds from scratch (owner, 2026-10-02).** Elysia and AdonisJS
  each build the v2-rewrite Import change from scratch, in parallel:
  - the checkouts are featherbase-stack-implementations/v2-elysia (branch
    v2/elysia) and v2-adonis (branch v2/adonis), from e6c0fd4, with push
    disabled;
  - each has its own database (fb2_elysia, fb2_adonis);
  - the builders are Opus sub-agents;
  - scope: the Import change plus a thin foundation, with no grid editing;
  - framework-native, deep modules, design.md first;
  - the coordinator reviews each design, with Fable or Opus reviewers
    depending on quota (the owner's weekly quota resets at 15:30 IST);
  - independent verifiers check after slices 1, 4 and 7.

  The shared brief is templates/V2-BUILD-PROMPT.md. Encore is stopped.

- **D85: The coordinator decides v2 spec questions (owner, 2026-10-02).**
  "If you feel something is the right choice, go ahead … I want to get this
  completed and not have it stopped for any approval from me." While the v2
  Import builds run, the coordinator decides every spec question the
  builders raise and records it in review/import-decisions-2026-10-01.md.
  The amendments are applied to the v2-rewrite spec, and building continues
  without waiting for the owner. Verifier checkpoints stay as a quality gate.
  The provisional answers of V2 are now final.

- **D86: No more Fable (owner, 2026-10-02).** From now on, every reviewer,
  verifier and builder runs on Opus, never Fable. Supersedes D84's Fable or
  Opus choice. The running agents are already Opus builders and finish as
  they are.

- **D87: Loco (Rust) joins the v2 builds (owner, 2026-10-03).** A third
  builder builds the same Import change on Loco 1.2.0, in parallel with the
  other two:
  - the checkout is featherbase-stack-implementations/v2-loco (branch
    v2/loco), from the v2-rewrite commit that folds in the build decisions,
    with push disabled;
  - its database is fb2_loco, with test prefix fb2_loco_t_;
  - the front end is Loco's own client-side option (React + Vite in
    frontend/, types from ts-rs) with shadcn added;
  - it is an Opus builder, with the same brief, design review and
    checkpoints.

  Fairness note: Loco starts from a spec already refined by the other two
  builds' questions. Rust 1.99 was installed with Homebrew rustup, and
  ~/.zshrc puts rustup and ~/.cargo/bin on PATH.

