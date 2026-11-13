# Run doc — Popcorn Flix Hub (TanStack Start + Vite)

## Reproduce uncommitted artifacts

A fresh worktree needs the following before the server will boot:

1. **Dependencies** — install with the project's package manager (bun is preferred; a
   `bun.lock` is checked in):

   ```bash
   bun install --frozen-lockfile
   ```

   (`node_modules/` must exist — the `vite` binary is resolved from it.)

2. **Env file** — copy `.env` from the main checkout into the worktree root:

   ```bash
   cp "<main checkout>/.env" .env
   ```

   Do not commit it. It contains API keys/URLs the app reads at build/dev time.
   `.env.example` is a safe reference for what it should contain.

3. **Router codegen** — `src/routeTree.gen.ts` is regenerated automatically by the
   TanStack Router plugin on `vite dev` / `vite build` startup. No manual step needed;
   just don't edit it by hand.

## Run the server

```bash
npm run dev     # or: bun run dev
```

- Serves on **http://localhost:5173** by default (Vite's default port).
- If 5173 is taken, Vite will pick the next free port and print it — use that URL.
- For a detached background server (Windows), use the PowerShell recipe from the
  preview activation (Start-Process `npm.cmd` with separate stdout/stderr log files,
  hidden window, and capture the pid).
