import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import businessesRouter from "./businesses";
import campaignsRouter from "./campaigns";
import assetsRouter from "./assets";
import metaRouter from "./meta";
import postsRouter from "./posts";
import aiCreativeRouter from "./ai-creative";
import websiteContentRouter from "./website-content";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(businessesRouter);
router.use(campaignsRouter);
router.use(metaRouter);
router.use(assetsRouter);
router.use(postsRouter);
router.use(aiCreativeRouter);
router.use(websiteContentRouter);

export default router;
