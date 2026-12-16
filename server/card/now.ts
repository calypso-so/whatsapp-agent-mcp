import { readNowCardPayload } from "../src/card/NowCardPayload.js";
import { NowHost } from "./NowHost.js";
import { NowView } from "./NowView.js";

/**
 * The "right now" card, put together: the host link and the page. The page
 * shows what the result it was drawn for carries, and asks for nothing more.
 */

const host = new NowHost();
const view = new NowView(() => Date.now(), {
  open: (url) => {
    void host.openLink(url).then((opened) => {
      if (!opened) view.showLink(url);
    });
  },
  say: (text) => void host.say(text),
});

host.onDelivered = (result) => view.show(readNowCardPayload(result));
host.onLocale = (locale) => view.setLocale(locale);

host.open().catch(() => {
  // No host answered: the card was opened outside one. Nothing to show.
  view.show(null);
});
