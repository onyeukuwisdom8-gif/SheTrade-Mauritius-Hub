---
name: Persistent stream latency
description: Interprets high HTTP latency telemetry when SSE or WebSocket connections are intentionally long-lived.
---

Production request-latency telemetry can include the full lifetime of a persistent stream. A five-minute `account-events` request ending as aborted is not evidence that its handler spent five minutes computing. Account freshness can use bounded polling when that stream distorts HTTP latency. Legacy EventSource clients can also receive a short update event plus a `retry` delay before the response ends, preserving periodic refresh without a long request. The live market WebSocket is a product requirement and should be measured separately from ordinary request latency.

**Why:** Production telemetry showed a 299,998 ms account-events request and elevated market-stream endpoint durations while ordinary handlers remained fast.

**How to apply:** During latency incidents, inspect stream routes and request-abort logs before changing handler logic. Prefer an SLI that measures response-to-first-byte or excludes persistent stream routes; use bounded polling or short EventSource responses for account freshness, and do not shorten the live market feed just to reduce an HTTP duration metric.
