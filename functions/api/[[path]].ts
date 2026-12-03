// Proxies /api/* on the Pages site to the Railway backend so the
// frontend can talk to the live API on the same origin.
// It also carries /api/__clerk so Clerk sign-in works through the site.

const BACKEND = "https://shetrade-mauritius-hub-production.up.railway.app";

export async function onRequest(context: any) {
  const request = context.request;

  const url = new URL(request.url);

  const target = BACKEND + url.pathname + url.search;

  const headers = new Headers(request.headers);

  headers.delete("host");

  const method = request.method;

  const init: any = { method, headers, redirect: "manual" };

  if (method !== "GET" && method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  const res = await fetch(target, init);

  return new Response(res.body, { status: res.status, headers: res.headers });
}
