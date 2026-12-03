import type { IncomingHttpHeaders } from "node:http";
import type { RequestHandler } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";

const CLERK_FAPI = "https://frontend-api.clerk.dev";
export const CLERK_PROXY_PATH = "/api/__clerk";
export function getClerkProxyHost(req: { headers: IncomingHttpHeaders }): string | undefined {
  const forwarded = req.headers["x-forwarded-host"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(",")[0]?.trim() || req.headers.host?.trim();
}
export function clerkProxyMiddleware(): RequestHandler {
  if (process.env.NODE_ENV !== "production" || !process.env.CLERK_SECRET_KEY) return (_req, _res, next) => next();
  return createProxyMiddleware({
    target: CLERK_FAPI, changeOrigin: true,
    pathRewrite: (path) => path.replace(new RegExp(`^${CLERK_PROXY_PATH}`), ""),
    on: { proxyReq: (proxyReq, req) => {
      const host = getClerkProxyHost(req) ?? "";
      proxyReq.setHeader("Clerk-Proxy-Url", `${req.headers["x-forwarded-proto"] || "https"}://${host}${CLERK_PROXY_PATH}`);
      proxyReq.setHeader("Clerk-Secret-Key", process.env.CLERK_SECRET_KEY!);
      // Strip Cloudflare / forwarded headers before the request reaches
      // Clerk. The Pages Function forwards the browser's headers (including
      // Cloudflare's own cf-*, cdn-loop and x-forwarded-* headers) and
      // Clerk's Cloudflare edge rejects the proxied request with
      // "DNS points to prohibited IP" when they are present. The request
      // must look like a direct one; only Clerk-Proxy-Url and
      // Clerk-Secret-Key are needed.
      for (const name of Object.keys(proxyReq.getHeaders())) {
        const lower = name.toLowerCase();
        if (
          lower.startsWith("cf-") ||
          lower.startsWith("x-forwarded-") ||
          lower === "x-real-ip" ||
          lower === "cdn-loop"
        ) {
          proxyReq.removeHeader(name);
        }
      }
    } },
  }) as RequestHandler;
}
