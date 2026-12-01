import { randomBytes } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  ApproveAdpilotCreativeImageBody,
  ApproveAdpilotCreativeImageParams,
  ApproveAdpilotCreativeImageResponse,
  ArchiveAdpilotCreativeParams,
  ArchiveAdpilotCreativeResponse,
  GenerateAdpilotWebsiteDraftResponse,
  GetAdpilotCreativeImageParams,
  GetAdpilotWebsiteSourceResponse,
  ListAdpilotCreativesResponse,
  SaveAdpilotCreativeToLibraryBody,
  SaveAdpilotCreativeToLibraryResponse,
  SaveAdpilotWebsiteSourceBody,
  SaveAdpilotWebsiteSourceResponse,
  UpdateAdpilotCreativeBody,
  UpdateAdpilotCreativeParams,
  UpdateAdpilotCreativeResponse,
} from "@workspace/api-zod";
import {
  createPrivateObjectPath,
  deletePrivateObject,
  getPrivateObject,
  savePrivateObject,
} from "../lib/adpilot-storage";
import { getAdpilotContext, requireAdpilotCsrf } from "../lib/adpilot-auth";
import { getLocalSchedule, isValidTimeZone, normalizeWebsiteUrl, WebsiteReadError } from "../lib/safe-website-reader";
import { getMysqlPool, isMysqlConfigured } from "../lib/mysql";

const router: IRouter = Router();
const CREATIVE_ID = /^[a-f0-9]{32}$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

interface WebsiteSourceRow extends RowDataPacket {
  websiteUrl: string;
  dailyEnabled: number | boolean;
  timezone: string;
  dailyTime: string;
  updatedAt: Date | string;
}

interface CreativeRow extends RowDataPacket {
  id: string;
  status: string;
  content: unknown;
  configSnapshot?: unknown;
  imagePath: string | null;
  error: string | null;
  scheduledAt: Date | string | null;
  createdAt: Date | string;
}

interface MediaRow extends RowDataPacket {
  id: string;
  title: string;
  objectPath: string;
  createdAt: Date | string;
}

interface CountRow extends RowDataPacket {
  generationCount: number | string;
}

function databaseUnavailable(res: Response): void {
  res.status(503).json({ error: "The MySQL database is not configured or is unavailable." });
}

function logFailure(req: Request, error: unknown, action: string): void {
  req.log.error({ err: error }, `AdPilot website draft ${action} failed`);
}

function asIso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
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

function toWebsiteSource(row: WebsiteSourceRow | undefined) {
  if (!row) return null;
  return {
    websiteUrl: row.websiteUrl,
    dailyEnabled: Boolean(row.dailyEnabled),
    timezone: row.timezone,
    dailyTime: row.dailyTime,
    updatedAt: asIso(row.updatedAt),
  };
}

function toCreative(row: CreativeRow) {
  const content = jsonObject(row.content);
  const config = jsonObject(row.configSnapshot);
  if (config.type === "website" && typeof config.websiteUrl === "string") {
    content.websiteUrl ??= config.websiteUrl;
  }
  return {
    id: row.id,
    status: row.status,
    content,
    imageUrl: row.imagePath
      ? `/api/adpilot/creatives/${row.id}/image`
      : typeof content.assetId === "string"
        ? `/api/adpilot/assets/${content.assetId}/content`
        : null,
    error: row.error,
    scheduledAt: row.scheduledAt ? asIso(row.scheduledAt) : null,
    createdAt: asIso(row.createdAt),
    deliveries: [],
  };
}

async function findCreative(id: string, businessId: number): Promise<CreativeRow | undefined> {
  const [rows] = await getMysqlPool().execute<CreativeRow[]>(
    `SELECT id, status, content, config_snapshot AS configSnapshot,
            image_path AS imagePath, error,
            scheduled_at AS scheduledAt, created_at AS createdAt
     FROM adpilot_creatives
     WHERE id = ? AND business_id = ?
     LIMIT 1`,
    [id, businessId],
  );
  return rows[0];
}

