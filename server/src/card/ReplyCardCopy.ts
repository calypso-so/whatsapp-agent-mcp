import type { ReplyWhy } from "./ReplyCardPayload.js";

/**
 * The reply card's own words, in the three languages of the product.
 *
 * One rule runs through all of them: the card always says what happened to
 * the message before anything else, and it never says "delivered" or "read",
 * which it does not know.
 */
export type ReplyCopy = {
  readonly product: string;
  /** The words beside the dot. */
  readonly notSentYet: string;
  readonly sendingWord: string;
  readonly sentWord: string;
  readonly notSentWord: string;
  readonly notConfirmedWord: string;
  readonly windowClosedWord: string;
  readonly discardedWord: string;

  readonly replyTo: (name: string) => string;
  readonly sendingTo: (name: string) => string;
  readonly sentTo: (name: string) => string;
  readonly nothingUntilPress: string;
  readonly keepOpen: string;
  readonly wentOut: string;
  readonly alreadySent: string;
  readonly nothingWasSent: string;

  readonly checkFirstTitle: string;
  readonly checkFirst: (name: string) => string;

  /** The title and the sentence of a reply that cannot be sent from here. */
  readonly cannotTitle: Readonly<Record<ReplyWhy, string>>;
  readonly cannot: Readonly<Record<ReplyWhy, (name: string) => string>>;
  /** After the time of the customer's last message: "Ana wrote 2 days ago." */
  readonly wrote: (name: string, ago: string) => string;
  /** One line under the draft when a press sent nothing and may be repeated. */
  readonly pressAgain: Readonly<Record<ReplyWhy, string>>;

  readonly waiting: string;
  readonly replyWindow: string;
  /** Followed by nothing: the time is inside it ("9 h left"). */
  readonly left: (time: string) => string;
  readonly lastMessage: string;
  readonly closed: string;
  readonly sentAt: string;
  readonly from: string;
  readonly yourWhatsApp: string;
  readonly tried: string;

  readonly yourReply: string;
  readonly yourDraftKept: string;
  readonly send: string;
  readonly cancel: string;
  readonly openInCalypso: string;
  readonly copyDraft: string;
  readonly copied: string;
  readonly writeAgain: string;
  readonly reconnect: string;
  /** Sent as the person's next message when they press Reconnect. */
  readonly reconnectMessage: string;

  readonly sending: string;
  readonly stillSending: string;
  readonly takingLonger: string;
  readonly writeFirst: string;
  readonly tooLong: (most: number) => string;
  /** Under a sent bubble: "Sent, 12:04 PM". */
  readonly sentMeta: (time: string) => string;
  readonly customer: string;
  readonly nothingToShow: string;
};

const en: ReplyCopy = {
  product: "WhatsApp Agent",
  notSentYet: "Not sent yet",
  sendingWord: "Sending",
  sentWord: "Sent",
  notSentWord: "Not sent",
  notConfirmedWord: "Not confirmed",
  windowClosedWord: "Window closed",
  discardedWord: "Discarded",

  replyTo: (name) => `Reply to ${name}`,
  sendingTo: (name) => `Sending to ${name}`,
  sentTo: (name) => `Sent to ${name}`,
  nothingUntilPress: "Nothing is sent until you press Send.",
  keepOpen: "Keep this open for a moment.",
  wentOut: "It went out from your WhatsApp.",
  alreadySent: "This reply had already gone out from your WhatsApp.",
  nothingWasSent: "Nothing was sent.",

  checkFirstTitle: "Check before sending again",
  checkFirst: (name) =>
    `We couldn't confirm this reached ${name}. Look at the chat first, so they don't get it twice.`,

  cannotTitle: {
    window_closed: "Reply from Calypso",
    never_wrote: "Reply from Calypso",
    group: "Reply from Calypso",
    business_line: "Reply from Calypso",
    not_linked: "WhatsApp isn't linked",
    limit: "Limit reached for now",
    plan: "Not on this plan",
    busy: "Try again in a moment",
    expired: "This draft has expired",
    refused: "Reply from Calypso",
  },
  cannot: {
    window_closed: () =>
      "Replies from here stay open for 24 hours after a customer's last message.",
    never_wrote: (name) =>
      `${name} hasn't written in this chat yet. A first message is written in Calypso.`,
    group: () => "This is a group. Groups are answered in Calypso.",
    business_line: () =>
      "This chat is on your WhatsApp Business line, which can't send from here yet.",
    not_linked: () => "Link your WhatsApp, then ask for the reply again.",
    limit: () =>
      "Your workspace has sent as many replies from here as it can for now.",
    plan: () => "Your plan doesn't include sending from here.",
    busy: () => "The reply couldn't be sent just now.",
    expired: () => "It waited more than ten minutes. Ask for the reply again.",
    refused: () => "This reply can't be sent from here.",
  },
  wrote: (name, ago) => `${name} wrote ${ago}.`,
  pressAgain: {
    window_closed: "",
    never_wrote: "",
    group: "",
    business_line: "",
    not_linked:
      "Nothing was sent. Link your WhatsApp again, then press Send: it is the same reply, so it can only go out once.",
    limit:
      "Nothing was sent. Your workspace is at its limit for now. Try again later.",
    plan: "",
    busy: "Nothing was sent. Press Send to try again.",
    expired: "",
    refused: "",
  },

  waiting: "Waiting",
  replyWindow: "Reply window",
  left: (time) => `${time} left`,
  lastMessage: "Last message",
  closed: "Closed",
  sentAt: "Sent",
  from: "From",
  yourWhatsApp: "Your WhatsApp",
  tried: "Tried",

  yourReply: "Your reply",
  yourDraftKept: "Your draft, kept for you",
  send: "Send",
  cancel: "Cancel",
  openInCalypso: "Open in Calypso",
  copyDraft: "Copy draft",
  copied: "Copied",
  writeAgain: "Write it again",
  reconnect: "Reconnect",
  reconnectMessage: "Is my WhatsApp connected?",

  sending: "Sending…",
  stillSending: "Still sending…",
  takingLonger: "Taking longer than usual. Keep this open.",
  writeFirst: "Write a reply first",
  tooLong: (most) => `Keep it under ${most.toLocaleString("en")} characters`,
  sentMeta: (time) => `Sent, ${time}`,
  customer: "the customer",
  nothingToShow: "Ask for a reply to a customer to see the draft here.",
};

