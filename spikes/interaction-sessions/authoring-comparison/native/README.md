# AFTERHOURS

A local music discovery fixture using the current Omnishell terminal. No backend, accounts, external fonts, image requests, or widget dependencies.

From this directory:

```sh
./build.sh
./serve.sh
```

Open http://127.0.0.1:4311. Build uses this checkout's pinned Pronto, Omnishell, and Mecha bundle configuration. Source lives in `shell/`; `shell.yaml` links to the canonical `shell.json` so ordinary terminal checks read the same manifest.

Browser checks use the comparison environment's already pinned Playwright:

```sh
node verify.mjs
node mobile-check.mjs
```

[[AUTHOR-REPORT]] describes the authoring process and verification limits.
