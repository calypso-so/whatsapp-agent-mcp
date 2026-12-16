import { PairingCardController } from "../src/card/PairingCardController.js";
import { HostLink } from "./HostLink.js";
import { PairingView } from "./PairingView.js";

/**
 * The pairing card, put together: the host link, the rules and the page.
 * Each knows nothing of the other two; this file introduces them.
 */

/** How long to wait for the host to hand over a result before reading the line anyway. */
const WAIT_FOR_RESULT_MS = 1_500;

const host = new HostLink();
let view: PairingView | undefined;

const controller = new PairingCardController(
  host,
  {
    now: () => Date.now(),
    after: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    visible: () => document.visibilityState === "visible",
    onAPhone: () => host.onAPhone(),
  },
  (shown) => {
    view?.setLink(controller.link);
    view?.setReturning(controller.linkedBefore);
    view?.show(shown);
  },
);

view = new PairingView(controller.clock, {
  start: () => controller.pressedStart(),
  open: (url) => {
    void host.openLink(url).then((opened) => {
      if (!opened) view?.showLink(url);
    });
  },
  say: (text) => void host.say(text),
  anotherPhone: () => controller.pressedAnotherPhone(),
  copy: (url) => {
    // A host that keeps the clipboard from a card leaves the link to be
    // copied by hand: it is shown.
    navigator.clipboard.writeText(url).then(
      () => view?.linkCopied(),
      () => view?.showLink(url),
    );
  },
});

let delivered = false;
host.onDelivered = (result) => {
  delivered = true;
  controller.delivered(result);
};
host.onLocale = (locale) => view?.setLocale(locale);
host.onTeardown = () => controller.stop();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") controller.cameBack();
  else controller.wentAway();
});

host.open().then(
  () => {
    // A host that hands over nothing still gets a card: it reads the line itself.
    setTimeout(() => {
      if (!delivered) controller.delivered(null);
    }, WAIT_FOR_RESULT_MS);
  },
  () => {
    // No host answered: the card was opened outside one. Nothing to read.
    view?.show({ kind: "stopped", why: "trouble" });
  },
);
