# Contributing

Thanks for helping. Pull requests are welcome: fixes, Linux and macOS support, new Docu tabs sections.

## Before you open one

- Run the tests: `node mods/docugate/goals.test.mjs` and `node mods/docugate/alarms.test.mjs`.
- Run `herdr-app check mods/<name>` for each mod you changed.
- Say in the PR what you tested, and on which system.

## Please leave alone

- `mods/docugate/VERSION`. Installs update themselves when it goes up, so a merged change reaches every
  user within a day. A maintainer raises it after merging and testing. The PR check fails if it changes.

## What gets a careful review

These run on people's computers, so changes here are read line by line:

- `mods/docugate/alarms.mjs`: it holds the DocuGate sign-in, talks to trydocugate.site and writes `.env` files.
- `install.mjs`: it copies files into the person's Herdr folder.
- Any `exec`, `run("tab.new", ...)` or network call in a mod.

Never print, log or show a key or token. Keys stay in `alarms.mjs`; the panel sees names and the last 4 characters.

## Where the code lives

This repository is published from the DocuGate repository (`docuterm/pack`). A merged PR is copied back there,
so it is not lost on the next publish.

## Licence

By contributing you agree your work is licensed under the Apache License 2.0 (see LICENSE).
