---
name: Dependency scan scope
description: Why resolved vulnerabilities can remain visible after the active dependency graph is patched.
---

Dependency audits inspect tracked lockfiles outside the active PNPM workspace, including lockfiles retained in migration-backup directories.

**Why:** A stale npm lockfile kept reporting vulnerable Vite, esbuild, and js-yaml versions even though `pnpm why` and the active lockfile resolved only patched versions.

**How to apply:** When an audit disagrees with the active PNPM graph, search every tracked package lockfile. Remove obsolete backup lockfiles rather than adding redundant overrides to the live workspace.