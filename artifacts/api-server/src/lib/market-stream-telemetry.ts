import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import type { WebSocket } from "ws";

// Upgraded sockets bypass Express/pino-http. Keep their lifetime distinct from
// HTTP response time, and never include the URL (which contains a bearer ticket).
export function observeMarketSocket(
  socket: WebSocket,
  log: Pick<Logger, "info" | "warn">,
  handshakeStartedAt: number,
) {
  const openedAt = performance.now();
  const context = {
    connectionId: randomUUID(),
    connectionType: "websocket",
    path: "/api/market-stream",
  };
  log.info({
    ...context,
    event: "market_stream_open",
    handshakeDurationMs: Math.round((openedAt - handshakeStartedAt) * 100) / 100,
  }, "Market stream opened");
  socket.once("error", () => {
    // Do not log error messages or close reasons: either may contain input.
    log.warn({ ...context, event: "market_stream_error" }, "Market stream socket error");
  });
  socket.once("close", (closeCode: number) => {
    log.info({
      ...context,
      event: "market_stream_close",
      connectionDurationMs: Math.round((performance.now() - openedAt) * 100) / 100,
      closeCode,
    }, "Market stream closed");
  });
}
