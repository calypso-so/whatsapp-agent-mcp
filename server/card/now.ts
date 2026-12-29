import { readNowCardPayload } from "../src/card/NowCardPayload.js";
import { readPlanCardPayload } from "../src/card/PlanCardPayload.js";
import { NowHost } from "./NowHost.js";
import { NowView } from "./NowView.js";
import { PlanView } from "./PlanView.js";

/**
 * The card, put together: the host link and the page's two sets of faces.
 * "Right now" shows who is waiting; the plan faces show how the plan stands
 * (paused at the limit, which plan fits, open again). A result carries one
 * or the other, and the page shows what the result it was drawn for
 * carries.
 */

const host = new NowHost();
const opens = (showLink: (url: string) => void) => (url: string) => {
  void host.openLink(url).then((opened) => {
    if (!opened) showLink(url);
  });
};
const say = (text: string) => void host.say(text);

const view = new NowView(() => Date.now(), {
  open: opens((url) => view.showLink(url)),
  say,
  // A press is told to the server, and never waited on.
  pressed: (press) =>
    void host.watchUsage({ was: "now", pressed: press }).catch(() => {}),
});
const plans = new PlanView(() => Date.now(), {
  open: opens((url) => plans.showLink(url)),
  say,
  watch: (report) => host.watchUsage(report),
});

host.onDelivered = (result) => {
  const plan = readPlanCardPayload(result);
  plans.show(plan);
  if (plan) view.stepAside();
  else view.show(readNowCardPayload(result));
};
host.onLocale = (locale) => {
  view.setLocale(locale);
  plans.setLocale(locale);
};

host.open().catch(() => {
  // No host answered: the card was opened outside one. Nothing to show.
  plans.show(null);
  view.show(null);
});
