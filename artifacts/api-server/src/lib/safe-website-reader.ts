import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { request as httpsRequest } from "node:https";

const MAX_PAGE_BYTES = 1_500_000;
const MAX_PAGES = 4;
const REQUEST_TIMEOUT_MS = 12_000;

export interface WebsitePageEvidence {
  url: string;
  title: string;
  excerpt: string;
  text: string;
  truncated?: boolean;
}

export interface WebsiteEvidence {
  websiteUrl: string;
  title: string;
  pages: WebsitePageEvidence[];
  text: string;
}

export class WebsiteReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebsiteReadError";
  }
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  const [a, b, c] = parts;
  if (a === undefined || b === undefined || c === undefined) return false;
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

export function normalizeWebsiteUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new WebsiteReadError("Enter a complete public HTTPS website address.");
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    isIP(hostname) !== 0 ||
    !hostname.includes(".") ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".test") ||
    hostname.endsWith(".invalid") ||
    hostname.endsWith(".example")
  ) {
    throw new WebsiteReadError(
      "Use a public HTTPS website address without login details, query parameters, or a fragment.",
    );
  }

  url.hash = "";
  return url;
}

async function resolvePublicIpv4(hostname: string): Promise<string[]> {
  let addresses: string[];
  try {
    const records = await dnsLookup(hostname, {
      family: 4,
      all: true,
      verbatim: true,
    });
    addresses = records.map((record) => record.address);
  } catch {
    throw new WebsiteReadError("The website address could not be resolved publicly.");
  }

  if (!addresses.length || addresses.some((address) => !isPublicIpv4(address))) {
    throw new WebsiteReadError("The website must resolve only to public network addresses.");
  }
  return addresses;
}

interface PageResponse {
  status: number;
  location?: string;
  contentType?: string;
  body: Buffer;
  truncated?: boolean;
}

export function appendBoundedPageChunk(
  chunks: Buffer[],
  chunk: Buffer,
  totalBytes: number,
  maxBytes = MAX_PAGE_BYTES,
): { totalBytes: number; truncated: boolean } {
  const remainingBytes = Math.max(0, maxBytes - totalBytes);
  const accepted = chunk.subarray(0, remainingBytes);
  if (accepted.length > 0) chunks.push(accepted);

  const nextTotalBytes = totalBytes + accepted.length;
  return {
    totalBytes: nextTotalBytes,
    truncated: accepted.length < chunk.length || nextTotalBytes >= maxBytes,
  };
}

function requestPinnedPage(url: URL, addresses: string[]): Promise<PageResponse> {
  return new Promise((resolve, reject) => {
    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (typeof options === "object" && options.all) {
        callback(
          null,
          addresses.map((address) => ({ address, family: 4 })),
        );
        return;
      }
      callback(null, addresses[0]!, 4);
    };

    const request = httpsRequest(
      {
        protocol: "https:",
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        servername: url.hostname,
        lookup: pinnedLookup,
        agent: false,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9",
          "Accept-Encoding": "identity",
          "User-Agent": "AdPilotWebsiteReader/1.0 (+public-page-content)",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if ([301, 302, 303, 307, 308].includes(status)) {
          response.resume();
          resolve({ status, location, body: Buffer.alloc(0) });
          return;
        }
        if (status !== 200) {
          response.resume();
          reject(new WebsiteReadError("The website did not return a readable page."));
          return;
        }

        const contentType = response.headers["content-type"];
        const normalizedContentType = Array.isArray(contentType)
          ? contentType[0]
          : contentType;
        if (
          !normalizedContentType ||
          !/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(normalizedContentType)
        ) {
          response.resume();
          reject(new WebsiteReadError("The website did not return an HTML page."));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let settled = false;
        const finish = (truncated: boolean): void => {
          if (settled) return;
          settled = true;
          resolve({
            status,
            contentType: normalizedContentType,
            body: Buffer.concat(chunks, totalBytes),
            truncated,
          });
          if (truncated) response.destroy();
        };

        response.on("data", (chunk: Buffer | string) => {
          if (settled) return;
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          const appended = appendBoundedPageChunk(chunks, buffer, totalBytes);
          totalBytes = appended.totalBytes;
          if (appended.truncated) finish(true);
        });
        response.on("end", () => finish(false));
        response.on("error", (error) => {
          if (!settled) reject(error);
        });
      },
    );

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new WebsiteReadError("The website took too long to respond."));
    });
    request.on("error", reject);
    request.end();
  });
}

async function getPublicHtml(
  url: URL,
  expectedOrigin: string,
): Promise<{ html: string; truncated: boolean }> {
  let current = new URL(url);
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    if (current.origin !== expectedOrigin) {
      throw new WebsiteReadError("The website redirected to a different address.");
    }
    const addresses = await resolvePublicIpv4(current.hostname);
    const response = await requestPinnedPage(current, addresses);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location || redirects === 3) {
        throw new WebsiteReadError("The website has too many redirects.");
      }
      try {
        current = new URL(response.location, current);
      } catch {
        throw new WebsiteReadError("The website returned an invalid redirect.");
      }
      continue;
    }
    return {
      html: response.body.toString("utf8"),
      truncated: response.truncated ?? false,
    };
  }
  throw new WebsiteReadError("The website has too many redirects.");
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (entity, key: string) => {
      if (key.startsWith("#x") || key.startsWith("#X")) {
        const codePoint = Number.parseInt(key.slice(2), 16);
        return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : " ";
      }
      if (key.startsWith("#")) {
        const codePoint = Number.parseInt(key.slice(1), 10);
        return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : " ";
      }
      return named[key.toLowerCase()] ?? entity;
    },
  );
}

