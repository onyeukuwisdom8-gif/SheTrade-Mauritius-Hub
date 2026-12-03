import { Router } from "express";
import { getAuth } from "@clerk/express";
import { and, desc, eq, or } from "drizzle-orm";
import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";

const router = Router();

async function authenticatedDataUserId(req: Parameters<typeof getAuth>[0]) {
  const { userId } = getAuth(req);
  if (!userId) return null;
  const profile = (await db.select({ id: schema.profiles.id }).from(schema.profiles).where(or(
    eq(schema.profiles.id, userId),
    eq(schema.profiles.userId, userId),
  )).limit(1))[0];
  return profile?.id ?? userId;
}

router.get("/", async (req, res) => {
  const userId = await authenticatedDataUserId(req);
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return; }

  const unreadOnly = req.query.unread === "true";
  const conditions = [
    eq(schema.notifications.userId, userId),
    ...(unreadOnly ? [eq(schema.notifications.read, false)] : []),
  ];
  const rows = await db
    .select()
    .from(schema.notifications)
    .where(and(...conditions))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(100);

  res.json({
    data: rows.map((row) => ({
      id: row.id,
      user_id: row.userId,
      type: row.type ?? "account",
      title: row.title ?? "Account update",
      body: row.message ?? "",
      read: row.read,
      created_at: row.createdAt,
    })),
    count: rows.length,
  });
});

router.patch("/read-all", async (req, res) => {
  const userId = await authenticatedDataUserId(req);
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return; }
  await db
    .update(schema.notifications)
    .set({ read: true })
    .where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.read, false)));
  res.json({ data: null });
});

router.patch("/:id", async (req, res) => {
  const userId = await authenticatedDataUserId(req);
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return; }
  const row = (await db
    .update(schema.notifications)
    .set({ read: Boolean(req.body?.read) })
    .where(and(eq(schema.notifications.id, req.params.id), eq(schema.notifications.userId, userId)))
    .returning())[0];
  if (!row) {
    res.status(404).json({ error: "Notification not found." });
    return;
  }
  res.json({ data: { id: row.id, read: row.read } });
});

router.delete("/:id", async (req, res) => {
  const userId = await authenticatedDataUserId(req);
  if (!userId) { res.status(401).json({ error: "Authentication required." }); return; }
  await db
    .delete(schema.notifications)
    .where(and(eq(schema.notifications.id, req.params.id), eq(schema.notifications.userId, userId)));
  res.json({ data: null });
});

export default router;