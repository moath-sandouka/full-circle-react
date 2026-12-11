# Full Circle — React Feature Kit

*From idea to shipped, full circle.*

Full Circle is a set of Claude Code skills and workflows that take a React feature through every step: requirements, design doc, tasks, build, tests, review, ship and write-up. It targets **Next.js (App Router)** with **MUI** and **MUI X**, and adapts to each project through a single profile file.

> Status: phase 1 (foundation). Skills arrive in phase 2.

## Workflows

| Command | From → to |
|---|---|
| `/fc:new` | Empty folder → deployed app |
| `/fc:feature` | Issue → merged, deployed feature with its write-up |
| `/fc:review` | Any change → verified review report, then optional fixes |
| `/fc:doctor` | Drifted setup → kit and rules pinned to current releases |

## Principles

- **Original work.** Everything here is written new for this kit, from the official React, Next.js and MUI documentation.
- **Official sources first.** Rules cite the official docs at a pinned version; the official MUI and Next.js agent skills are installed beside the kit, not copied in.
- **One profile per project.** `.claude/kit/profile.yaml` sets the stack, conventions and testing depth; skills read it instead of guessing.
- **Evidence over opinion.** Reviews report only findings that pass verification, with a mechanical verdict.

## Install

```sh
/plugin marketplace add <path-or-git-url-of-this-repo>
/plugin install fc@full-circle
```

## Layout

| Folder | Holds |
|---|---|
| `.claude-plugin/` | Plugin and marketplace manifests |
| `skills/` | One folder per skill (`SKILL.md` plus references and scripts) |
| `rules/` | Standards packs, `routing.json` and `sources.lock.json` |
| `scripts/` | Kit-level scripts, including the Rule 1 term check |
| `evals/` | The reference app with planted defects, used to prove each skill works |
| `docs/` | Design notes for the kit itself |

## Contributing to the kit

Run `npm run hooks` once after cloning. It enables the pre-commit and commit-msg hooks that run the term check; CI runs it again on every push.

## License

MIT