async function hasApprovedBusinessAsset(assetId: string, businessId: number): Promise<boolean> {
  const [rows] = await getMysqlPool().execute<RowDataPacket[]>(
    `SELECT id FROM adpilot_media
     WHERE id = ? AND business_id = ? AND status = 'ready' AND rights_confirmed = 1
     LIMIT 1`,
    [assetId, businessId],
  );
  return rows.length > 0;
}

async function respondWithDailyDraft(
  req: Request,
  res: Response,
  existing: CreativeRow,
  businessId: number,
): Promise<void> {
  if (existing.status === "failed") {
    const [result] = await getMysqlPool().execute(
      `UPDATE adpilot_creatives
       SET status = 'queued', error = NULL
       WHERE id = ? AND business_id = ? AND daily_slot IS NOT NULL AND status = 'failed'`,
      [existing.id, businessId],
    );
    const retryQueued = "affectedRows" in result && result.affectedRows > 0;
    req.log.info(
      { draftId: existing.id, retryQueued },
      "Website draft retry requested",
    );
    if (retryQueued) {
      res.status(202).json(
        GenerateAdpilotWebsiteDraftResponse.parse(
          toCreative({ ...existing, status: "queued", error: null }),
        ),
      );
      return;
    }
  }

  const current = await findCreative(existing.id, businessId);
  if (!current) {
    res.status(500).json({ error: "The existing website draft could not be loaded." });
    return;
  }
  req.log.info(
    {
      draftId: existing.id,
      existingStatus: existing.status,
      currentStatus: current.status,
    },
    "Website draft already occupies today's generation slot",
  );
  const status = current.status === "queued" || current.status === "generating" ? 202 : 409;
  res.status(status).json(GenerateAdpilotWebsiteDraftResponse.parse(toCreative(current)));
}

function toMediaAsset(row: MediaRow) {
  return {
    id: row.id,
    title: row.title,
    imageUrl: `/api/adpilot/assets/${row.id}/content`,
    createdAt: asIso(row.createdAt),
  };
}

async function approvedAssetForCreative(
  creativeId: string,
  businessId: number,
  assetId: string,
): Promise<MediaRow | undefined> {
  const [rows] = await getMysqlPool().execute<MediaRow[]>(
    `SELECT id, title, object_path AS objectPath, created_at AS createdAt
     FROM adpilot_media
     WHERE id = ? AND business_id = ? AND status = 'ready' AND rights_confirmed = 1
     LIMIT 1`,
    [assetId, businessId],
  );
  if (!rows[0]) return undefined;
  const [links] = await getMysqlPool().execute<RowDataPacket[]>(
    `SELECT id FROM adpilot_creatives
     WHERE id = ? AND business_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(content, '$.assetId')) = ?
     LIMIT 1`,
    [creativeId, businessId, assetId],
  );
  return links[0] ? rows[0] : undefined;
}

router.get("/adpilot/website-source", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const [rows] = await getMysqlPool().execute<WebsiteSourceRow[]>(
      `SELECT website_url AS websiteUrl, daily_enabled AS dailyEnabled,
              timezone, daily_time AS dailyTime, updated_at AS updatedAt
       FROM adpilot_website_sources
       WHERE business_id = ?
       LIMIT 1`,
      [context.user.businessId],
    );
    res.json(GetAdpilotWebsiteSourceResponse.parse({ websiteSource: toWebsiteSource(rows[0]) }));
  } catch (error) {
    logFailure(req, error, "source lookup");
    databaseUnavailable(res);
  }
});

