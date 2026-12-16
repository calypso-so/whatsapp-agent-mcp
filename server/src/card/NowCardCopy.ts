/**
 * The "right now" card's own words, in the three languages of the product.
 */
export type NowCopy = {
  readonly product: string;
  /** The word beside the dot. */
  readonly waitingWord: (waiting: number) => string;
  readonly caughtUpWord: string;
  readonly notLinkedWord: string;
  readonly waitingTitle: (waiting: number) => string;
  /** Followed by nothing: the wait is inside it ("42 min"). */
  readonly longest: (wait: string) => string;
  readonly caughtUpTitle: string;
  readonly everyChatAnswered: string;
  readonly noOpenChats: string;
  readonly notLinkedTitle: string;
  readonly notLinkedText: string;
  readonly checkConnection: string;
  /** Sent as the person's next message when they press the button. */
  readonly checkConnectionMessage: string;
  readonly openChats: string;
  readonly unread: string;
  /** Shown in place of the API's "nobody". */
  readonly unassigned: string;
  readonly moreWaiting: (more: number) => string;
  readonly seeAll: string;
  /** Followed by a time: "As of today, 7:42 PM". */
  readonly asOf: string;
  readonly teamWeek: string;
  /** Sent as the person's next message when they press the button. */
  readonly teamWeekMessage: string;
  readonly nothingToShow: string;
};

const en: NowCopy = {
  product: "WhatsApp Agent",
  waitingWord: (waiting) => `${waiting} waiting`,
  caughtUpWord: "All caught up",
  notLinkedWord: "Not linked",
  waitingTitle: (waiting) =>
    waiting === 1
      ? "1 customer is waiting"
      : `${waiting} customers are waiting`,
  longest: (wait) => `The longest has waited ${wait}.`,
  caughtUpTitle: "Nobody is waiting",
  everyChatAnswered: "Every open chat has a reply.",
  noOpenChats: "There are no open chats.",
  notLinkedTitle: "No WhatsApp is linked yet",
  notLinkedText: "Link your WhatsApp to see who is waiting.",
  checkConnection: "Check the connection",
  checkConnectionMessage: "Is my WhatsApp connected?",
  openChats: "Open chats",
  unread: "Unread",
  unassigned: "Unassigned",
  moreWaiting: (more) => `and ${more} more waiting`,
  seeAll: "Open the boards in Calypso",
  asOf: "As of",
  teamWeek: "How did the team do this week?",
  teamWeekMessage: "How did my team do on WhatsApp this week?",
  nothingToShow: "Ask how your WhatsApp stands to see who is waiting.",
};

const es: NowCopy = {
  product: "WhatsApp Agent",
  waitingWord: (waiting) => `${waiting} esperando`,
  caughtUpWord: "Todo al día",
  notLinkedWord: "Sin vincular",
  waitingTitle: (waiting) =>
    waiting === 1
      ? "1 cliente está esperando"
      : `${waiting} clientes están esperando`,
  longest: (wait) => `El que más espera lleva ${wait}.`,
  caughtUpTitle: "Nadie está esperando",
  everyChatAnswered: "Todos los chats abiertos tienen respuesta.",
  noOpenChats: "No hay chats abiertos.",
  notLinkedTitle: "Aún no hay un WhatsApp vinculado",
  notLinkedText: "Vincula tu WhatsApp para ver quién espera.",
  checkConnection: "Revisar la conexión",
  checkConnectionMessage: "¿Mi WhatsApp está conectado?",
  openChats: "Chats abiertos",
  unread: "Sin leer",
  unassigned: "Sin asignar",
  moreWaiting: (more) => `y ${more} más esperando`,
  seeAll: "Abrir los tableros en Calypso",
  asOf: "Al",
  teamWeek: "¿Cómo le fue al equipo esta semana?",
  teamWeekMessage: "¿Cómo le fue a mi equipo en WhatsApp esta semana?",
  nothingToShow: "Pregunta cómo está tu WhatsApp para ver quién espera.",
};

const pt: NowCopy = {
  product: "WhatsApp Agent",
  waitingWord: (waiting) => `${waiting} esperando`,
  caughtUpWord: "Tudo em dia",
  notLinkedWord: "Não conectado",
  waitingTitle: (waiting) =>
    waiting === 1
      ? "1 cliente está esperando"
      : `${waiting} clientes estão esperando`,
  longest: (wait) => `Quem mais espera aguarda há ${wait}.`,
  caughtUpTitle: "Ninguém está esperando",
  everyChatAnswered: "Todas as conversas abertas têm resposta.",
  noOpenChats: "Não há conversas abertas.",
  notLinkedTitle: "Ainda não há um WhatsApp conectado",
  notLinkedText: "Conecte o seu WhatsApp para ver quem está esperando.",
  checkConnection: "Verificar a conexão",
  checkConnectionMessage: "Meu WhatsApp está conectado?",
  openChats: "Conversas abertas",
  unread: "Não lidas",
  unassigned: "Sem responsável",
  moreWaiting: (more) => `e mais ${more} esperando`,
  seeAll: "Abrir os quadros no Calypso",
  asOf: "Em",
  teamWeek: "Como foi a equipe esta semana?",
  teamWeekMessage: "Como foi a minha equipe no WhatsApp esta semana?",
  nothingToShow: "Pergunte como está o seu WhatsApp para ver quem espera.",
};

const COPY: Readonly<Record<string, NowCopy>> = { en, es, pt };

/** The copy for a host's locale (`pt-BR`, `es_MX`); English for any other. */
export function nowCopy(locale: string | undefined): NowCopy {
  const language = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return COPY[language] ?? en;
}
