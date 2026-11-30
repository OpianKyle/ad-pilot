import type { CreativeContent } from "@workspace/api-zod";
import type { WebsiteEvidence } from "./safe-website-reader";

export interface WebsiteCopy {
  caption: string;
  hashtags: string;
  imagePrompt: string;
}

export function buildWebsiteCreativeContent(
  evidence: WebsiteEvidence,
  copy: WebsiteCopy,
): CreativeContent {
  const headline = copy.caption.split(/\r?\n/, 1)[0]?.trim().slice(0, 75) ?? "";
  const source = evidence.pages[0];
  return {
    headline: headline || evidence.title.slice(0, 75),
    facebook: copy.caption,
    instagram: copy.caption,
    hashtags: copy.hashtags,
    altText: copy.imagePrompt.slice(0, 1000),
    direction: "website",
    directionLabel: "From your website",
    imageFormat: "square",
    imagePrompt: copy.imagePrompt,
    websiteUrl: evidence.websiteUrl,
    sourceUrl: source?.url ?? evidence.websiteUrl,
    sourceTitle: evidence.title,
    sourceExcerpt: source?.excerpt ?? "",
    sourcePages: evidence.pages.map((page) => page.url),
  };
}
