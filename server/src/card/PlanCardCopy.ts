/**
 * The plan faces' own words, in the three languages of the product.
 *
 * Numbers arrive already written for the viewer's language ("1,500",
 * "1.500"), so a sentence only places them; `count` is the plain number,
 * for the one-or-many choice.
 */
export type PlanCopy = {
  /** The meter's label on the "right now" faces. */
  readonly messagesLabel: string;
  readonly usedOf: (used: string, allowed: string) => string;
  /**
   * Whether the day messages run out may be said as a weekday ("on
   * Thursday"); where the sentence would not read right, it is a date.
   */
  readonly saysWeekdays: boolean;
  /** `day` is a weekday or a date, or empty when it is not known. */
  readonly lowNote: (count: number, left: string, day: string) => string;
  readonly whichPlan: string;
  /** Sent as the person's next message when they press the button. */
  readonly whichPlanMessage: string;

  readonly pausedWord: string;
  readonly pausedTitle: string;
  readonly pausedText: (allowed: string) => string;
  readonly savedLabel: string;
  readonly messages: (count: number, said: string) => string;
  readonly reopensLabel: string;
  readonly openNow: string;
  readonly continueInCalypso: string;
  readonly compare: string;
  readonly back: string;
  readonly staysLinked: string;
  readonly packLine: string;
  readonly planLine: (
    messages: string,
    people: number,
    logs: boolean,
  ) => string;
  readonly priceAMonth: (price: string) => string;
  readonly priceOnce: (price: string) => string;
  readonly fitsYou: string;
  readonly yourPlan: string;
  readonly tooSmall: string;

  readonly planChip: (plan: string) => string;
  readonly fitTitle: (perMonth: string) => string;
  readonly fitText: (days: number, perDay: string) => string;
  readonly noPaceTitle: string;
  readonly noPaceText: string;
  readonly includesLabel: string;
  readonly usedLabel: string;
  readonly choose: (plan: string) => string;
  readonly seePlans: string;

  readonly openWord: string;
  readonly openTitle: string;
  readonly onPlanNow: (plan: string, allowed: string) => string;
  readonly haveMessages: (allowed: string) => string;
  readonly arrivedLabel: string;
  readonly seeWaiting: string;
  /** Sent as the person's next message when they press the button. */
  readonly seeWaitingMessage: string;
};

const en: PlanCopy = {
  messagesLabel: "Messages this month",
  saysWeekdays: true,
  usedOf: (used, allowed) => `${used} of ${allowed}`,
  lowNote: (count, left, day) =>
    `${left} ${count === 1 ? "message" : "messages"} left.${day ? ` At this pace they run out on ${day}.` : ""}`,
  whichPlan: "Which plan fits me?",
  whichPlanMessage: "Which WhatsApp plan fits me?",

  pausedWord: "Paused",
  pausedTitle: "Your boards are paused",
  pausedText: (allowed) =>
    `All ${allowed} messages in your plan are used. Nothing is lost.`,
  savedLabel: "Saved and waiting",
  messages: (count, said) => `${said} ${count === 1 ? "message" : "messages"}`,
  reopensLabel: "Opens again by itself",
  openNow: "Open them now",
  continueInCalypso: "Continue in Calypso",
  compare: "Compare all plans",
  back: "Back",
  staysLinked:
    "Your WhatsApp stays linked. You can still answer on your phone.",
  packLine: "Added once, for this month only",
  planLine: (messages, people, logs) =>
    `${messages} messages · ${people} ${people === 1 ? "person" : "people"}${logs ? " · Logs" : ""}`,
  priceAMonth: (price) => `${price}/mo`,
  priceOnce: (price) => `${price} once`,
  fitsYou: "Fits you",
  yourPlan: "Your plan",
  tooSmall: "too small",

  planChip: (plan) => `${plan} plan`,
  fitTitle: (perMonth) => `About ${perMonth} messages a month`,
  fitText: (days, perDay) =>
    days === 1
      ? `Going by your last day: ${perDay} a day, in and out.`
      : `Going by your last ${days} days: ${perDay} a day, in and out.`,
  noPaceTitle: "Your messages this month",
  noPaceText: "Every message in a one-to-one chat counts once, in or out.",
  includesLabel: "Your plan includes",
  usedLabel: "Used this month",
  choose: (plan) => `Choose ${plan} in Calypso`,
  seePlans: "See the plans in Calypso",

  openWord: "Open again",
  openTitle: "Your boards are open",
  onPlanNow: (plan, allowed) =>
    `You're on ${plan} now: ${allowed} messages a month.`,
  haveMessages: (allowed) => `You have ${allowed} messages this month.`,
  arrivedLabel: "Arrived while paused",
  seeWaiting: "See who's waiting",
  seeWaitingMessage: "Who's waiting on WhatsApp?",
};

