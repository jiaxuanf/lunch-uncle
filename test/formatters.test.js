import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatForecast,
  formatBusArrivals,
  haversineMetres,
} from "../src/tools.js";
import { shouldUseFallback, runLoop } from "../src/loop.js";

test("formatForecast picks the requested area", () => {
  const payload = {
    data: {
      items: [
        {
          valid_period: { text: "12 pm to 2 pm" },
          forecasts: [
            { area: "Geylang", forecast: "Fair" },
            { area: "Kallang", forecast: "Light Rain" },
          ],
        },
      ],
    },
  };

  assert.deepEqual(formatForecast(payload, "Kallang"), {
    area: "Kallang",
    forecast: "Light Rain",
    valid_period: "12 pm to 2 pm",
  });
});

test("formatBusArrivals converts durations to whole minutes", () => {
  const payload = {
    services: [
      {
        no: "13",
        next: { duration_ms: 100_798 },
        subsequent: { duration_ms: 1_210_000 },
      },
      { no: "107M", next: { duration_ms: 30_000 }, subsequent: null },
    ],
  };

  assert.deepEqual(formatBusArrivals(payload, "07371"), {
    stop_code: "07371",
    services: [
      { service: "13", next_min: 2, subsequent_min: 20 },
      { service: "107M", next_min: 1, subsequent_min: null },
    ],
  });
});

test("haversineMetres measures CT Hub 2 to Lavender MRT at under 600 m", () => {
  const ctHub2 = { latitude: 1.3115, longitude: 103.8615 };
  const lavenderMrt = { latitude: 1.3073, longitude: 103.8631 };
  const distance = haversineMetres(ctHub2, lavenderMrt);
  assert.ok(distance > 400 && distance < 550, `got ${distance}`);
});

test("the canned reply depends on the Places key, not on the question", () => {
  assert.equal(shouldUseFallback({ GOOGLE_PLACES_API_KEY: "test-key" }), false);
  assert.equal(shouldUseFallback({}), true);
  assert.equal(shouldUseFallback({ GOOGLE_PLACES_API_KEY: "" }), true);
});

test("a question about food reaches the model instead of the canned reply", async () => {
  const realFetch = globalThis.fetch;
  let reachedModel = false;
  globalThis.fetch = async () => {
    reachedModel = true;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "Go Berseh, 300m." } }] }),
      { headers: { "content-type": "application/json" } },
    );
  };

  try {
    // Every one of these is what Uncle is for. None may short-circuit.
    for (const asked of [
      "where should I eat lunch?",
      "any good food nearby?",
      "I am hungry, which hawker centre?",
      "recommend a restaurant lah",
    ]) {
      reachedModel = false;
      const reply = await runLoop([], asked, {
        GOOGLE_PLACES_API_KEY: "test-key",
        OPENCODE_API_KEY: "test-key",
      });
      assert.equal(reachedModel, true, `"${asked}" never reached the model`);
      assert.notEqual(reply, "Just go Berseh Food Centre lah.", `"${asked}" got the canned reply`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});
