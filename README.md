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

## Project profile

Each project keeps one profile at `.claude/kit/profile.yaml`. Check it with:

```sh
node <kit>/scripts/profile/check-profile.mjs
```

It validates the file against `schema/profile.schema.json`, catches settings that contradict each other (a paid MUI X package on the community plan, thorough testing without screenshot tests), and compares the profile with the project's `package.json`. Errors exit with code 1, so skills and CI can stop on them.

## Install

```sh
/plugin marketplace add <path-or-git-url-of-this-repo>
/plugin install fc@full-circle
```

## Layout

| Folder | Holds |
|---|---|
| `.claude-plugin/` | Plugin and marketplace manifests |
| `schema/` | `profile.schema.json`, the format of a project profile |
| `examples/` | `profile.yaml`, the default profile `/fc:new` starts from |
| `skills/` | One folder per skill (`SKILL.md` plus references and scripts) |
| `rules/` | Standards packs, `routing.json` and `sources.lock.json` |
| `scripts/` | Kit-level scripts: the Rule 1 term check and the profile checker |
| `evals/` | The reference app with planted defects, used to prove each skill works |
| `docs/` | Design notes for the kit itself |

## Contributing to the kit

Run `npm run hooks` once after cloning, and `npm test` to run the kit's tests (Node 20+, no dependencies). It enables the pre-commit and commit-msg hooks that run the term check; CI runs it again on every push.

## License

MIT