router.put("/adpilot/website-source", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const parsed = SaveAdpilotWebsiteSourceBody.safeParse(req.body);
    if (!parsed.success || !parsed.data.permissionConfirmed || !parsed.data.costAcknowledged) {
      res.status(422).json({ error: "Confirm website permission and provider costs before saving." });
      return;
    }

    let websiteUrl: string;
    try {
      websiteUrl = normalizeWebsiteUrl(parsed.data.websiteUrl).href;
    } catch (error) {
      res.status(422).json({
        error: error instanceof WebsiteReadError ? error.message : "Enter a public HTTPS website address.",
      });
      return;
    }
    if (!isValidTimeZone(parsed.data.timezone)) {
      res.status(422).json({ error: "Choose a valid time zone." });
      return;
    }

    await getMysqlPool().execute(
      `INSERT INTO adpilot_website_sources
        (business_id, website_url, daily_enabled, timezone, daily_time,
         permission_confirmed_at, cost_acknowledged_at, updated_by)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP(), ?)
       ON DUPLICATE KEY UPDATE
         website_url = VALUES(website_url),
         daily_enabled = VALUES(daily_enabled),
         timezone = VALUES(timezone),
         daily_time = VALUES(daily_time),
         permission_confirmed_at = UTC_TIMESTAMP(),
         cost_acknowledged_at = UTC_TIMESTAMP(),
         updated_by = VALUES(updated_by)`,
      [
        context.user.businessId,
        websiteUrl,
        parsed.data.dailyEnabled ? 1 : 0,
        parsed.data.timezone,
        parsed.data.dailyTime,
        context.user.id,
      ],
    );
    const [rows] = await getMysqlPool().execute<WebsiteSourceRow[]>(
      `SELECT website_url AS websiteUrl, daily_enabled AS dailyEnabled,
              timezone, daily_time AS dailyTime, updated_at AS updatedAt
       FROM adpilot_website_sources
       WHERE business_id = ?
       LIMIT 1`,
      [context.user.businessId],
    );
    res.json(SaveAdpilotWebsiteSourceResponse.parse({ websiteSource: toWebsiteSource(rows[0]) }));
  } catch (error) {
    logFailure(req, error, "source save");
    databaseUnavailable(res);
  }
});

