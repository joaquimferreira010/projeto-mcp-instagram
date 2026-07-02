#!/usr/bin/env node
// Cliente mínimo para chamar a tool list_instagram_videos via linha de comando,
// sem precisar de um cliente MCP completo (Claude Code, etc).
// Uso: node cli-test.mjs <conta> [maxPages]
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const username = process.argv[2];
const maxPages = process.argv[3] ? Number(process.argv[3]) : undefined;

if (!username) {
  console.error("Uso: node cli-test.mjs <conta> [maxPages]");
  process.exit(1);
}

const child = spawn("node", [path.join(__dirname, "src", "index.js")], {
  stdio: ["pipe", "pipe", "inherit"],
});

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + "\n");
}

let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    if (!line.trim()) continue;

    const msg = JSON.parse(line);
    if (msg.id === 2) {
      const text = msg.result?.content?.[0]?.text ?? JSON.stringify(msg.result ?? msg.error, null, 2);
      console.log(text);
      child.kill();
      process.exit(0);
    }
  }
});

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "cli-test", version: "1.0" } },
});

setTimeout(() => {
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "list_instagram_videos", arguments: maxPages ? { username, maxPages } : { username } },
  });
}, 300);
