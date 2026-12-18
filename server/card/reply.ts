import { ReplyCardController } from "../src/card/ReplyCardController.js";
import { readReplyCardPayload } from "../src/card/ReplyCardPayload.js";
import { ReplyHost } from "./ReplyHost.js";
import { ReplyView } from "./ReplyView.js";

/**
 * The reply card, put together: the host link, the behaviour and the page.
 * The behaviour decides; the page shows and reports presses.
 */

/** How often the times on the card are drawn again, and the window checked. */
const TICK_EVERY_MS = 20_000;

const host = new ReplyHost();
const controller: ReplyCardController = new ReplyCardController(
  host,
  {
    now: () => Date.now(),
    after: (ms, then) => {
      const timer = setTimeout(then, ms);
      return () => clearTimeout(timer);
    },
  },
  (shown, payload) => view.draw(shown, payload),
);
const view: ReplyView = new ReplyView(controller, {
  open: (url) => {
    void host.openLink(url).then((opened) => {
      if (!opened) view.showLink(url);
    });
  },
  say: (text) => void host.say(text),
});

host.onDelivered = (result) => controller.show(readReplyCardPayload(result));
host.onLocale = (locale) => view.setLocale(locale);
setInterval(() => {
  controller.tick();
  view.times();
}, TICK_EVERY_MS);

host.open().catch(() => {
  // No host answered: the card was opened outside one. Nothing to show.
  controller.show(null);
});
