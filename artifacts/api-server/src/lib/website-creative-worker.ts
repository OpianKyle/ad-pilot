import type { RowDataPacket } from "mysql2/promise";
import { createPrivateObjectPath, deletePrivateObject, savePrivateObject } from "./adpilot-storage";
import { ensureAdpilotSchema } from "./adpilot-schema";
import {
  generateAdpilotSocialImage,
  generateWebsiteSocialCopy,
} from "./adpilot-ai-generation";
import { logger } from "./logger";
import { getMysqlPool, isMysqlConfigured } from "./mysql";
import {
  readPublicWebsite,
  normalizeWebsiteUrl,
  WebsiteReadError,
  type WebsiteEvidence,
} from "./safe-website-reader";
import { buildWebsiteCreativeContent } from "./website-creative-content";

interface QueuedCreativeRow extends RowDataPacket {
  id: string;
  businessId: number;
  configSnapshot: unknown;
}

async function requeueStaleWebsiteDrafts(): Promise<void> {
  await getMysqlPool().execute(
    `UPDATE adpilot_creatives
     SET status = 'queued', error = NULL
     WHERE status = 'generating'
       AND daily_slot IS NOT NULL
       AND updated_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)`,
  );
}

function jsonObject(value: unknown): Record<string, unknown> {
  let candidate = value;
  if (Buffer.isBuffer(candidate)) candidate = candidate.toString("utf8");
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch {
      return {};
    }
  }
  return candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate as Record<string, unknown>
    : {};
}

async function claimNextWebsiteDraft(): Promise<QueuedCreativeRow | null> {
  const connection = await getMysqlPool().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<QueuedCreativeRow[]>(
      `SELECT id, business_id AS businessId, config_snapshot AS configSnapshot
       FROM adpilot_creatives
       WHERE status = 'queued' AND daily_slot IS NOT NULL
       ORDER BY created_at ASC
       LIMIT 1 FOR UPDATE`,
    );
    const draft = rows[0];
    if (!draft) {
      await connection.commit();
      return null;
    }
    await connection.execute(
      `UPDATE adpilot_creatives SET status = 'generating', error = NULL
       WHERE id = ? AND business_id = ? AND status = 'queued'`,
      [draft.id, draft.businessId],
    );
    await connection.commit();
    return draft;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function websiteUrlFromSnapshot(snapshot: unknown): string {
  const config = jsonObject(snapshot);
  if (config.type !== "website" || typeof config.websiteUrl !== "string") {
    throw new WebsiteReadError("The saved website draft settings are invalid.");
  }
  return normalizeWebsiteUrl(config.websiteUrl).href;
}

function publicGenerationError(error: unknown): string {
  if (error instanceof WebsiteReadError) return error.message;
  if (error && typeof error === "object" && "status" in error && error.status === 503 && "message" in error && typeof error.message === "string") {
    return error.message.slice(0, 1000);
  }
  return "The website draft could not be generated. Check the website and provider setup, then try again.";
}

async function failDraft(draft: QueuedCreativeRow, error: unknown): Promise<void> {
  const message = publicGenerationError(error);
  await getMysqlPool().execute(
    `UPDATE adpilot_creatives
     SET status = 'failed', error = ?
     WHERE id = ? AND business_id = ? AND status = 'generating'`,
    [message, draft.id, draft.businessId],
  );
  logger.warn(
    {
      draftId: draft.id,
      businessId: draft.businessId,
      errorType: error instanceof Error ? error.name : "unknown",
    },
    "Website draft generation failed",
  );
}

async function generateDraft(draft: QueuedCreativeRow): Promise<void> {
  let imagePath: string | undefined;
  try {
    const websiteUrl = websiteUrlFromSnapshot(draft.configSnapshot);
    const evidence: WebsiteEvidence = await readPublicWebsite(websiteUrl);
    const copy = await generateWebsiteSocialCopy(evidence);
    const image = await generateAdpilotSocialImage(copy.imagePrompt);
    imagePath = createPrivateObjectPath("drafts", `${draft.id}.jpg`);
    await savePrivateObject(imagePath, image, "image/jpeg");
    const content = buildWebsiteCreativeContent(evidence, copy);
    const [result] = await getMysqlPool().execute(
      `UPDATE adpilot_creatives
       SET status = 'ready', content = ?, image_path = ?, error = NULL
       WHERE id = ? AND business_id = ? AND status = 'generating'`,
      [JSON.stringify(content), imagePath, draft.id, draft.businessId],
    );
    if ("affectedRows" in result && result.affectedRows === 0) {
      await deletePrivateObject(imagePath);
      return;
    }
    logger.info(
      { draftId: draft.id, businessId: draft.businessId },
      "Website draft is ready for review",
    );
  } catch (error) {
    if (imagePath) await deletePrivateObject(imagePath).catch(() => undefined);
    try {
      await failDraft(draft, error);
    } catch (updateError) {
      logger.error(
        {
          err: updateError,
          draftId: draft.id,
          businessId: draft.businessId,
        },
        "Could not record website draft failure",
      );
    }
  }
}

let workerTimer: NodeJS.Timeout | undefined;
let workerRunning = false;

export function startWebsiteCreativeWorker(): void {
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    if (workerRunning || !isMysqlConfigured()) return;
    workerRunning = true;
    void (async () => {
      try {
        await ensureAdpilotSchema();
        await requeueStaleWebsiteDrafts();
        const draft = await claimNextWebsiteDraft();
        if (draft) await generateDraft(draft);
      } catch (error) {
        logger.error({ err: error }, "Website draft queue check failed");
      } finally {
        workerRunning = false;
      }
    })();
  }, 5_000);
  workerTimer.unref();
}
