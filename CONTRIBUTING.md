# Contributing to `google-seo-mcp`

Contributions, bug reports, and new composite SEO workflows are welcome!

## Development Workflow

```bash
npm install
npm run check   # Runs typecheck, eslint, vitest, and tsc build
```

## Guidelines

- Keep dependencies minimal so `npx google-seo-mcp` stays fast.
- Never commit real credentials, service account JSON files, or client domains.
- Add unit tests in `tests/` using mocked `fetch` for any new provider or workflow.
- Gate any write/mutation tool behind `assertWritesAllowed(config, toolName)`.
