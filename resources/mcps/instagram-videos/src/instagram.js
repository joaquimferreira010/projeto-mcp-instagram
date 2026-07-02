const APP_ID = "936619743392459";
const ASBD_ID = "129477";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
// O Instagram às vezes não responde com um erro quando bloqueia uma requisição anônima:
// simplesmente nunca fecha a conexão. Sem timeout, isso travaria a coleta para sempre.
const REQUEST_TIMEOUT_MS = 15000;

function buildHeaders(username) {
  return {
    "User-Agent": USER_AGENT,
    "X-IG-App-ID": APP_ID,
    "X-ASBD-ID": ASBD_ID,
    "X-IG-WWW-Claim": "0",
    "X-Requested-With": "XMLHttpRequest",
    Accept: "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    // O edge do Instagram rejeita (400 "SecFetch Policy violation") requisições sem estes
    // cabeçalhos Sec-Fetch-*, que navegadores enviam automaticamente mas o fetch do Node não.
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    Referer: `https://www.instagram.com/${username}/`,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchProfileFirstPage(username) {
  const url = `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`;
  const res = await fetch(url, { headers: buildHeaders(username), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao buscar o perfil`);
  }
  const json = await res.json();
  const user = json?.data?.user;
  if (!user) {
    throw new Error("Perfil não encontrado ou resposta da API em formato inesperado");
  }
  return user;
}

// Endpoint usado pelo próprio cliente web do Instagram para paginar o grid do perfil
// ("carregar mais"). Não é uma API oficial/documentada e está sujeita a bloqueios e
// rate limit agressivo quando usada sem uma sessão autenticada.
async function fetchFeedPage(username, userId, maxId) {
  const params = new URLSearchParams({ count: "12" });
  if (maxId) params.set("max_id", maxId);
  const url = `https://www.instagram.com/api/v1/feed/user/${userId}/?${params.toString()}`;
  const res = await fetch(url, { headers: buildHeaders(username), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao buscar página seguinte`);
  }
  const json = await res.json();
  if (json.status === "fail") {
    throw new Error(json.message || "Resposta com status de falha");
  }
  return json;
}

function normalizeGraphNode(node) {
  const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text ?? "";
  return {
    id: String(node.id),
    shortcode: node.shortcode,
    url: `https://www.instagram.com/p/${node.shortcode}/`,
    publishedAt: new Date(node.taken_at_timestamp * 1000).toISOString(),
    views: node.video_view_count ?? node.video_play_count ?? "",
    likes: node.edge_media_preview_like?.count ?? "",
    comments: node.edge_media_to_comment?.count ?? "",
    caption: caption.replace(/\s*\r?\n+\s*/g, " ").trim(),
    thumbnailUrl: node.display_url ?? node.thumbnail_src ?? "",
  };
}

function normalizeFeedItem(item) {
  const caption = item.caption?.text ?? "";
  return {
    id: String(item.pk ?? item.id ?? ""),
    shortcode: item.code ?? "",
    url: `https://www.instagram.com/p/${item.code}/`,
    publishedAt: item.taken_at ? new Date(item.taken_at * 1000).toISOString() : "",
    views: item.play_count ?? item.view_count ?? item.ig_play_count ?? "",
    likes: item.like_count ?? "",
    comments: item.comment_count ?? "",
    caption: caption.replace(/\s*\r?\n+\s*/g, " ").trim(),
    thumbnailUrl: item.image_versions2?.candidates?.[0]?.url ?? "",
  };
}

// Busca, sem autenticação, os vídeos públicos de uma conta percorrendo o máximo de páginas
// possível. Qualquer erro de acesso (perfil privado, bloqueio, rate limit, etc.) interrompe a
// paginação mas não lança exceção: o que já foi coletado até o momento é retornado normalmente.
export async function collectInstagramVideos(username, { maxPages = 50, delayMs = 2500, onProgress } = {}) {
  const videos = [];
  const errors = [];
  let pagesFetched = 0;
  let userId = null;

  try {
    const user = await fetchProfileFirstPage(username);
    userId = user.id;
    if (user.is_private) {
      errors.push("A conta é privada: apenas o que a API pública expôs (se algo) foi coletado.");
    }
    pagesFetched += 1;
    for (const edge of user.edge_owner_to_timeline_media?.edges ?? []) {
      const node = edge?.node;
      if (node?.is_video) {
        videos.push(normalizeGraphNode(node));
      }
    }
    onProgress?.({ page: pagesFetched, totalVideosSoFar: videos.length });
  } catch (err) {
    errors.push(`Falha ao obter o perfil "${username}": ${err.message}`);
    return { videos, errors, pagesFetched, userId };
  }

  let maxId = null;
  let moreAvailable = true;

  while (moreAvailable && pagesFetched < maxPages) {
    if (delayMs > 0) await sleep(delayMs);
    pagesFetched += 1;
    try {
      const page = await fetchFeedPage(username, userId, maxId);
      for (const item of page.items ?? []) {
        if (item?.media_type === 2) {
          videos.push(normalizeFeedItem(item));
        }
      }
      onProgress?.({ page: pagesFetched, totalVideosSoFar: videos.length });
      moreAvailable = Boolean(page.more_available);
      maxId = page.next_max_id ?? null;
      if (!maxId) moreAvailable = false;
    } catch (err) {
      errors.push(`Erro ao buscar a página ${pagesFetched}: ${err.message}`);
      break;
    }
  }

  return { videos, errors, pagesFetched, userId };
}
