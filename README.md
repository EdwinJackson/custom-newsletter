# Engineering Newsletter System

Weekly AI-powered newsletters for each engineering discipline, generated via Perplexity search + Claude Haiku formatting, committed to GitHub, and deployed as an SSG Next.js blog on S3 + CloudFront.

---

## Architecture

```
EventBridge (cron, weekly)
    │
    ▼
Orchestrator Lambda
    │  Fan-out (one invocation per discipline)
    ├──▶ Worker Lambda (web_frontend)
    ├──▶ Worker Lambda (web_backend)
    ├──▶ Worker Lambda (data_engineering)
    ├──▶ Worker Lambda (cloud_devops)
    ├──▶ Worker Lambda (quality_engineering)
    ├──▶ Worker Lambda (ios)
    └──▶ Worker Lambda (android)
              │
              │  Per-worker pipeline:
              │  1. Render Perplexity search prompt (Nunjucks)
              │  2. Call Perplexity API → structured JSON results
              │  3. Render Claude Haiku format prompt (Nunjucks)
              │  4. Call Claude Haiku API → MDX content
              │  5. Commit MDX to GitHub via Git Data API
              ▼
         GitHub Repo (main branch)
              │
              │  GitHub Actions triggers on content/newsletters/** push
              ▼
         Next.js SSG Build
              │
              ▼
         S3 + CloudFront (eng-blog.yourcompany.com)
```

## Template Strategy (Nunjucks Inheritance)

Each discipline's search prompt **extends** `templates/search/base.njk` and overrides
only what's different (e.g. podcast sources). The base handles all shared logic.

```
templates/
├── search/
│   ├── base.njk                ← shared search prompt
│   ├── web_frontend.njk        ← extends base, overrides podcast_sources block
│   ├── web_backend.njk
│   ├── data_engineering.njk
│   ├── cloud_devops.njk
│   ├── quality_engineering.njk
│   ├── ios.njk
│   └── android.njk
└── format/
    └── base.njk                ← Claude Haiku MDX formatter (no discipline overrides needed)
```

## Output File Structure (matches Next.js file-based routing)

```
content/
└── newsletters/
    ├── web_frontend/
    │   ├── 2025-01-12.mdx
    │   └── 2025-01-19.mdx
    ├── data_engineering/
    │   └── 2025-01-12.mdx
    └── ...
```

URL pattern: `/newsletters/web_frontend/2025-01-12`

## Local Development & Testing

### 1. Install dependencies
```bash
pnpm install
```

### 2. Set environment variables
```bash
cp .env.example .env
# Fill in: ANTHROPIC_API_KEY, PERPLEXITY_API_KEY, GITHUB_TOKEN, etc.
```

### 3. Dry run (no API calls — just renders prompts)
```bash
npx ts-node src/test-local.ts web_frontend --dry-run
```

### 4. Live test (calls Perplexity + Claude, saves output locally, no GitHub commit)
```bash
npx ts-node src/test-local.ts data_engineering
# Output saved to .test-output/
```

### 5. Test all disciplines dry-run
```bash
for d in web_frontend web_backend data_engineering cloud_devops quality_engineering ios android; do
  npx ts-node src/test-local.ts $d --dry-run
done
```

## Deployment

### Lambda
```bash
pnpm build          # TypeScript compile
pnpm bundle         # esbuild → dist/lambda.js
cd dist && zip -r lambda.zip lambda.js  # package for Lambda
cd ../infrastructure && terraform apply
```

### Environment Variables Required in Lambda
| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Claude Haiku API key |
| `PERPLEXITY_API_KEY` | Perplexity API key |
| `GITHUB_TOKEN` | PAT with `contents:write` scope on the blog repo |
| `GITHUB_ORG` | GitHub organization name |
| `GITHUB_REPO` | Blog repository name |
| `GITHUB_BRANCH` | Target branch (default: `main`) |
| `WORKER_LAMBDA_ARN` | ARN of the Worker Lambda (set by Terraform) |

## Adding a New Discipline

1. Add entry to `src/disciplines.ts` → `DISCIPLINES`
2. Create `templates/search/{disciplineId}.njk` extending `base.njk`
3. Add entry to `TEMPLATE_OVERRIDES` in `src/renderer.ts` if needed
4. Create Next.js route/page for the new discipline in the blog repo
5. Deploy updated Lambda bundle via Terraform
