/**
 * The pairing card's own words, in the three languages of the product.
 *
 * Only what the card says by itself. The sentence for "cannot pair here"
 * comes from the server, as the model is given it.
 */
/** A short promise with one plain line under it. */
type Point = { readonly title: string; readonly text: string };

export type CardCopy = {
  readonly product: string;
  /** The welcome: what this is for, in one line each. */
  readonly headline: string;
  readonly tagline: string;
  /** Why it is safe to connect. */
  readonly trust: readonly [Point, Point, Point];
  /** What the person gets once connected. */
  readonly values: readonly [Point, Point, Point];
  readonly connect: string;
  readonly ready: string;
  readonly loading: string;
  readonly scanTitle: string;
  /** Where the scanner is in WhatsApp, as one path. */
  readonly scanPath: string;
  readonly waiting: string;
  readonly nextCode: string;
  readonly codeLabel: string;
  readonly anotherScreen: string;
  readonly connecting: string;
  readonly connectedTitle: string;
  readonly connectedText: string;
  readonly whoIsWaiting: string;
  /** Sent as the person's next message when they press the button. */
  readonly whoIsWaitingMessage: string;
  readonly whatCanIAsk: string;
  /** Sent as the person's next message when they press the button. */
  readonly whatCanIAskMessage: string;
  readonly ranOutTitle: string;
  readonly ranOutText: string;
  readonly pausedTitle: string;
  readonly pausedText: string;
  readonly troubleTitle: string;
  readonly troubleText: string;
  readonly startAgain: string;
  readonly cannotTitle: string;
  readonly openThePage: string;
};

const en: CardCopy = {
  product: "WhatsApp Agent",
  headline: "Never leave a customer waiting.",
  tagline: "Your team's WhatsApp, at a glance, right in this chat.",
  trust: [
    { title: "Read-only", text: "It never messages your customers." },
    { title: "You stay in control", text: "Unlink anytime from your phone." },
    { title: "Nothing to type", text: "No passwords. Just scan one code." },
  ],
  values: [
    {
      title: "See who's waiting",
      text: "Every unanswered chat, longest wait first.",
    },
    {
      title: "Catch up in seconds",
      text: "Any conversation, summarised for you.",
    },
    {
      title: "Know how your team did",
      text: "What each teammate handled, by day or week.",
    },
  ],
  connect: "Connect WhatsApp",
  ready: "Ready in about a minute",
  loading: "Getting your code…",
  scanTitle: "Scan with your phone",
  scanPath: "WhatsApp › Linked devices › Link a device",
  waiting: "Waiting for your scan",
  nextCode: "Getting the next code…",
  codeLabel: "QR code to link your WhatsApp",
  anotherScreen: "Use another screen",
  connecting: "Your phone is connecting. This takes a few seconds.",
  connectedTitle: "WhatsApp connected",
  connectedText: "New chats show up on your boards from now on.",
  whoIsWaiting: "See who's waiting",
  whoIsWaitingMessage: "Show me who is waiting for a reply on WhatsApp.",
  whatCanIAsk: "What can I ask?",
  whatCanIAskMessage: "What can I ask about my WhatsApp?",
  ranOutTitle: "The codes ran out before a scan.",
  ranOutText: "Start again when your phone is ready.",
  pausedTitle: "The code stopped renewing.",
  pausedText:
    "It renews for five minutes. Start again when your phone is ready.",
  troubleTitle: "The code could not be loaded.",
  troubleText: "Try again, or open the pairing page on another screen.",
  startAgain: "Start again",
  cannotTitle: "This WhatsApp can't be connected from here.",
  openThePage: "Open the page",
};