const es: ReplyCopy = {
  product: "WhatsApp Agent",
  notSentYet: "Sin enviar",
  sendingWord: "Enviando",
  sentWord: "Enviado",
  notSentWord: "No enviado",
  notConfirmedWord: "Sin confirmar",
  windowClosedWord: "Ventana cerrada",
  discardedWord: "Descartado",

  replyTo: (name) => `Responder a ${name}`,
  sendingTo: (name) => `Enviando a ${name}`,
  sentTo: (name) => `Enviado a ${name}`,
  nothingUntilPress: "No se envía nada hasta que pulses Enviar.",
  keepOpen: "Deja esto abierto un momento.",
  wentOut: "Salió desde tu WhatsApp.",
  alreadySent: "Esta respuesta ya había salido desde tu WhatsApp.",
  nothingWasSent: "No se envió nada.",

  checkFirstTitle: "Revisa antes de volver a enviar",
  checkFirst: (name) =>
    `No pudimos confirmar que le llegó a ${name}. Mira el chat primero, para que no lo reciba dos veces.`,

  cannotTitle: {
    window_closed: "Responde desde Calypso",
    never_wrote: "Responde desde Calypso",
    group: "Responde desde Calypso",
    business_line: "Responde desde Calypso",
    not_linked: "WhatsApp no está vinculado",
    limit: "Límite alcanzado por ahora",
    plan: "No incluido en este plan",
    busy: "Inténtalo en un momento",
    expired: "Este borrador venció",
    refused: "Responde desde Calypso",
  },
  cannot: {
    window_closed: () =>
      "Desde aquí se puede responder durante 24 horas después del último mensaje del cliente.",
    never_wrote: (name) =>
      `${name} aún no ha escrito en este chat. El primer mensaje se escribe en Calypso.`,
    group: () => "Es un grupo. Los grupos se responden en Calypso.",
    business_line: () =>
      "Este chat está en tu línea de WhatsApp Business, que aún no envía desde aquí.",
    not_linked: () => "Vincula tu WhatsApp y vuelve a pedir la respuesta.",
    limit: () =>
      "Tu espacio ya envió todas las respuestas que puede desde aquí por ahora.",
    plan: () => "Tu plan no incluye enviar desde aquí.",
    busy: () => "No se pudo enviar la respuesta en este momento.",
    expired: () => "Esperó más de diez minutos. Vuelve a pedir la respuesta.",
    refused: () => "Esta respuesta no se puede enviar desde aquí.",
  },
  wrote: (name, ago) => `${name} escribió ${ago}.`,
  pressAgain: {
    window_closed: "",
    never_wrote: "",
    group: "",
    business_line: "",
    not_linked:
      "No se envió nada. Vincula tu WhatsApp de nuevo y pulsa Enviar: es la misma respuesta, así que solo puede salir una vez.",
    limit:
      "No se envió nada. Tu espacio llegó a su límite por ahora. Inténtalo más tarde.",
    plan: "",
    busy: "No se envió nada. Pulsa Enviar para intentarlo de nuevo.",
    expired: "",
    refused: "",
  },

  waiting: "Esperando",
  replyWindow: "Ventana de respuesta",
  left: (time) => `quedan ${time}`,
  lastMessage: "Último mensaje",
  closed: "Cerró",
  sentAt: "Enviado",
  from: "Desde",
  yourWhatsApp: "Tu WhatsApp",
  tried: "Intento",

  yourReply: "Tu respuesta",
  yourDraftKept: "Tu borrador, guardado",
  send: "Enviar",
  cancel: "Cancelar",
  openInCalypso: "Abrir en Calypso",
  copyDraft: "Copiar borrador",
  copied: "Copiado",
  writeAgain: "Escribirla de nuevo",
  reconnect: "Reconectar",
  reconnectMessage: "¿Mi WhatsApp está conectado?",

  sending: "Enviando…",
  stillSending: "Sigue enviando…",
  takingLonger: "Está tardando más de lo normal. Deja esto abierto.",
  writeFirst: "Escribe una respuesta primero",
  tooLong: (most) => `Que no pase de ${most.toLocaleString("es")} caracteres`,
  sentMeta: (time) => `Enviado, ${time}`,
  customer: "el cliente",
  nothingToShow: "Pide una respuesta para un cliente y verás el borrador aquí.",
};

