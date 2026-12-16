import assert from "node:assert/strict";
import { test } from "node:test";
import { CardTimes } from "../dist/card/CardTimes.js";

// The card says times in the viewer's own language and time zone, which
// only the page knows. The same `Intl` runs here, with the zone named.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// 15 December 2026, 19:31 in New York (00:31 UTC on the 16th).
const NOW = Date.UTC(2026, 11, 16, 0, 31);
const newYork = new CardTimes("en-US", "America/New_York");

test("how long ago is said the way a person says it, and never less than a minute", () => {
  for (const [past, said] of [
    [0, "1 minute ago"],
    [59_000, "1 minute ago"],
    [12 * MINUTE, "12 minutes ago"],
    [59 * MINUTE, "59 minutes ago"],
    [HOUR, "1 hour ago"],
    [5 * HOUR + 20 * MINUTE, "5 hours ago"],
    [23 * HOUR, "23 hours ago"],
    [DAY, "yesterday"],
    [3 * DAY, "3 days ago"],
    // A clock a little ahead of the server's never says "in 2 minutes".
    [-2 * MINUTE, "1 minute ago"],
  ]) {
    assert.equal(newYork.ago(NOW - past, NOW), said, String(past));
  }
});

test("a moment is said by the viewer's own day and clock", () => {
  // 12 minutes ago is today for New York, though the UTC date is tomorrow's.
  assert.equal(newYork.when(NOW - 12 * MINUTE, NOW), "today, 7:19 PM");
  // Twenty hours ago was last night there.
  assert.equal(newYork.when(NOW - 20 * HOUR, NOW), "yesterday, 11:31 PM");
  assert.equal(
    newYork.when(Date.UTC(2026, 11, 3, 15, 0), NOW),
    "Dec 3, 10:00 AM",
  );
  assert.equal(
    newYork.when(Date.UTC(2025, 10, 30, 15, 0), NOW),
    "Nov 30, 2025, 10:00 AM",
  );
  // The same moment is another day and another clock in Santiago and in Madrid.
  const santiago = new CardTimes("es-CL", "America/Santiago");
  // Chile writes the clock in twelve hours.
  assert.match(santiago.when(NOW - 12 * MINUTE, NOW), /^hoy, 9:19\sp\.\sm\.$/);
  const madrid = new CardTimes("es-ES", "Europe/Madrid");
  assert.match(madrid.when(NOW - 12 * MINUTE, NOW), /^hoy, 1:19$/);
  assert.match(madrid.when(NOW - 2 * HOUR, NOW), /^ayer, 23:31$/);
});

test("a host's locale is taken as it comes, and one that is none falls back", () => {
  assert.equal(
    new CardTimes("es_MX", "America/Mexico_City").ago(NOW - 12 * MINUTE, NOW),
    "hace 12 minutos",
  );
  assert.equal(
    new CardTimes("pt-BR", "America/Sao_Paulo").ago(NOW - 5 * HOUR, NOW),
    "há 5 horas",
  );
  for (const none of [undefined, "", "not a locale", "!!"]) {
    assert.equal(
      typeof new CardTimes(none, "UTC").ago(NOW - HOUR, NOW),
      "string",
    );
    assert.equal(
      typeof new CardTimes(none, "UTC").when(NOW - HOUR, NOW),
      "string",
    );
  }
});
