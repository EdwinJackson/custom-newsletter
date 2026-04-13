#!/usr/bin/env ts-node
/**
 * Local test runner — validates the full pipeline for a single discipline
 * without actually committing to GitHub.
 *
 * Usage:
 *   pnpm --filter @custom-newsletter/test test [disciplineId] [--dry-run]
 *
 * Examples:
 *   pnpm --filter @custom-newsletter/test test web_frontend
 *   pnpm --filter @custom-newsletter/test test data_engineering --dry-run
 *
 * --dry-run: renders prompts and prints them, skips actual API calls
 */

import { buildContext, PromptRenderer, runPerplexitySearch, formatWithClaude, DISCIPLINES } from "@custom-newsletter/engine";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const args = process.argv.slice(2);
  const disciplineId = args[0] ?? "web_frontend";
  const isDryRun = args.includes("--dry-run");

  if (!DISCIPLINES[disciplineId]) {
    console.error(`❌ Unknown discipline: "${disciplineId}"`);
    console.error(`   Valid options: ${Object.keys(DISCIPLINES).join(", ")}`);
    process.exit(1);
  }

  // Use the past 7 days from today
  const endDate = new Date().toISOString().slice(0, 10);
  const startDateObj = new Date();
  startDateObj.setDate(startDateObj.getDate() - 6);
  const startDate = startDateObj.toISOString().slice(0, 10);

  console.log(`\n🚀 Newsletter Test Runner`);
  console.log(`   Discipline : ${DISCIPLINES[disciplineId].label}`);
  console.log(`   Date range : ${startDate} → ${endDate}`);
  console.log(`   Mode       : ${isDryRun ? "DRY RUN (no API calls)" : "LIVE"}\n`);

  const renderer = new PromptRenderer();
  const ctx = buildContext(disciplineId as keyof typeof DISCIPLINES, startDate, endDate);

  // ── Step 1: Render search prompt ──────────────────────────────────────────
  const searchPrompt = renderer.renderSearchPrompt(ctx);
  console.log("═══ PERPLEXITY SEARCH PROMPT ═══════════════════════════════════");
  console.log(searchPrompt);
  console.log("════════════════════════════════════════════════════════════════\n");

  if (isDryRun) {
    console.log("⚡ Dry run — rendering format prompt with mock search results...\n");
    const mockResults = MOCK_RESULTS;
    const formatPrompt = renderer.renderFormatPrompt(ctx, mockResults);
    console.log("═══ CLAUDE FORMAT PROMPT ════════════════════════════════════════");
    console.log(formatPrompt);
    console.log("════════════════════════════════════════════════════════════════\n");
    console.log("✅ Dry run complete. No API calls made.");
    return;
  }

  // ── Step 2: Run Perplexity search ─────────────────────────────────────────
  console.log("🔍 Calling Perplexity API...");
  let searchResults;
  try {
    searchResults = await runPerplexitySearch(searchPrompt);
    console.log(`✅ Got ${searchResults.length} search results\n`);
  } catch (err) {
    console.error("❌ Perplexity search failed:", err);
    process.exit(1);
  }

  // Save raw results for inspection
  const outDir = path.resolve(__dirname, "../.test-output");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, `${disciplineId}-search-results.json`),
    JSON.stringify(searchResults, null, 2)
  );
  console.log(`💾 Raw results saved to lib/test/.test-output/${disciplineId}-search-results.json\n`);

  // ── Step 3: Format with Claude Haiku ──────────────────────────────────────
  const formatPrompt = renderer.renderFormatPrompt(ctx, searchResults);
  console.log("🤖 Calling Claude Haiku to format MDX...");
  let mdxContent;
  try {
    mdxContent = await formatWithClaude(formatPrompt);
    console.log("✅ MDX generated\n");
  } catch (err) {
    console.error("❌ Claude formatting failed:", err);
    process.exit(1);
  }

  // Save MDX output
  const mdxPath = path.join(outDir, `${disciplineId}-${endDate}.mdx`);
  fs.writeFileSync(mdxPath, mdxContent);
  console.log(`💾 MDX saved to lib/test/.test-output/${disciplineId}-${endDate}.mdx`);
  console.log("\n═══ MDX PREVIEW (first 100 lines) ══════════════════════════════");
  console.log(mdxContent.split("\n").slice(0, 100).join("\n"));
  console.log("════════════════════════════════════════════════════════════════\n");
  console.log("✅ Test complete! Review lib/test/.test-output/ for full results.");
}

// ─── Mock data for --dry-run ──────────────────────────────────────────────────

const MOCK_RESULTS = [
  {
    title: "React 19 Released: What's New",
    url: "https://react.dev/blog/2024/12/05/react-19",
    source_type: "release_notes",
    publication_date: "2024-12-05",
    author: "React Team",
    publication_name: "React Blog",
    summary: "React 19 is officially stable, introducing Actions, new hooks like useActionState and useOptimistic, and native support for async transitions. Server Components and the new form handling APIs are now stable.",
    relevance_tags: ["React", "Server Components", "TypeScript"],
    significance: "high",
    significance_reason: "Major stable release of the most widely-used frontend framework",
  },
  {
    title: "Vite 6.0: Environment API and Rolldown Progress",
    url: "https://vite.dev/blog/announcing-vite6",
    source_type: "release_notes",
    publication_date: "2024-11-26",
    author: "Evan You",
    publication_name: "Vite Blog",
    summary: "Vite 6 ships a new Environment API for fine-grained build control and previews the Rolldown-powered bundler. Module runner replaces the legacy SSR transform.",
    relevance_tags: ["Module Bundlers", "JavaScript Developer tooling"],
    significance: "high",
    significance_reason: "Vite is the dominant frontend build tool; major version with significant API changes",
  },
  {
    title: "The Cost of Convenience: Why Your React App Might Be Slow",
    url: "https://example.com/react-performance",
    source_type: "blog",
    publication_date: "2024-12-01",
    author: "Nadia Hassan",
    publication_name: "web.dev",
    summary: "An in-depth look at common React performance pitfalls including unnecessary re-renders, improper use of useEffect, and bundle bloat from third-party libraries.",
    relevance_tags: ["Web Performance", "React"],
    significance: "medium",
    significance_reason: "Practical and well-researched article on a perennial problem",
  },
];

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
