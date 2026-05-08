import Anthropic from "@anthropic-ai/sdk";

/**
 * Claude Haiku MDX Formatter
 * @param formatPrompt - The formatted prompt from templates/format/base.njk
 * @param apiKey - ANTHROPIC_API_KEY environment variable
 * @returns the result of the API call for claude Haiku
 */
export async function formatWithClaude(
  formatPrompt: string,
  apiKey: string = process.env.ANTHROPIC_API_KEY!,
): Promise<string> {
  const client = new Anthropic({ apiKey });

  const message = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 4096,
    system:
      "You are a technical newsletter editor. You output only valid MDX. No prose before or after the MDX content. Begin directly with the frontmatter `---` block.",
    messages: [{ role: "user", content: formatPrompt }],
  });

  const textBlock = message.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("Claude returned no text content");
  }

  return textBlock.text;
}
