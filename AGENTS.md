# Agent instructions: Full Circle kit repository

This repository is the kit itself (skills, rules, scripts), not an app.

## Rule 1: original and standalone

- Every file is written new for this kit. Nothing is copied or adapted from another codebase.
- Do not name any other company, product or private library, except the public open-source projects the kit is built on (React, Next.js, MUI, MUI X and the libraries in the stack).
- `node scripts/term-check.mjs --all` must pass. The pre-commit and commit-msg hooks and CI enforce it.

## Writing rules and skills

- Every rule cites an official source at a pinned version (see `rules/sources.lock.json`). Pinned local clones: Material UI v9.6.0, MUI X v9.19.0, Next.js v16.5.1.
- Skills read the project profile (`.claude/kit/profile.yaml`) instead of assuming a stack.
- Kit scripts use only Node built-ins, so the plugin works without `npm install`.
- Keep `SKILL.md` short; move detail into the skill's `references/` folder.

## Commands

- `npm test`: the kit's tests (Node built-in test runner, no dependencies).
- `npm run check-profile`: check the example profile.
- `npm run term-check`: Rule 1 check over the whole repo.
- `npm run hooks`: enable the git hooks after cloning.
