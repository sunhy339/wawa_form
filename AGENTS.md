# Mini Form Agent Guide

## Project

Mini Form is a React + Vite dollwear design workbench with a CommonJS-compatible Node backend proxy. The product turns fashion references into realistic dollwear images and stores local projects and assets.

## Commands

- `npm run dev`: start the Vite frontend on port 5173.
- `npm run build`: build the React frontend.
- `node server.cjs`: start the backend proxy on port 3000 with image API environment variables.

## Agent skills

### Issue tracker

Work items live as local Markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository. Read `GLOSSARY.md` and relevant ADRs in `docs/adr/` before changing domain terminology or making architectural decisions. See `docs/agents/domain.md`.

## Working rules

- Keep the frontend in `src/` and use React state for interaction state.
- Keep image generation credentials in environment variables; never write keys into source files.
- Preserve the backend endpoints in `server.cjs` when changing the frontend.
- Run `npm run build` after frontend changes.
- Keep generated local assets under `assets-data/`; they are local runtime data and are not committed.
- Use the existing design tokens and Lucide icons for UI changes.
