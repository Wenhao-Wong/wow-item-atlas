// Anthropic's crawlers, user-directed fetcher and hosted browser.
const agents = ["ClaudeBot", "Claude-SearchBot", "Claude-User", "Claude-Agent"];

// Match product tokens, including tokens inside browser compatibility comments.
// A link to Claude or a similarly named client is not a match.
const product = new RegExp(`(?:^|[\\s(;,])(${agents.join("|")})(?=$|[\\s/;,)])`, "i");

export function claudeAgent(userAgent) {
  const match = product.exec(userAgent ?? "");
  return match && agents.find(agent => agent.toLowerCase() === match[1].toLowerCase());
}

export const robotsText = agents.map(name => `User-agent: ${name}\nDisallow: /\n`).join("\n");
