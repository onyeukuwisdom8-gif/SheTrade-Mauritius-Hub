import { Router, type IRouter } from "express";
import healthRouter from "./health";
import novaRouter from "./nova";
import notificationsRouter from "./notifications";
import mambaRouter from "./mamba";
import withdrawalCodesRouter from "./withdrawal-codes";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/notifications", notificationsRouter);
router.use("/nova", novaRouter);
router.use("/nova/mamba", mambaRouter);
router.use("/nova", withdrawalCodesRouter);

export default router;
