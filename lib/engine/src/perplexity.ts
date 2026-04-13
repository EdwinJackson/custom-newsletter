// ─── Types ────────────────────────────────────────────────────────────────────

export interface SearchResultItem {
  title: string;
  url: string;
  source_type:
    | "blog"
    | "news"
    | "release_notes"
    | "social"
    | "podcast"
    | "product_release";
  publication_date: string;
  author: string | null;
  publication_name: string;
  summary: string;
  relevance_tags: string[];
  significance: "high" | "medium" | "low";
  significance_reason: string;
}

// ─── Perplexity Client ────────────────────────────────────────────────────────

export async function runPerplexitySearch(
  prompt: string,
  apiKey: string = process.env.PERPLEXITY_API_KEY!,
): Promise<SearchResultItem[]> {
  const response = await fetch("https://api.perplexity.ai/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "llama-3.1-sonar-large-128k-online", // Perplexity's online search model
      messages: [
        {
          role: "system",
          content:
            "You are a technical research assistant. You always return valid JSON arrays only. No prose, no markdown fences.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.2, // Low temp for factual consistency
      max_tokens: 8000,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Perplexity API error ${response.status}: ${error}`);
  }

  const data = await response.json();
  const rawContent: string = data.choices[0]?.message?.content ?? "[]";

  // Strip accidental markdown fences if Perplexity adds them
  const cleaned = rawContent
    .replace(/^```(?:json)?\n?/, "")
    .replace(/\n?```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned) as SearchResultItem[];
  } catch {
    console.error(
      "Failed to parse Perplexity response as JSON:",
      cleaned.slice(0, 500),
    );
    throw new Error("Perplexity did not return valid JSON");
  }
}
