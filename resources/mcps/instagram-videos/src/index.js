#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectInstagramVideos } from "./instagram.js";
import { mergeVideoLists, readVideoList, writeVideoList } from "./csv.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// src -> instagram-videos -> mcps -> resources
const RESOURCES_DIR = path.resolve(__dirname, "..", "..", "..");
const VIDEOS_DIR = path.join(RESOURCES_DIR, "videos");

const server = new McpServer({
  name: "instagram-videos-mcp",
  version: "1.0.0",
});

server.registerTool(
  "list_instagram_videos",
  {
    title: "Listar vídeos do Instagram",
    description:
      "Busca, sem autenticação, os vídeos públicos de uma conta do Instagram (informações básicas, visualizações e curtidas), percorrendo o máximo de páginas possível. Erros de acesso são ignorados e a coleta prossegue com o que for possível. O resultado é salvo/atualizado em resources/videos/<conta>/lista.csv, ordenado do vídeo mais novo para o mais antigo; execuções seguintes inserem os vídeos novos no início da lista.",
    inputSchema: {
      username: z.string().min(1).describe('Nome de usuário da conta do Instagram (sem o @), ex: "nasa"'),
      maxPages: z
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .describe("Número máximo de páginas a percorrer nesta execução (padrão: 50)"),
    },
  },
  async ({ username, maxPages }) => {
    const account = username.trim().replace(/^@/, "");
    const csvPath = path.join(VIDEOS_DIR, account, "lista.csv");

    const { videos, errors, pagesFetched } = await collectInstagramVideos(account, {
      maxPages: maxPages ?? 50,
      onProgress: ({ page, totalVideosSoFar }) => {
        console.error(`[instagram-videos] @${account}: página ${page} processada, ${totalVideosSoFar} vídeo(s) até agora`);
      },
    });

    const existing = readVideoList(csvPath);
    const merged = mergeVideoLists(existing, videos);
    writeVideoList(csvPath, merged);

    const newCount = Math.max(merged.length - existing.length, 0);
    const summaryLines = [
      `Conta: @${account}`,
      `Páginas percorridas: ${pagesFetched}`,
      `Vídeos obtidos nesta execução: ${videos.length}`,
      `Vídeos novos adicionados: ${newCount}`,
      `Total de vídeos na lista: ${merged.length}`,
      `Arquivo salvo em: ${csvPath}`,
    ];
    if (errors.length > 0) {
      summaryLines.push("", "Avisos/erros ignorados durante a coleta:", ...errors.map((e) => `- ${e}`));
    }

    return {
      content: [{ type: "text", text: summaryLines.join("\n") }],
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