router.get("/adpilot/creatives", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const [rows] = await getMysqlPool().execute<CreativeRow[]>(
      `SELECT id, status, content, config_snapshot AS configSnapshot,
              image_path AS imagePath, error,
              scheduled_at AS scheduledAt, created_at AS createdAt
       FROM adpilot_creatives
       WHERE business_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [context.user.businessId],
    );
    res.json(ListAdpilotCreativesResponse.parse({ creatives: rows.map(toCreative) }));
  } catch (error) {
    logFailure(req, error, "list");
    databaseUnavailable(res);
  }
});

router.post("/adpilot/creatives/library", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const parsed = SaveAdpilotCreativeToLibraryBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: "Generated ad content could not be saved." });
      return;
    }
    const content = parsed.data.content;
    const facebook = content.facebook?.trim() ?? "";
    const instagram = content.instagram?.trim() ?? "";
    const hashtags = content.hashtags?.trim() ?? "";
    if (
      (!facebook && !instagram) ||
      facebook.length > 1800 ||
      instagram.length > 2200 ||
      hashtags.length > 1000
    ) {
      res.status(422).json({ error: "Add valid post copy and hashtags before saving this ad." });
      return;
    }
    if (
      content.assetId &&
      (!CREATIVE_ID.test(content.assetId) ||
        !(await hasApprovedBusinessAsset(content.assetId, context.user.businessId)))
    ) {
      res.status(422).json({ error: "Choose an approved photo from this business's library." });
      return;
    }

    const id = randomBytes(16).toString("hex");
    await getMysqlPool().execute(
      `INSERT INTO adpilot_creatives
        (id, business_id, created_by, status, config_snapshot, content, daily_slot)
       VALUES (?, ?, ?, 'ready', ?, ?, NULL)`,
      [
        id,
        context.user.businessId,
        context.user.id,
        JSON.stringify({ type: "ai", source: "creative-studio" }),
        JSON.stringify(content),
      ],
    );
    const saved = await findCreative(id, context.user.businessId);
    if (!saved) {
      res.status(500).json({ error: "The generated ad could not be loaded after saving." });
      return;
    }
    req.log.info({ creativeId: id, businessId: context.user.businessId }, "Generated ad saved to library");
    res.status(201).json(SaveAdpilotCreativeToLibraryResponse.parse(toCreative(saved)));
  } catch (error) {
    logFailure(req, error, "library save");
    databaseUnavailable(res);
  }
});

router.post("/adpilot/website-source/generate", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const [sources] = await getMysqlPool().execute<WebsiteSourceRow[]>(
      `SELECT website_url AS websiteUrl, daily_enabled AS dailyEnabled,
              timezone, daily_time AS dailyTime, updated_at AS updatedAt
       FROM adpilot_website_sources
       WHERE business_id = ?
       LIMIT 1`,
      [context.user.businessId],
    );
    const source = sources[0];
    if (!source) {
      res.status(409).json({ error: "Save a website source before generating a draft." });
      return;
    }

    const { date } = getLocalSchedule(source.timezone);
    const dailySlot = `website:${date}`;
    const [existingRows] = await getMysqlPool().execute<CreativeRow[]>(
      `SELECT id, status, content, config_snapshot AS configSnapshot,
              image_path AS imagePath, error,
              scheduled_at AS scheduledAt, created_at AS createdAt
       FROM adpilot_creatives
       WHERE business_id = ? AND daily_slot = ?
       LIMIT 1`,
      [context.user.businessId, dailySlot],
    );
    if (existingRows[0]) {
      const existing = existingRows[0];
      if (existing.status !== "archived") {
        await respondWithDailyDraft(req, res, existing, context.user.businessId);
        return;
      }

      const [released] = await getMysqlPool().execute<ResultSetHeader>(
        `UPDATE adpilot_creatives
         SET daily_slot = NULL
         WHERE id = ? AND business_id = ? AND daily_slot = ? AND status = 'archived'`,
        [existing.id, context.user.businessId, dailySlot],
      );
      req.log.info(
        { draftId: existing.id, slotReleased: released.affectedRows === 1 },
        "Released today's slot from an archived website draft",
      );
      if (released.affectedRows === 0) {
        const [racedRows] = await getMysqlPool().execute<CreativeRow[]>(
          `SELECT id, status, content, config_snapshot AS configSnapshot,
                  image_path AS imagePath, error,
                  scheduled_at AS scheduledAt, created_at AS createdAt
           FROM adpilot_creatives
           WHERE business_id = ? AND daily_slot = ?
           LIMIT 1`,
          [context.user.businessId, dailySlot],
        );
        if (racedRows[0]) {
          await respondWithDailyDraft(req, res, racedRows[0], context.user.businessId);
          return;
        }
      }
    }

    const [counts] = await getMysqlPool().execute<CountRow[]>(
      `SELECT COUNT(*) AS generationCount
       FROM adpilot_creatives
       WHERE business_id = ? AND created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01')`,
      [context.user.businessId],
    );
    if (Number(counts[0]?.generationCount ?? 0) >= context.monthlyGenerationLimit) {
      res.status(429).json({ error: "This business has reached its monthly draft limit." });
      return;
    }

    const id = randomBytes(16).toString("hex");
    try {
      await getMysqlPool().execute(
        `INSERT INTO adpilot_creatives
          (id, business_id, created_by, status, config_snapshot, content, daily_slot)
         VALUES (?, ?, ?, 'queued', ?, NULL, ?)`,
        [
          id,
          context.user.businessId,
          context.user.id,
          JSON.stringify({ type: "website", websiteUrl: source.websiteUrl, localDate: date }),
          dailySlot,
        ],
      );
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "ER_DUP_ENTRY") throw error;
      const [racedRows] = await getMysqlPool().execute<CreativeRow[]>(
        `SELECT id, status, content, config_snapshot AS configSnapshot,
                image_path AS imagePath, error,
                scheduled_at AS scheduledAt, created_at AS createdAt
         FROM adpilot_creatives
         WHERE business_id = ? AND daily_slot = ?
         LIMIT 1`,
        [context.user.businessId, dailySlot],
      );
      if (!racedRows[0]) throw error;
      await respondWithDailyDraft(req, res, racedRows[0], context.user.businessId);
      return;
    }
    const created = await findCreative(id, context.user.businessId);
    if (!created) {
      res.status(500).json({ error: "The draft was queued but could not be loaded." });
      return;
    }
    res.status(202).json(GenerateAdpilotWebsiteDraftResponse.parse(toCreative(created)));
  } catch (error) {
    logFailure(req, error, "generation queue");
    databaseUnavailable(res);
  }
});

