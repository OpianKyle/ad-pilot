import { Router, type IRouter, type Request, type Response } from "express";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  CreateBusinessBody,
  CreateBusinessResponse,
  ListBusinessesResponse,
} from "@workspace/api-zod";
import { getAdpilotContext } from "../lib/adpilot-auth";
import { getMysqlPool, isMysqlConfigured, verifyCsrf } from "../lib/mysql";
import {
  normalizeWebsiteUrl,
  WebsiteReadError,
} from "../lib/safe-website-reader";

const router: IRouter = Router();

interface BusinessRow extends RowDataPacket {
  id: number;
  name: string;
  websiteUrl: string | null;
  isDefault: number | boolean;
  createdAt: Date | string;
}

function databaseUnavailable(res: Response): void {
  res.status(503).json({
    error: "The MySQL database is not configured or is unavailable.",
  });
}

function logFailure(req: Request, error: unknown, action: string): void {
  req.log.error({ err: error }, `AdPilot business ${action} failed`);
}

function toBusiness(row: BusinessRow) {
  return {
    id: Number(row.id),
    name: row.name,
    websiteUrl: row.websiteUrl,
    isDefault: Boolean(row.isDefault),
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : new Date(row.createdAt).toISOString(),
  };
}

async function loadBusiness(
  ownerBusinessId: number,
  businessId: number,
): Promise<BusinessRow | undefined> {
  const [rows] = await getMysqlPool().execute<BusinessRow[]>(
    `SELECT b.id, b.name,
            COALESCE(mb.website_url, ws.website_url) AS websiteUrl,
            (b.id = ?) AS isDefault,
            mb.created_at AS createdAt
     FROM adpilot_managed_businesses mb
     JOIN businesses b ON b.id = mb.business_id
     LEFT JOIN adpilot_website_sources ws ON ws.business_id = mb.business_id
     WHERE mb.owner_business_id = ? AND mb.business_id = ?
     LIMIT 1`,
    [ownerBusinessId, ownerBusinessId, businessId],
  );
  return rows[0];
}

router.get("/businesses", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    const context = await getAdpilotContext(req, res);
    if (!context) return;

    const [rows] = await getMysqlPool().execute<BusinessRow[]>(
      `SELECT b.id, b.name,
              COALESCE(mb.website_url, ws.website_url) AS websiteUrl,
              (b.id = ?) AS isDefault,
              mb.created_at AS createdAt
       FROM adpilot_managed_businesses mb
       JOIN businesses b ON b.id = mb.business_id
       LEFT JOIN adpilot_website_sources ws ON ws.business_id = mb.business_id
       WHERE mb.owner_business_id = ?
       ORDER BY (b.id = ?) DESC, b.name ASC
       LIMIT 100`,
      [
        context.user.businessId,
        context.user.businessId,
        context.user.businessId,
      ],
    );
    res.json(
      ListBusinessesResponse.parse({ businesses: rows.map(toBusiness) }),
    );
  } catch (error) {
    logFailure(req, error, "list");
    databaseUnavailable(res);
  }
});

router.post("/businesses", async (req, res): Promise<void> => {
  if (!isMysqlConfigured()) {
    databaseUnavailable(res);
    return;
  }
  try {
    const session = await verifyCsrf(req);
    if (!session) {
      res.status(403).json({ error: "Refresh the page and try again." });
      return;
    }
    const context = await getAdpilotContext(req, res);
    if (!context) return;

    const parsed = CreateBusinessBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        error: "Enter a business name and a public HTTPS website address.",
      });
      return;
    }
    const name = parsed.data.name.trim();
    if (name.length < 2) {
      res.status(422).json({
        error: "Business name must be at least 2 characters.",
      });
      return;
    }

    let websiteUrl: string;
    try {
      websiteUrl = normalizeWebsiteUrl(parsed.data.websiteUrl).href;
    } catch (error) {
      res.status(422).json({
        error:
          error instanceof WebsiteReadError
            ? error.message
            : "Enter a public HTTPS website address.",
      });
      return;
    }

    const connection = await getMysqlPool().getConnection();
    let businessId = 0;
    try {
      await connection.beginTransaction();
      const [businessResult] = await connection.execute<ResultSetHeader>(
        "INSERT INTO businesses (name) VALUES (?)",
        [name],
      );
      businessId = Number(businessResult.insertId);
      await connection.execute(
        `INSERT INTO adpilot_managed_businesses
          (owner_business_id, business_id, website_url)
         VALUES (?, ?, ?)`,
        [context.user.businessId, businessId, websiteUrl],
      );
      await connection.execute(
        `INSERT INTO adpilot_business_access
          (business_id, status, plan, monthly_generation_limit)
         VALUES (?, 'active', 'Pilot', 30)`,
        [businessId],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    const row = await loadBusiness(context.user.businessId, businessId);
    if (!row) {
      res.status(500).json({
        error: "The business was created but could not be loaded.",
      });
      return;
    }
    res.status(201).json(CreateBusinessResponse.parse(toBusiness(row)));
  } catch (error) {
    logFailure(req, error, "creation");
    databaseUnavailable(res);
  }
});

export default router;
