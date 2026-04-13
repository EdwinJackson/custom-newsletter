import { Handler } from "aws-lambda";
import { Lambda } from "@aws-sdk/client-lambda";
import { buildContext, PromptRenderer } from "./renderer";
import { runPerplexitySearch } from "./perplexity";
import { formatWithClaude } from "./anthropic";
import { commitMdxToGitHub } from "./github";
import { DISCIPLINES } from "./disciplines";

// ─── Shared config (from environment) ────────────────────────────────────────

const GITHUB_CONFIG = {
  owner: process.env.GITHUB_ORG!,
  repo: process.env.GITHUB_REPO!,
  branch: process.env.GITHUB_BRANCH ?? "main",
  token: process.env.GITHUB_TOKEN!,
};

// ─── Date helpers ─────────────────────────────────────────────────────────────

function getWeekWindow(anchorDate: Date = new Date()): { startDate: string; endDate: string } {
  const end = new Date(anchorDate);
  end.setUTCHours(23, 59, 59, 999);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 6);
  start.setUTCHours(0, 0, 0, 0);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

// ─── Lambda A: Orchestrator ───────────────────────────────────────────────────
// Triggered by EventBridge cron weekly.
// Fans out one Worker Lambda invocation per discipline.

export const orchestratorHandler: Handler = async (event) => {
  const lambda = new Lambda({});
  const { startDate, endDate } = getWeekWindow();

  console.log(`[Orchestrator] Dispatching newsletter jobs for ${startDate} → ${endDate}`);

  const invocations = Object.keys(DISCIPLINES).map(async (disciplineId) => {
    const payload: WorkerEvent = { disciplineId, startDate, endDate };
    await lambda.invoke({
      FunctionName: process.env.WORKER_LAMBDA_ARN!,
      InvocationType: "Event", // Async — fire and forget
      Payload: JSON.stringify(payload),
    });
    console.log(`[Orchestrator] Dispatched: ${disciplineId}`);
  });

  await Promise.all(invocations);
  return { dispatched: Object.keys(DISCIPLINES).length };
};

// ─── Lambda B: Worker ─────────────────────────────────────────────────────────
// One invocation per discipline. Runs the full pipeline:
// Perplexity search → Claude Haiku format → GitHub commit

export interface WorkerEvent {
  disciplineId: string;
  startDate: string;
  endDate: string;
}

export const workerHandler: Handler<WorkerEvent> = async (event) => {
  const { disciplineId, startDate, endDate } = event;
  const renderer = new PromptRenderer();

  console.log(`[Worker:${disciplineId}] Starting — ${startDate} to ${endDate}`);

  // 1. Build prompt context
  const ctx = buildContext(disciplineId as keyof typeof DISCIPLINES, startDate, endDate, {
    min_results: 10,
    target_results: 20,
  });

  // 2. Render & run Perplexity search
  const searchPrompt = renderer.renderSearchPrompt(ctx);
  console.log(`[Worker:${disciplineId}] Running Perplexity search...`);
  const searchResults = await runPerplexitySearch(searchPrompt);
  console.log(`[Worker:${disciplineId}] Got ${searchResults.length} results`);

  // 3. Render & run Claude Haiku formatting
  const formatPrompt = renderer.renderFormatPrompt(ctx, searchResults);
  console.log(`[Worker:${disciplineId}] Formatting with Claude Haiku...`);
  const mdxContent = await formatWithClaude(formatPrompt);

  // 4. Commit MDX to GitHub
  // File path structure aligns with Next.js file-based routing:
  //   /content/newsletters/{discipline}/{endDate}.mdx
  const filePath = `content/newsletters/${disciplineId}/${endDate}.mdx`;
  const commitMessage = `newsletter(${disciplineId}): ${startDate} → ${endDate} [automated]`;

  const { sha, url } = await commitMdxToGitHub(filePath, mdxContent, commitMessage, GITHUB_CONFIG);
  console.log(`[Worker:${disciplineId}] Committed: ${url} (${sha.slice(0, 7)})`);

  return { disciplineId, filePath, sha, url };
};
