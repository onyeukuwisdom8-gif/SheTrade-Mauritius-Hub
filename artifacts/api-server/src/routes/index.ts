import { Router, type IRouter } from "express";
import healthRouter from "./health";
import novaRouter from "./nova";
import notificationsRouter from "./notifications";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/notifications", notificationsRouter);
router.use("/nova", novaRouter);

export default router;