const pt: ReplyCopy = {
  product: "WhatsApp Agent",
  notSentYet: "Ainda não enviada",
  sendingWord: "Enviando",
  sentWord: "Enviada",
  notSentWord: "Não enviada",
  notConfirmedWord: "Sem confirmação",
  windowClosedWord: "Janela fechada",
  discardedWord: "Descartada",

  replyTo: (name) => `Responder a ${name}`,
  sendingTo: (name) => `Enviando para ${name}`,
  sentTo: (name) => `Enviada para ${name}`,
  nothingUntilPress: "Nada é enviado até você tocar em Enviar.",
  keepOpen: "Deixe isto aberto por um momento.",
  wentOut: "Saiu do seu WhatsApp.",
  alreadySent: "Esta resposta já tinha saído do seu WhatsApp.",
  nothingWasSent: "Nada foi enviado.",

  checkFirstTitle: "Confira antes de enviar de novo",
  checkFirst: (name) =>
    `Não conseguimos confirmar que chegou a ${name}. Veja a conversa primeiro, para que não receba duas vezes.`,

  cannotTitle: {
    window_closed: "Responda pelo Calypso",
    never_wrote: "Responda pelo Calypso",
    group: "Responda pelo Calypso",
    business_line: "Responda pelo Calypso",
    not_linked: "O WhatsApp não está conectado",
    limit: "Limite atingido por enquanto",
    plan: "Não incluído neste plano",
    busy: "Tente de novo em instantes",
    expired: "Este rascunho expirou",
    refused: "Responda pelo Calypso",
  },
  cannot: {
    window_closed: () =>
      "Daqui é possível responder por 24 horas depois da última mensagem do cliente.",
    never_wrote: (name) =>
      `${name} ainda não escreveu nesta conversa. A primeira mensagem é escrita no Calypso.`,
    group: () => "É um grupo. Os grupos são respondidos no Calypso.",
    business_line: () =>
      "Esta conversa está na sua linha do WhatsApp Business, que ainda não envia daqui.",
    not_linked: () => "Conecte o seu WhatsApp e peça a resposta de novo.",
    limit: () =>
      "O seu espaço já enviou todas as respostas que pode daqui por enquanto.",
    plan: () => "O seu plano não inclui enviar daqui.",
    busy: () => "Não foi possível enviar a resposta agora.",
    expired: () => "Esperou mais de dez minutos. Peça a resposta de novo.",
    refused: () => "Esta resposta não pode ser enviada daqui.",
  },
  wrote: (name, ago) => `${name} escreveu ${ago}.`,
  pressAgain: {
    window_closed: "",
    never_wrote: "",
    group: "",
    business_line: "",
    not_linked:
      "Nada foi enviado. Conecte o seu WhatsApp de novo e toque em Enviar: é a mesma resposta, então só pode sair uma vez.",
    limit:
      "Nada foi enviado. O seu espaço chegou ao limite por enquanto. Tente mais tarde.",
    plan: "",
    busy: "Nada foi enviado. Toque em Enviar para tentar de novo.",
    expired: "",
    refused: "",
  },

  waiting: "Esperando",
  replyWindow: "Janela de resposta",
  left: (time) => `restam ${time}`,
  lastMessage: "Última mensagem",
  closed: "Fechou",
  sentAt: "Enviada",
  from: "De",
  yourWhatsApp: "Seu WhatsApp",
  tried: "Tentativa",

  yourReply: "Sua resposta",
  yourDraftKept: "Seu rascunho, guardado",
  send: "Enviar",
  cancel: "Cancelar",
  openInCalypso: "Abrir no Calypso",
  copyDraft: "Copiar rascunho",
  copied: "Copiado",
  writeAgain: "Escrever de novo",
  reconnect: "Reconectar",
  reconnectMessage: "Meu WhatsApp está conectado?",

  sending: "Enviando…",
  stillSending: "Ainda enviando…",
  takingLonger: "Está demorando mais que o normal. Deixe isto aberto.",
  writeFirst: "Escreva uma resposta primeiro",
  tooLong: (most) => `No máximo ${most.toLocaleString("pt")} caracteres`,
  sentMeta: (time) => `Enviada, ${time}`,
  customer: "o cliente",
  nothingToShow: "Peça uma resposta para um cliente e veja o rascunho aqui.",
};

const COPY: Readonly<Record<string, ReplyCopy>> = { en, es, pt };

/** The copy for a host's locale (`pt-BR`, `es_MX`); English for any other. */
export function replyCopy(locale: string | undefined): ReplyCopy {
  const language = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return COPY[language] ?? en;
}
