import type { CreativeContent } from "@workspace/api-client-react";

export type ApprovedAiCreative = {
  caption: string;
  hashtags: string;
  assetId?: string;
};

export function toApprovedAiCreative(
  content: Pick<CreativeContent, "instagram" | "facebook" | "hashtags">,
  assetId?: string,
): ApprovedAiCreative {
  return {
    caption: content.instagram?.trim() || content.facebook?.trim() || "",
    hashtags: content.hashtags?.trim() ?? "",
    ...(assetId ? { assetId } : {}),
  };
}
