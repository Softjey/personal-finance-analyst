/**
 * Files a host hands over as links: ChatGPT fills a tool's file arguments (`openai/fileParams`) with a
 * temporary download address. The address arrives as tool input, so only the hosts that serve such
 * files are fetched from, over https, without redirects, up to the upload limit.
 */
/** The limit the app states for a statement file. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Also allows subdomains. More can be named in FILE_DOWNLOAD_HOSTS, comma separated. */
const HOSTS = ["oaiusercontent.com", "openai.com"];

const allowed = (): string[] => [
  ...HOSTS,
  ...(process.env.FILE_DOWNLOAD_HOSTS ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean),
];

export const isAttachmentUrl = (value: string): boolean => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  return allowed().some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
};

/** Null when the address is not one we fetch from, the file is too big or the download fails. */
export const downloadAttachment = async (value: string, fetcher: typeof fetch = fetch): Promise<Uint8Array | null> => {
  if (!isAttachmentUrl(value)) return null;
  try {
    const response = await fetcher(value, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!response.ok || !response.body || Number(response.headers.get("content-length") ?? 0) > MAX_ATTACHMENT_BYTES) return null;
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      const part = chunk.value;
      size += part.byteLength;
      if (size > MAX_ATTACHMENT_BYTES) return null;
      parts.push(part);
    }
    return new Uint8Array(Buffer.concat(parts));
  } catch {
    return null;
  }
};
