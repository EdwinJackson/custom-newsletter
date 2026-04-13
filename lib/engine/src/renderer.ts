import nunjucks from "nunjucks";
import path from "path";
import { DISCIPLINES, type Discipline } from "./disciplines";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PromptContext {
  discipline: Discipline;
  start_date: string; // ISO date: "2025-01-06"
  end_date: string;   // ISO date: "2025-01-12"
  min_results?: number;
  target_results?: number;
}

export type TemplateKind = "search" | "format";

// ─── Template Registry ────────────────────────────────────────────────────────
// Maps discipline ID → template file name.
// Falls back to "base.njk" if no discipline-specific override exists.
const TEMPLATE_OVERRIDES: Record<string, Partial<Record<TemplateKind, string>>> = {
  web_frontend:       { search: "web_frontend.njk" },
  web_backend:        { search: "web_backend.njk" },
  data_engineering:   { search: "data_engineering.njk" },
  cloud_devops:       { search: "cloud_devops.njk" },
  quality_engineering:{ search: "quality_engineering.njk" },
  ios:                { search: "ios.njk" },
  android:            { search: "android.njk" },
};

// ─── Renderer ─────────────────────────────────────────────────────────────────

export class PromptRenderer {
  private env: nunjucks.Environment;

  constructor(templatesDir: string = path.resolve(__dirname, "templates")) {
    // Nunjucks FileSystemLoader enables {% extends %} and {% include %} resolution
    const loader = new nunjucks.FileSystemLoader(templatesDir, {
      noCache: process.env.NODE_ENV !== "production",
    });
    this.env = new nunjucks.Environment(loader, { autoescape: false });
  }

  /**
   * Resolve the correct template path for a given discipline and kind.
   * Uses the strategy pattern via TEMPLATE_OVERRIDES — discipline-specific
   * templates extend base.njk, so only the diff needs to be specified.
   */
  private resolveTemplate(disciplineId: string, kind: TemplateKind): string {
    const override = TEMPLATE_OVERRIDES[disciplineId]?.[kind];
    return override ? `${kind}/${override}` : `${kind}/base.njk`;
  }

  /**
   * Render the Perplexity search prompt for a given discipline + date range.
   */
  renderSearchPrompt(ctx: PromptContext): string {
    const template = this.resolveTemplate(ctx.discipline.id, "search");
    return this.env.render(template, {
      ...ctx,
      min_results: ctx.min_results ?? 10,
      target_results: ctx.target_results ?? 20,
    });
  }

  /**
   * Render the Claude Haiku MDX formatting prompt,
   * injecting the raw search results JSON.
   */
  renderFormatPrompt(ctx: PromptContext, searchResults: unknown[]): string {
    const template = this.resolveTemplate(ctx.discipline.id, "format");
    return this.env.render(template, {
      ...ctx,
      search_results: JSON.stringify(searchResults, null, 2),
    });
  }
}

// ─── Factory helper ────────────────────────────────────────────────────────────

export function buildContext(
  disciplineId: keyof typeof DISCIPLINES,
  startDate: string,
  endDate: string,
  overrides?: Partial<Pick<PromptContext, "min_results" | "target_results">>
): PromptContext {
  const discipline = DISCIPLINES[disciplineId];
  if (!discipline) {
    throw new Error(`Unknown discipline: "${disciplineId}". Valid values: ${Object.keys(DISCIPLINES).join(", ")}`);
  }
  return {
    discipline,
    start_date: startDate,
    end_date: endDate,
    ...overrides,
  };
}
