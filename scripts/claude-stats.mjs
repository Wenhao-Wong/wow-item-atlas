import "./sites-env.mjs";
import { execFileSync } from "node:child_process";

// Use the operator's Wrangler login. No analytics endpoint or token in the browser.
const sql = `
  SELECT agent,
         SUM(CASE WHEN day = date('now','+8 hours') THEN blocks ELSE 0 END) AS today,
         SUM(CASE WHEN day >= date('now','+8 hours','-6 days') THEN blocks ELSE 0 END) AS week,
         SUM(blocks) AS total
  FROM claude_blocks_daily
  GROUP BY agent ORDER BY agent
`;
const raw = execFileSync(process.execPath, [
  "./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB",
  "--config", "backend/wrangler.jsonc", "--remote", "--json", "--command", sql,
], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const [{ results }] = JSON.parse(raw);
const sum = field => results.reduce((n, row) => n + row[field], 0);
console.log(`Claude 拦截次数（北京时间）  今日 ${sum("today")}  近 7 天 ${sum("week")}  累计 ${sum("total")}`);
for (const row of results) {
  if (row.total) console.log(`${row.agent}  今日 ${row.today}  近 7 天 ${row.week}  累计 ${row.total}`);
}