const es: PlanCopy = {
  messagesLabel: "Mensajes este mes",
  saysWeekdays: true,
  usedOf: (used, allowed) => `${used} de ${allowed}`,
  lowNote: (count, left, day) =>
    `${count === 1 ? `Queda ${left} mensaje.` : `Quedan ${left} mensajes.`}${day ? ` A este ritmo se acaban el ${day}.` : ""}`,
  whichPlan: "¿Qué plan me conviene?",
  whichPlanMessage: "¿Qué plan de WhatsApp me conviene?",

  pausedWord: "En pausa",
  pausedTitle: "Tus tableros están en pausa",
  pausedText: (allowed) =>
    `Se usaron los ${allowed} mensajes de tu plan. No se pierde nada.`,
  savedLabel: "Guardados y esperando",
  messages: (count, said) => `${said} ${count === 1 ? "mensaje" : "mensajes"}`,
  reopensLabel: "Se abren solos el",
  openNow: "Ábrelos ahora",
  continueInCalypso: "Continuar en Calypso",
  compare: "Comparar todos los planes",
  back: "Volver",
  staysLinked:
    "Tu WhatsApp sigue vinculado. Puedes seguir respondiendo desde tu teléfono.",
  packLine: "Se añaden una vez, solo este mes",
  planLine: (messages, people, logs) =>
    `${messages} mensajes · ${people} ${people === 1 ? "persona" : "personas"}${logs ? " · Logs" : ""}`,
  priceAMonth: (price) => `${price}/mes`,
  priceOnce: (price) => `${price}, una vez`,
  fitsYou: "Te conviene",
  yourPlan: "Tu plan",
  tooSmall: "muy pequeño",

  planChip: (plan) => `Plan ${plan}`,
  fitTitle: (perMonth) => `Unos ${perMonth} mensajes al mes`,
  fitText: (days, perDay) =>
    days === 1
      ? `Según tu último día: ${perDay} al día, entre recibidos y enviados.`
      : `Según tus últimos ${days} días: ${perDay} al día, entre recibidos y enviados.`,
  noPaceTitle: "Tus mensajes este mes",
  noPaceText:
    "Cada mensaje en un chat individual cuenta una vez, recibido o enviado.",
  includesLabel: "Tu plan incluye",
  usedLabel: "Usados este mes",
  choose: (plan) => `Elegir ${plan} en Calypso`,
  seePlans: "Ver los planes en Calypso",

  openWord: "Abiertos de nuevo",
  openTitle: "Tus tableros están abiertos",
  onPlanNow: (plan, allowed) =>
    `Ahora estás en ${plan}: ${allowed} mensajes al mes.`,
  haveMessages: (allowed) => `Tienes ${allowed} mensajes este mes.`,
  arrivedLabel: "Llegaron durante la pausa",
  seeWaiting: "Ver quién espera",
  seeWaitingMessage: "¿Quién está esperando en WhatsApp?",
};

const pt: PlanCopy = {
  messagesLabel: "Mensagens neste mês",
  saysWeekdays: false,
  usedOf: (used, allowed) => `${used} de ${allowed}`,
  lowNote: (count, left, day) =>
    `${count === 1 ? `Resta ${left} mensagem.` : `Restam ${left} mensagens.`}${day ? ` Neste ritmo, acabam em ${day}.` : ""}`,
  whichPlan: "Qual plano serve para mim?",
  whichPlanMessage: "Qual plano do WhatsApp serve para mim?",

  pausedWord: "Em pausa",
  pausedTitle: "Seus quadros estão em pausa",
  pausedText: (allowed) =>
    `As ${allowed} mensagens do seu plano foram usadas. Nada se perde.`,
  savedLabel: "Salvas e esperando",
  messages: (count, said) =>
    `${said} ${count === 1 ? "mensagem" : "mensagens"}`,
  reopensLabel: "Reabrem sozinhos em",
  openNow: "Abra agora",
  continueInCalypso: "Continuar no Calypso",
  compare: "Comparar todos os planos",
  back: "Voltar",
  staysLinked:
    "Seu WhatsApp continua conectado. Você ainda pode responder pelo celular.",
  packLine: "Adicionadas uma vez, só neste mês",
  planLine: (messages, people, logs) =>
    `${messages} mensagens · ${people} ${people === 1 ? "pessoa" : "pessoas"}${logs ? " · Logs" : ""}`,
  priceAMonth: (price) => `${price}/mês`,
  priceOnce: (price) => `${price}, uma vez`,
  fitsYou: "Serve para você",
  yourPlan: "Seu plano",
  tooSmall: "pequeno demais",

  planChip: (plan) => `Plano ${plan}`,
  fitTitle: (perMonth) => `Cerca de ${perMonth} mensagens por mês`,
  fitText: (days, perDay) =>
    days === 1
      ? `Pelo seu último dia: ${perDay} por dia, recebidas e enviadas.`
      : `Pelos seus últimos ${days} dias: ${perDay} por dia, recebidas e enviadas.`,
  noPaceTitle: "Suas mensagens neste mês",
  noPaceText:
    "Cada mensagem em uma conversa individual conta uma vez, recebida ou enviada.",
  includesLabel: "Seu plano inclui",
  usedLabel: "Usadas neste mês",
  choose: (plan) => `Escolher ${plan} no Calypso`,
  seePlans: "Ver os planos no Calypso",

  openWord: "Abertos de novo",
  openTitle: "Seus quadros estão abertos",
  onPlanNow: (plan, allowed) =>
    `Agora você está no ${plan}: ${allowed} mensagens por mês.`,
  haveMessages: (allowed) => `Você tem ${allowed} mensagens neste mês.`,
  arrivedLabel: "Chegaram durante a pausa",
  seeWaiting: "Ver quem está esperando",
  seeWaitingMessage: "Quem está esperando no WhatsApp?",
};

const COPY: Readonly<Record<string, PlanCopy>> = { en, es, pt };

/** The copy for a host's locale (`pt-BR`, `es_MX`); English for any other. */
export function planCopy(locale: string | undefined): PlanCopy {
  const language = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return COPY[language] ?? en;
}
