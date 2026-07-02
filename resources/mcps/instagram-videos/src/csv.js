import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const COLUMNS = ["id", "shortcode", "url", "published_at", "views", "likes", "comments", "caption", "thumbnail_url"];

function escapeCsvField(value) {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// Parser CSV simples (RFC 4180): lida com campos entre aspas contendo vírgulas,
// aspas escapadas ("") e quebras de linha.
function parseCsv(content) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < content.length) {
    const char = content[i];

    if (inQuotes) {
      if (char === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (char === "\r") {
      i += 1;
      continue;
    }
    if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += char;
    i += 1;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

function rowToRecord(header, row) {
  const raw = {};
  header.forEach((col, idx) => {
    raw[col] = row[idx] ?? "";
  });
  return {
    id: raw.id,
    shortcode: raw.shortcode,
    url: raw.url,
    publishedAt: raw.published_at,
    views: raw.views,
    likes: raw.likes,
    comments: raw.comments,
    caption: raw.caption,
    thumbnailUrl: raw.thumbnail_url,
  };
}

export function readVideoList(filePath) {
  if (!existsSync(filePath)) return [];
  const content = readFileSync(filePath, "utf8");
  const rows = parseCsv(content);
  if (rows.length === 0) return [];
  const [header, ...dataRows] = rows;
  return dataRows.map((row) => rowToRecord(header, row));
}

export function writeVideoList(filePath, records) {
  mkdirSync(dirname(filePath), { recursive: true });
  const lines = [COLUMNS.join(",")];
  for (const record of records) {
    lines.push(
      [
        record.id,
        record.shortcode,
        record.url,
        record.publishedAt,
        record.views,
        record.likes,
        record.comments,
        record.caption,
        record.thumbnailUrl,
      ]
        .map(escapeCsvField)
        .join(","),
    );
  }
  writeFileSync(filePath, lines.join("\r\n") + "\r\n", "utf8");
}

// Combina a lista já salva com os vídeos buscados na execução atual, atualizando os dados
// (views/likes mudam com o tempo) de quem já existia e incluindo os que forem novos.
// O resultado final é reordenado por data de publicação (mais novo primeiro), o que naturalmente
// posiciona os vídeos novos no início da lista.
export function mergeVideoLists(existing, fetched) {
  const byId = new Map();
  for (const record of existing) {
    if (record.id) byId.set(record.id, record);
  }
  for (const record of fetched) {
    if (record.id) byId.set(record.id, record);
  }
  return [...byId.values()].sort((a, b) => {
    const dateA = Date.parse(a.publishedAt) || 0;
    const dateB = Date.parse(b.publishedAt) || 0;
    return dateB - dateA;
  });
}
