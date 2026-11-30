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

test("website copy and approved image data populate the planner handoff", () => {
  const content = buildWebsiteCreativeContent(evidence, {
    caption: "Thoughtful gardens, shaped for every season.",
    hashtags: "#GardenDesign #SeasonalPlanting",
    imagePrompt: "A naturalistic garden with seasonal flowers and warm afternoon light.",
  });

  const handoff = toApprovedAiCreative(content, "a".repeat(32));

  assert.deepEqual(handoff, {
    caption: "Thoughtful gardens, shaped for every season.",
    hashtags: "#GardenDesign #SeasonalPlanting",
    assetId: "a".repeat(32),
  });
  assert.equal(content.websiteUrl, evidence.websiteUrl);
  assert.equal(content.sourceUrl, evidence.pages[0].url);
  assert.equal(content.instagram, content.facebook);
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
