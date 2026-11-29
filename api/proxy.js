module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).send("Missing ?url= parameter");
  }

  try {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
    };
    if (targetUrl.includes("roku")) {
      headers["Referer"] = "https://therokuchannel.roku.com/";
      headers["Origin"] = "https://therokuchannel.roku.com";
    }

    const response = await fetch(targetUrl, { headers });
    if (!response.ok) {
      return res.status(response.status).send(`Upstream error: ${response.statusText}`);
    }

    const contentType = response.headers.get("content-type") || "";
    const isPlaylist =
      contentType.includes("mpegurl") ||
      contentType.includes("text") ||
      targetUrl.split("?")[0].toLowerCase().endsWith(".m3u8");

    if (isPlaylist) {
      const text = await response.text();
      if (text.includes("#EXTM3U")) {
        const rewritten = text
          .split("\n")
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;

            // Proxy encryption keys if present
            if (trimmed.startsWith("#")) {
              return trimmed.replace(/URI="([^"]+)"/g, (_, keyUri) => {
                const absUrl = new URL(keyUri, targetUrl).href;
                return `URI="/api/proxy?url=${encodeURIComponent(absUrl)}"`;
              });
            }

            const absUrl = new URL(trimmed, targetUrl).href;

            // Proxy nested .m3u8 sub-playlists, but let heavy video chunks (.ts/.mp4) load DIRECTLY
            if (absUrl.split("?")[0].toLowerCase().endsWith(".m3u8")) {
              return `/api/proxy?url=${encodeURIComponent(absUrl)}`;
            }
            return absUrl;
          })
          .join("\n");

        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        return res.status(200).send(rewritten);
      }
      return res.status(200).send(text);
    }

    // Fallback for any single segment that must pass through proxy
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(500).send("Proxy error: " + err.message);
  }
};
