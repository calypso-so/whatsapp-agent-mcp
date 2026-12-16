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
  /** On a phone, which cannot scan its own screen: how to go on. */
  readonly secondScreenTitle: string;
  readonly secondScreenText: string;
  readonly copyTheLink: string;
  readonly linkCopied: string;
  readonly anotherPhone: string;
  /** The words of the report on a line that was linked before. */
  readonly report: ReportCopy;
};

/**
 * What the card says of a line that was linked before: where it stands, in
 * a word and a sentence, and the facts under them. The words that end in a
 * time ("Unlinked", "Last linked") are followed by one, said by `CardTimes`.
 */
export type ReportCopy = {
  readonly notLinked: string;
  readonly relinkTitle: string;
  readonly relinkText: string;
  readonly reconnect: string;
  readonly relinkCaption: string;
  /** Followed by how long ago: "Unlinked 12 minutes ago". */
  readonly unlinked: string;
  /** Followed by when: "Last linked today, 7:19 PM". */
  readonly lastLinked: string;
  readonly waitingForScan: string;
  readonly codeRenews: string;
  readonly nothingToType: string;
  readonly linking: string;
  readonly linkingTitle: string;
  readonly linkingText: string;
  readonly linked: string;
  readonly linkedTitle: string;
  readonly linkedText: string;
  /** Followed by when: "Linked today, 7:42 PM". */
  readonly linkedSince: string;
  readonly linkedJustNow: string;
  readonly readOnly: string;
  readonly paused: string;
  readonly pausedText: string;
  readonly comingBack: string;
  readonly comingBackTitle: string;
  readonly comingBackText: string;
  /** Followed by how long ago: "Dropped 2 minutes ago". */
  readonly dropped: string;
  readonly checksByItself: string;
  readonly checkingAgain: string;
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
  secondScreenTitle: "Link from a second screen",
  secondScreenText:
    "The code is scanned with the phone that has your WhatsApp, so that phone can't show it. Open this chat on a computer and connect from there, or copy the link and open it on another screen.",
  copyTheLink: "Copy the link",
  linkCopied: "Link copied",
  anotherPhone: "My WhatsApp is on another phone",
  report: {
    notLinked: "Not linked",
    relinkTitle: "Your WhatsApp isn't linked",
    relinkText:
      "New chats aren't reaching your boards until you link it again.",
    reconnect: "Reconnect WhatsApp",
    relinkCaption: "One scan from your phone. About a minute.",
    unlinked: "Unlinked",
    lastLinked: "Last linked",
    waitingForScan: "Waiting for scan",
    codeRenews: "The code renews by itself",
    nothingToType: "Nothing to type, no password",
    linking: "Linking",
    linkingTitle: "Linking your WhatsApp",
    linkingText: "Keep WhatsApp open on your phone.",
    linked: "Linked",
    linkedTitle: "Your WhatsApp is linked",
    linkedText: "New chats are reaching your boards.",
    linkedSince: "Linked",
    linkedJustNow: "Linked just now",
    readOnly: "Read-only: it never messages your customers",
    paused: "Paused",
    pausedText: "New chats are paused. Resume them in Calypso.",
    comingBack: "Coming back",
    comingBackTitle: "Your WhatsApp is coming back by itself",
    comingBackText: "Nothing to do. This usually takes under a minute.",
    dropped: "Dropped",
    checksByItself: "This card checks again by itself",
    checkingAgain: "Checking again in a few seconds",
  },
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
  secondScreenTitle: "Vincúlalo desde otra pantalla",
  secondScreenText:
    "El código se escanea con el teléfono que tiene tu WhatsApp, así que ese teléfono no puede mostrarlo. Abre este chat en una computadora y conéctalo desde ahí, o copia el enlace y ábrelo en otra pantalla.",
  copyTheLink: "Copiar el enlace",
  linkCopied: "Enlace copiado",
  anotherPhone: "Mi WhatsApp está en otro teléfono",
  report: {
    notLinked: "Sin vincular",
    relinkTitle: "Tu WhatsApp no está vinculado",
    relinkText:
      "Los chats nuevos no llegan a tus tableros hasta que lo vincules de nuevo.",
    reconnect: "Reconectar WhatsApp",
    relinkCaption: "Un escaneo desde tu teléfono. Más o menos un minuto.",
    unlinked: "Desvinculado",
    lastLinked: "Última vinculación",
    waitingForScan: "Esperando el escaneo",
    codeRenews: "El código se renueva solo",
    nothingToType: "Nada que escribir, sin contraseña",
    linking: "Vinculando",
    linkingTitle: "Vinculando tu WhatsApp",
    linkingText: "Mantén WhatsApp abierto en tu teléfono.",
    linked: "Vinculado",
    linkedTitle: "Tu WhatsApp está vinculado",
    linkedText: "Los chats nuevos están llegando a tus tableros.",
    linkedSince: "Vinculado",
    linkedJustNow: "Vinculado hace un momento",
    readOnly: "Solo lectura: nunca envía mensajes a tus clientes",
    paused: "En pausa",
    pausedText: "Los chats nuevos están en pausa. Reanúdalos en Calypso.",
    comingBack: "Volviendo",
    comingBackTitle: "Tu WhatsApp está volviendo solo",
    comingBackText: "No hay nada que hacer. Suele tardar menos de un minuto.",
    dropped: "Se cayó",
    checksByItself: "Esta tarjeta vuelve a comprobar sola",
    checkingAgain: "Comprobando de nuevo en unos segundos",
  },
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
  secondScreenTitle: "Conecte a partir de outra tela",
  secondScreenText:
    "O código é lido com o telefone que tem o seu WhatsApp, então esse telefone não pode mostrá-lo. Abra esta conversa em um computador e conecte por lá, ou copie o link e abra em outra tela.",
  copyTheLink: "Copiar o link",
  linkCopied: "Link copiado",
  anotherPhone: "Meu WhatsApp está em outro telefone",
  report: {
    notLinked: "Não conectado",
    relinkTitle: "Seu WhatsApp não está conectado",
    relinkText:
      "As novas conversas não chegam aos seus quadros até você conectar de novo.",
    reconnect: "Reconectar WhatsApp",
    relinkCaption: "Uma leitura com o seu telefone. Cerca de um minuto.",
    unlinked: "Desconectado",
    lastLinked: "Última conexão",
    waitingForScan: "Aguardando a leitura",
    codeRenews: "O código se renova sozinho",
    nothingToType: "Nada para digitar, sem senha",
    linking: "Conectando",
    linkingTitle: "Conectando o seu WhatsApp",
    linkingText: "Mantenha o WhatsApp aberto no seu telefone.",
    linked: "Conectado",
    linkedTitle: "Seu WhatsApp está conectado",
    linkedText: "As novas conversas estão chegando aos seus quadros.",
    linkedSince: "Conectado",
    linkedJustNow: "Conectado agora mesmo",
    readOnly: "Somente leitura: nunca envia mensagens aos seus clientes",
    paused: "Em pausa",
    pausedText: "As novas conversas estão em pausa. Retome-as no Calypso.",
    comingBack: "Voltando",
    comingBackTitle: "Seu WhatsApp está voltando sozinho",
    comingBackText: "Não há nada a fazer. Costuma levar menos de um minuto.",
    dropped: "Caiu",
    checksByItself: "Este cartão verifica de novo sozinho",
    checkingAgain: "Verificando de novo em alguns segundos",
  },
};

const COPY: Readonly<Record<string, CardCopy>> = { en, es, pt };

/** The copy for a host's locale (`pt-BR`, `es_MX`); English for any other. */
export function cardCopy(locale: string | undefined): CardCopy {
  const language = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return COPY[language] ?? en;
}
