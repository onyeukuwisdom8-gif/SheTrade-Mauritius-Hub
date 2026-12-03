import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { observeMarketSocket } from "./market-stream-telemetry";

test("logs socket lifecycle separately without changing message delivery or leaking tickets", async () => {
  const records: Record<string, unknown>[] = [];
  const log = {
    info: (fields: object) => { records.push(fields as Record<string, unknown>); },
    warn: (fields: object) => { records.push(fields as Record<string, unknown>); },
  } as Parameters<typeof observeMarketSocket>[1];
  const server = createServer((_req, res) => res.end("ok"));
  const wss = new WebSocketServer({ server });
  wss.on("connection", (socket) => {
    observeMarketSocket(socket, log, performance.now());
    socket.on("message", (message) => socket.send(message.toString()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const client = new WebSocket(`ws://127.0.0.1:${address.port}/api/market-stream?ticket=secret-ticket`);
  try {
    await once(client, "open");
    const message = once(client, "message");
    client.send("price-update");
    assert.equal(String((await message)[0]), "price-update");
    assert.equal(records.length, 1, "socket stays open after message delivery");
    const closed = once(client, "close");
    const serverClosed = new Promise<void>((resolve) => wss.clients.forEach((s) => s.once("close", () => resolve())));
    client.close(1000, "private-close-reason");
    await Promise.all([closed, serverClosed]);
    assert.equal(records.length, 2);
    assert.equal(records[0].event, "market_stream_open");
    assert.equal(records[1].event, "market_stream_close");
    assert.equal(records[1].closeCode, 1000);
    assert.equal(records[0].connectionId, records[1].connectionId);
    assert.ok(Number(records[0].handshakeDurationMs) >= 0);
    assert.ok(Number(records[1].connectionDurationMs) >= 0);
    assert.equal(records[0].responseTime, undefined);
    assert.doesNotMatch(JSON.stringify(records), /secret-ticket|private-close-reason/);
  } finally {
    client.terminate();
    for (const socket of wss.clients) socket.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("records errors without exposing their contents or duplicating close records", () => {
  const records: object[] = [];
  const log = {
    info: (fields: object) => { records.push(fields); },
    warn: (fields: object) => { records.push(fields); },
  } as Parameters<typeof observeMarketSocket>[1];
  const socket = new EventEmitter();
  observeMarketSocket(socket as WebSocket, log, performance.now());
  socket.emit("error", new Error("sensitive detail"));
  socket.emit("close", 1006);
  socket.emit("close", 1006);
  assert.equal(records.length, 3);
  assert.doesNotMatch(JSON.stringify(records), /sensitive detail/);
});
