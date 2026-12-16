import assert from "node:assert/strict";
import { test } from "node:test";
import { onAPhone, PHONE_MAX_SCREEN_PX } from "../dist/card/CardDevice.js";

// The code is scanned with the phone that has WhatsApp: on that phone it
// cannot be scanned at all, and on anything else it can.

test("a touch screen with a short side under the limit is a phone, whatever the host calls itself", () => {
  // The two real attempts of 2026-12-15 and 16, as their cards reported them.
  assert.equal(
    onAPhone({ platform: "mobile", touch: true, screen: 360 }),
    true,
  );
  assert.equal(
    onAPhone({ platform: "mobile", touch: true, screen: 432 }),
    true,
  );
  // A phone's browser is `web` to the host.
  assert.equal(onAPhone({ platform: "web", touch: true, screen: 390 }), true);
  assert.equal(
    onAPhone({ touch: true, screen: PHONE_MAX_SCREEN_PX - 1 }),
    true,
  );
});

test("a computer and a tablet are second screens", () => {
  assert.equal(onAPhone({ platform: "web", touch: false, screen: 956 }), false);
  assert.equal(
    onAPhone({ platform: "desktop", touch: false, screen: 1080 }),
    false,
  );
  // A laptop with a touch screen.
  assert.equal(onAPhone({ platform: "web", touch: true, screen: 1080 }), false);
  // A tablet's app calls itself mobile, and can be scanned from a phone.
  assert.equal(
    onAPhone({ platform: "mobile", touch: true, screen: 820 }),
    false,
  );
  assert.equal(onAPhone({ touch: true, screen: PHONE_MAX_SCREEN_PX }), false);
  // A narrow window on a computer is not a touch screen.
  assert.equal(onAPhone({ platform: "web", touch: false, screen: 400 }), false);
});

test("with no screen to go by, the host's word is taken", () => {
  assert.equal(onAPhone({ platform: "mobile" }), true);
  assert.equal(onAPhone({ platform: "mobile", screen: 0 }), true);
  assert.equal(onAPhone({ platform: "web" }), false);
  assert.equal(onAPhone({ platform: "desktop" }), false);
  assert.equal(onAPhone({}), false);
});