router.get("/adpilot/creatives/:id/image", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const parsed = GetAdpilotCreativeImageParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(404).json({ error: "Creative image not found." });
      return;
    }
    const creative = await findCreative(parsed.data.id, context.user.businessId);
    if (!creative?.imagePath || !["ready", "archived"].includes(creative.status)) {
      res.status(404).json({ error: "Creative image not found." });
      return;
    }
    const image = await getPrivateObject(creative.imagePath);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", image.buffer.length);
    res.send(image.buffer);
  } catch (error) {
    logFailure(req, error, "image read");
    res.status(503).json({ error: "This draft image could not be loaded." });
  }
});

router.post("/adpilot/creatives/:id/approve-image", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  let uploadedPath: string | undefined;
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const params = ApproveAdpilotCreativeImageParams.safeParse(req.params);
    const body = ApproveAdpilotCreativeImageBody.safeParse(req.body);
    if (!params.success) {
      res.status(404).json({ error: "Creative not found." });
      return;
    }
    if (!body.success || !body.data.rightsConfirmed) {
      res.status(422).json({ error: "Confirm that you have rights to use this image." });
      return;
    }
    const creative = await findCreative(params.data.id, context.user.businessId);
    if (!creative || creative.status !== "ready" || !creative.imagePath) {
      res.status(404).json({ error: "A ready draft image could not be found." });
      return;
    }
    const content = jsonObject(creative.content);
    const linkedAssetId = typeof content.assetId === "string" ? content.assetId : "";
    if (linkedAssetId) {
      const existingAsset = await approvedAssetForCreative(creative.id, context.user.businessId, linkedAssetId);
      if (existingAsset) {
        res.json(ApproveAdpilotCreativeImageResponse.parse(toMediaAsset(existingAsset)));
        return;
      }
      res.status(409).json({ error: "The approved image is no longer available in this business library." });
      return;
    }

    const source = await getPrivateObject(creative.imagePath);
    if (source.buffer.length <= 0 || source.buffer.length > MAX_IMAGE_BYTES) {
      res.status(422).json({ error: "The generated image is outside the supported size limit." });
      return;
    }
    const assetId = randomBytes(16).toString("hex");
    uploadedPath = createPrivateObjectPath("media", `${assetId}.jpg`);
    await savePrivateObject(uploadedPath, source.buffer, "image/jpeg");
    const title = `${String(content.headline || content.sourceTitle || "Website draft").trim().slice(0, 108)} social photo`;
    const connection = await getMysqlPool().getConnection();
    let asset: MediaRow | undefined;
    try {
      await connection.beginTransaction();
      const [lockedRows] = await connection.execute<CreativeRow[]>(
        `SELECT id, status, content, image_path AS imagePath, error,
                scheduled_at AS scheduledAt, created_at AS createdAt
         FROM adpilot_creatives
         WHERE id = ? AND business_id = ?
         LIMIT 1 FOR UPDATE`,
        [creative.id, context.user.businessId],
      );
      const locked = lockedRows[0];
      const lockedContent = jsonObject(locked?.content);
      const concurrentAssetId = typeof lockedContent.assetId === "string" ? lockedContent.assetId : "";
      if (concurrentAssetId) {
        const [assetRows] = await connection.execute<MediaRow[]>(
          `SELECT id, title, object_path AS objectPath, created_at AS createdAt
           FROM adpilot_media
           WHERE id = ? AND business_id = ? AND status = 'ready' AND rights_confirmed = 1
           LIMIT 1`,
          [concurrentAssetId, context.user.businessId],
        );
        if (!assetRows[0]) throw new Error("The approved image is no longer available.");
        asset = assetRows[0];
        await connection.commit();
      } else if (!locked || locked.status !== "ready" || locked.imagePath !== creative.imagePath) {
        throw new Error("The draft changed before its image could be approved.");
      } else {
        await connection.execute(
          `INSERT INTO adpilot_media
            (id, business_id, title, object_path, mime_type, rights_confirmed, status, created_by)
           VALUES (?, ?, ?, ?, 'image/jpeg', 1, 'ready', ?)`,
          [assetId, context.user.businessId, title, uploadedPath, context.user.id],
        );
        await connection.execute(
          `UPDATE adpilot_creatives
           SET content = JSON_SET(COALESCE(content, JSON_OBJECT()), '$.assetId', ?)
           WHERE id = ? AND business_id = ? AND status = 'ready'`,
          [assetId, creative.id, context.user.businessId],
        );
        const [assetRows] = await connection.execute<MediaRow[]>(
          `SELECT id, title, object_path AS objectPath, created_at AS createdAt
           FROM adpilot_media WHERE id = ? AND business_id = ? LIMIT 1`,
          [assetId, context.user.businessId],
        );
        asset = assetRows[0];
        await connection.commit();
      }
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (asset?.id !== assetId) await deletePrivateObject(uploadedPath);
    uploadedPath = undefined;
    if (!asset) {
      res.status(500).json({ error: "The image was approved but could not be loaded." });
      return;
    }
    res.json(ApproveAdpilotCreativeImageResponse.parse(toMediaAsset(asset)));
  } catch (error) {
    if (uploadedPath) await deletePrivateObject(uploadedPath).catch(() => undefined);
    logFailure(req, error, "image approval");
    const message = error instanceof Error && error.message.includes("no longer available")
      ? error.message
      : "The image could not be approved for this business.";
    res.status(503).json({ error: message });
  }
});

