# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Install all workspace dependencies
pnpm install

# Run test pipeline (dry-run — renders prompts, no API calls)
pnpm --filter @custom-newsletter/test test:dry [disciplineId]

# Run test pipeline (live — calls Perplexity + Claude, saves to lib/test/.test-output/)
pnpm --filter @custom-newsletter/test test [disciplineId]

# Type-check all workspaces
pnpm --recursive tsc --noEmit

# Type-check a single workspace
pnpm --filter @custom-newsletter/engine tsc --noEmit
```

Valid discipline IDs: `web_frontend`, `web_backend`, `data_engineering`, `cloud_devops`, `quality_engineering`, `ios`, `android`

## Architecture

Weekly newsletter pipeline: EventBridge cron → Orchestrator Lambda fans out one Worker Lambda per engineering discipline → each Worker runs Perplexity search → Claude Haiku MDX format → GitHub commit → triggers Next.js SSG deploy to S3/CloudFront.

### Workspace layout

| Workspace | Package | Contents |
|---|---|---|
| `lib/engine` | `@custom-newsletter/engine` | Lambda handlers, disciplines registry, Perplexity client, Anthropic client, Nunjucks renderer, templates |
| `lib/infra` | `@custom-newsletter/infra` | Pulumi (`index.ts`) and Terraform (`main.tf`) — both manage the same AWS resources |
| `lib/test` | `@custom-newsletter/test` | `test-local.ts` CLI runner — exercises the full engine pipeline locally without GitHub commits |

### Engine internals (`lib/engine/src/`)

- **`disciplines.ts`** — `DISCIPLINES` registry (`Record<string, Discipline>`): the 7 engineering tracks with their topic arrays used to parameterize prompts
- **`perplexity.ts`** — `runPerplexitySearch()`: calls Perplexity's chat completions API, returns `SearchResultItem[]`
- **`anthropic.ts`** — `formatWithClaude()`: calls Claude Haiku, returns MDX string
- **`renderer.ts`** — `PromptRenderer` class: resolves discipline-specific or base Nunjucks templates, renders search and format prompts. `TEMPLATE_OVERRIDES` maps discipline IDs to per-kind template filenames; anything not listed falls back to `base.njk`
- **`lambda.ts`** — `orchestratorHandler` (fan-out) and `workerHandler` (full pipeline per discipline). Also imports `commitMdxToGitHub` from `./github` — **this file does not exist yet** and must be implemented before Lambda deployment works
- **`templates/search/base.njk`** — Perplexity prompt template; discipline-specific templates extend this and override the `podcast_sources` block
- **`templates/format/base.njk`** — Claude Haiku MDX formatting prompt; no discipline-specific overrides

### Template resolution

`PromptRenderer` resolves templates as `{kind}/{override}` or `{kind}/base.njk`. The `templatesDir` defaults to `path.resolve(__dirname, "templates")` — i.e. co-located with the source at `lib/engine/src/templates/`.

### Generated output structure

Workers commit MDX to the blog repo at `content/newsletters/{disciplineId}/{endDate}.mdx`. The GitHub Actions workflow (`.github/workflows/deploy-blog.yml`) triggers on those paths and deploys the Next.js SSG build.

## Adding a New Discipline

1. Add an entry to `lib/engine/src/disciplines.ts` → `DISCIPLINES`
2. Create `lib/engine/src/templates/search/{disciplineId}.njk` extending `base.njk` and overriding the `podcast_sources` block
3. Add an entry to `TEMPLATE_OVERRIDES` in `lib/engine/src/renderer.ts`
4. Create the corresponding Next.js route in the blog repo

## Missing piece

`lib/engine/src/github.ts` — exports `commitMdxToGitHub(filePath, mdxContent, commitMessage, config)` returning `{ sha, url }`. Should use the GitHub Git Data API to create/update a file on the configured branch.