function stripHtml(value: string): string {
  return decodeEntities(
    value
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
      .replace(/<(br|hr)\b[^>]*>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|section|article|main|tr)\s*>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getAttribute(attributes: string, name: string): string | undefined {
  const match = attributes.match(
    new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"),
  );
  const value = match?.[1] ?? match?.[2] ?? match?.[3];
  return value ? decodeEntities(value.trim()) : undefined;
}

function pageTitle(html: string): string {
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
  if (titleTag) return stripHtml(titleTag).slice(0, 160);

  for (const match of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attributes = match[1] ?? "";
    const key = (getAttribute(attributes, "property") ?? getAttribute(attributes, "name") ?? "")
      .toLowerCase();
    if (key === "og:title" || key === "title") {
      const content = getAttribute(attributes, "content");
      if (content) return content.slice(0, 160);
    }
  }
  return "";
}

function pageDescription(html: string): string {
  for (const match of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attributes = match[1] ?? "";
    const key = (getAttribute(attributes, "property") ?? getAttribute(attributes, "name") ?? "")
      .toLowerCase();
    if (key === "description" || key === "og:description") {
      const content = getAttribute(attributes, "content");
      if (content) return content.slice(0, 600);
    }
  }
  return "";
}

function pageText(html: string): string {
  const cleaned = html.replace(
    /<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
    " ",
  );
  const blocks = Array.from(
    cleaned.matchAll(/<(h1|h2|h3|p|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi),
    (match) => stripHtml(match[2] ?? ""),
  ).filter((text) => text.length >= 30);
  return [...new Set(blocks)].join("\n").slice(0, 5_000);
}

function internalPageCandidates(html: string, baseUrl: URL): URL[] {
  const candidates = new Map<string, { url: URL; priority: number }>();
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = getAttribute(match[1] ?? "", "href");
    if (!href || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    let target: URL;
    try {
      target = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (
      target.origin !== baseUrl.origin ||
      target.username ||
      target.password ||
      target.search ||
      target.hash
    ) {
      continue;
    }
    target.hash = "";
    target.pathname = target.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
    if (
      /\.(?:avif|css|csv|docx?|gif|ico|jpe?g|js|json|pdf|png|svg|webp|zip)$/i.test(target.pathname) ||
      /\/(?:account|admin|cart|checkout|login|logout|privacy|terms)(?:\/|$)/i.test(target.pathname)
    ) {
      continue;
    }

    const label = stripHtml(match[2] ?? "");
    const pathname = `${target.pathname} ${label}`.toLowerCase();
    const priority = /about|contact|menu|offer|product|service|shop|story|value|collection/.test(pathname)
      ? 0
      : 1;
    const key = target.href;
    const previous = candidates.get(key);
    if (!previous || priority < previous.priority) {
      candidates.set(key, { url: target, priority });
    }
  }
  return [...candidates.values()]
    .sort((left, right) => left.priority - right.priority)
    .slice(0, MAX_PAGES - 1)
    .map((item) => item.url);
}

function pageEvidence(url: URL, html: string, truncated: boolean): WebsitePageEvidence {
  const title = pageTitle(html) || url.pathname.replaceAll("/", " ").trim() || url.hostname;
  const description = pageDescription(html);
  const text = pageText(html);
  const combined = [title, description, text].filter(Boolean).join("\n").slice(0, 5_000);
  return {
    url: url.href,
    title: title.slice(0, 160),
    excerpt: combined.slice(0, 500),
    text: combined,
    truncated,
  };
}

export async function readPublicWebsite(value: string): Promise<WebsiteEvidence> {
  const websiteUrl = normalizeWebsiteUrl(value);
  const homepage = await getPublicHtml(websiteUrl, websiteUrl.origin);
  const pages = [pageEvidence(websiteUrl, homepage.html, homepage.truncated)];
  for (const pageUrl of internalPageCandidates(homepage.html, websiteUrl)) {
    try {
      const page = await getPublicHtml(pageUrl, websiteUrl.origin);
      const evidence = pageEvidence(pageUrl, page.html, page.truncated);
      if (evidence.text.length > 0) pages.push(evidence);
    } catch (error) {
      if (!(error instanceof WebsiteReadError)) throw error;
    }
  }

  const readablePages = pages.filter((page) => page.text.length > 0);
  const text = readablePages
    .map((page) => `Page: ${page.title}\nURL: ${page.url}\n${page.text}`)
    .join("\n\n")
    .slice(0, 12_000);
  if (!text.trim()) {
    throw new WebsiteReadError("No readable business information was found on the website.");
  }
  return {
    websiteUrl: websiteUrl.href,
    title: readablePages[0]?.title ?? websiteUrl.hostname,
    pages: readablePages,
    text,
  };
}

export function getLocalSchedule(timeZone: string, now = new Date()): {
  date: string;
  time: string;
} {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    throw new WebsiteReadError("Choose a valid time zone.");
  }
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = `${values.year}-${values.month}-${values.day}`;
  const time = `${values.hour}:${values.minute}`;
  return { date, time };
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}