const es: CardCopy = {
  product: "WhatsApp Agent",
  headline: "Nunca dejes a un cliente esperando.",
  tagline: "El WhatsApp de tu equipo, de un vistazo, aquí en el chat.",
  trust: [
    { title: "Solo lectura", text: "Nunca envía mensajes a tus clientes." },
    {
      title: "Tú tienes el control",
      text: "Desvincúlalo cuando quieras desde tu teléfono.",
    },
    {
      title: "Nada que escribir",
      text: "Sin contraseñas. Solo escanea un código.",
    },
  ],
  values: [
    {
      title: "Mira quién espera",
      text: "Cada chat sin responder, primero el que más espera.",
    },
    {
      title: "Ponte al día en segundos",
      text: "Cualquier conversación, resumida para ti.",
    },
    {
      title: "Mira cómo le fue a tu equipo",
      text: "Lo que atendió cada persona, por día o por semana.",
    },
  ],
  connect: "Conectar WhatsApp",
  ready: "Listo en más o menos un minuto",
  loading: "Obteniendo tu código…",
  scanTitle: "Escanea con tu teléfono",
  scanPath: "WhatsApp › Dispositivos vinculados › Vincular un dispositivo",
  waiting: "Esperando tu escaneo",
  nextCode: "Obteniendo el siguiente código…",
  codeLabel: "Código QR para vincular tu WhatsApp",
  anotherScreen: "Usar otra pantalla",
  connecting: "Tu teléfono se está conectando. Tarda unos segundos.",
  connectedTitle: "WhatsApp conectado",
  connectedText: "Los chats nuevos aparecen en tus tableros desde ahora.",
  whoIsWaiting: "Ver quién espera",
  whoIsWaitingMessage: "Muéstrame quién espera una respuesta en WhatsApp.",
  whatCanIAsk: "¿Qué puedo preguntar?",
  whatCanIAskMessage: "¿Qué puedo preguntar sobre mi WhatsApp?",
  ranOutTitle: "Los códigos se agotaron antes de escanear.",
  ranOutText: "Empieza de nuevo cuando tengas el teléfono listo.",
  pausedTitle: "El código dejó de renovarse.",
  pausedText:
    "Se renueva durante cinco minutos. Empieza de nuevo cuando tengas el teléfono listo.",
  troubleTitle: "No se pudo cargar el código.",
  troubleText:
    "Inténtalo de nuevo o abre la página de vinculación en otra pantalla.",
  startAgain: "Empezar de nuevo",
  cannotTitle: "Este WhatsApp no se puede conectar desde aquí.",
  openThePage: "Abrir la página",
};

const pt: CardCopy = {
  product: "WhatsApp Agent",
  headline: "Nunca deixe um cliente esperando.",
  tagline: "O WhatsApp da sua equipe, num relance, aqui no chat.",
  trust: [
    {
      title: "Somente leitura",
      text: "Nunca envia mensagens aos seus clientes.",
    },
    {
      title: "Você no controle",
      text: "Desconecte quando quiser pelo seu telefone.",
    },
    { title: "Nada para digitar", text: "Sem senhas. Só escaneie um código." },
  ],
  values: [
    {
      title: "Veja quem está esperando",
      text: "Cada conversa sem resposta, a mais antiga primeiro.",
    },
    {
      title: "Fique em dia em segundos",
      text: "Qualquer conversa, resumida para você.",
    },
    {
      title: "Veja como foi a sua equipe",
      text: "O que cada pessoa atendeu, por dia ou por semana.",
    },
  ],
  connect: "Conectar WhatsApp",
  ready: "Pronto em cerca de um minuto",
  loading: "Obtendo seu código…",
  scanTitle: "Escaneie com o seu telefone",
  scanPath: "WhatsApp › Dispositivos conectados › Conectar um dispositivo",
  waiting: "Aguardando a leitura",
  nextCode: "Obtendo o próximo código…",
  codeLabel: "Código QR para conectar o seu WhatsApp",
  anotherScreen: "Usar outra tela",
  connecting: "Seu telefone está conectando. Leva alguns segundos.",
  connectedTitle: "WhatsApp conectado",
  connectedText:
    "As novas conversas aparecem nos seus quadros a partir de agora.",
  whoIsWaiting: "Ver quem está esperando",
  whoIsWaitingMessage: "Mostre quem está esperando uma resposta no WhatsApp.",
  whatCanIAsk: "O que posso perguntar?",
  whatCanIAskMessage: "O que posso perguntar sobre o meu WhatsApp?",
  ranOutTitle: "Os códigos acabaram antes da leitura.",
  ranOutText: "Comece de novo quando o telefone estiver pronto.",
  pausedTitle: "O código parou de se renovar.",
  pausedText:
    "Ele se renova por cinco minutos. Comece de novo quando o telefone estiver pronto.",
  troubleTitle: "Não foi possível carregar o código.",
  troubleText: "Tente de novo ou abra a página de conexão em outra tela.",
  startAgain: "Começar de novo",
  cannotTitle: "Este WhatsApp não pode ser conectado daqui.",
  openThePage: "Abrir a página",
};

const COPY: Readonly<Record<string, CardCopy>> = { en, es, pt };

/** The copy for a host's locale (`pt-BR`, `es_MX`); English for any other. */
export function cardCopy(locale: string | undefined): CardCopy {
  const language = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return COPY[language] ?? en;
}