router.patch("/adpilot/creatives/:id", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const params = UpdateAdpilotCreativeParams.safeParse(req.params);
    const body = UpdateAdpilotCreativeBody.safeParse(req.body);
    if (!params.success) {
      res.status(404).json({ error: "Creative not found." });
      return;
    }
    if (!body.success || Object.keys(body.data).length === 0) {
      res.status(422).json({ error: "Add at least one valid copy field." });
      return;
    }
    const creative = await findCreative(params.data.id, context.user.businessId);
    if (!creative) {
      res.status(404).json({ error: "Creative not found." });
      return;
    }
    if (creative.status !== "ready") {
      res.status(409).json({ error: "Only ready drafts can be edited." });
      return;
    }
    if (
      body.data.assetId &&
      !(await hasApprovedBusinessAsset(body.data.assetId, context.user.businessId))
    ) {
      res.status(422).json({ error: "Choose an approved photo from this business's library." });
      return;
    }
    const content = { ...jsonObject(creative.content), ...body.data };
    const [result] = await getMysqlPool().execute<ResultSetHeader>(
      `UPDATE adpilot_creatives
       SET content = ?
       WHERE id = ? AND business_id = ? AND status = 'ready'`,
      [JSON.stringify(content), params.data.id, context.user.businessId],
    );
    if (result.affectedRows !== 1) {
      res.status(409).json({ error: "This draft changed before its copy could be saved." });
      return;
    }
    const updated = await findCreative(params.data.id, context.user.businessId);
    if (!updated) {
      res.status(500).json({ error: "The updated draft could not be loaded." });
      return;
    }
    res.json(UpdateAdpilotCreativeResponse.parse(toCreative(updated)));
  } catch (error) {
    logFailure(req, error, "copy update");
    databaseUnavailable(res);
  }
});

router.post("/adpilot/creatives/:id/archive", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    if (!(await requireAdpilotCsrf(req, res))) return;
    const context = await getAdpilotContext(req, res);
    if (!context) return;
    const params = ArchiveAdpilotCreativeParams.safeParse(req.params);
    if (!params.success) {
      res.status(404).json({ error: "Creative not found." });
      return;
    }
    const [result] = await getMysqlPool().execute<ResultSetHeader>(
      `UPDATE adpilot_creatives
       SET status = 'archived', daily_slot = NULL
       WHERE id = ? AND business_id = ?
         AND status IN ('queued', 'generating', 'ready', 'failed', 'needs_attention')`,
      [params.data.id, context.user.businessId],
    );
    if (result.affectedRows === 0) {
      const creative = await findCreative(params.data.id, context.user.businessId);
      if (!creative) {
        res.status(404).json({ error: "Creative not found." });
        return;
      }
      if (creative.status !== "archived") {
        res.status(409).json({ error: "This draft can no longer be archived." });
        return;
      }
    }
    res.json(ArchiveAdpilotCreativeResponse.parse({ ok: true }));
  } catch (error) {
    logFailure(req, error, "archive");
    databaseUnavailable(res);
  }
});

export default router;
