import assert from "node:assert/strict";
import test from "node:test";
import { buildWebsiteCreativeContent } from "../../artifacts/api-server/src/lib/website-creative-content.ts";
import { toApprovedAiCreative } from "../../artifacts/adpilot-business/src/lib/creative-handoff.ts";

const evidence = {
  websiteUrl: "https://example.org/",
  title: "Example Garden Studio",
  pages: [
    {
      url: "https://example.org/services",
      title: "Services",
      excerpt: "Seasonal garden design and planting.",
      text: "Seasonal garden design and planting.",
    },
  ],
  text: "Seasonal garden design and planting.",
};

test("website generation produces planner-ready text and hashtags without an image", () => {
  const content = buildWebsiteCreativeContent(evidence, {
    caption: "Thoughtful gardens, shaped for every season.",
    hashtags: "#GardenDesign #SeasonalPlanting",
  });

  const handoff = toApprovedAiCreative(content);

  assert.deepEqual(handoff, {
    caption: "Thoughtful gardens, shaped for every season.",
    hashtags: "#GardenDesign #SeasonalPlanting",
  });
  assert.equal(content.websiteUrl, evidence.websiteUrl);
  assert.equal(content.sourceUrl, evidence.pages[0].url);
  assert.equal(content.instagram, content.facebook);
  assert.equal(content.headline, "Thoughtful gardens, shaped for every season.");
  assert.equal("imagePrompt" in content, false);
  assert.equal("altText" in content, false);
});

test("planner handoff prefers non-empty Instagram copy and trims the fields", () => {
  assert.deepEqual(
    toApprovedAiCreative(
      { instagram: "  ", facebook: "  Facebook copy  ", hashtags: " #one " },
      "b".repeat(32),
    ),
    { caption: "Facebook copy", hashtags: "#one", assetId: "b".repeat(32) },
  );
});
