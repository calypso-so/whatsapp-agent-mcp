/**
 * The pairing card's own words, in the three languages of the product.
 *
 * Only what the card says by itself. The sentence for "cannot pair here"
 * comes from the server, as the model is given it.
 */
export type CardCopy = {
  readonly product: string;
  readonly loading: string;
  readonly scanTitle: string;
  readonly steps: readonly [string, string, string];
  /** `{s}` is the seconds left. */
  readonly countdown: string;
  readonly nextCode: string;
  readonly codeLabel: string;
  readonly biggerScreen: string;
  readonly connecting: string;
  readonly connectedTitle: string;
  readonly connectedText: string;
  readonly whoIsWaiting: string;
  /** Sent as the person's next message when they press the button. */
  readonly whoIsWaitingMessage: string;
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
  loading: "Getting your code…",
  scanTitle: "Scan with the phone that has your WhatsApp",
  steps: [
    "Open WhatsApp",
    "Go to Linked devices",
    "Tap Link a device and scan",
  ],
  countdown:
    "This code works for {s} more seconds. The next one appears by itself.",
  nextCode: "Getting the next code…",
  codeLabel: "QR code to link your WhatsApp",
  biggerScreen: "Open on a bigger screen",
  connecting: "Your phone is connecting. This takes a few seconds.",
  connectedTitle: "Your WhatsApp is connected.",
  connectedText: "New chats will show up on your boards from here on.",
  whoIsWaiting: "Show who's waiting",
  whoIsWaitingMessage: "Show me who is waiting for a reply on WhatsApp.",
  ranOutTitle: "The codes ran out before a scan.",
  ranOutText: "Start again when your phone is ready.",
  pausedTitle: "The code stopped renewing.",
  pausedText:
    "It renews for five minutes. Start again when your phone is ready.",
  troubleTitle: "The code could not be loaded.",
  troubleText: "Try again, or open the pairing page on a bigger screen.",
  startAgain: "Start again",
  cannotTitle: "This WhatsApp can't be connected from here.",
  openThePage: "Open the page",
};

const es: CardCopy = {
  product: "WhatsApp Agent",
  loading: "Obteniendo tu código…",
  scanTitle: "Escanea con el teléfono que tiene tu WhatsApp",
  steps: [
    "Abre WhatsApp",
    "Ve a Dispositivos vinculados",
    "Toca Vincular un dispositivo y escanea",
  ],
  countdown:
    "Este código funciona {s} segundos más. El siguiente aparece por sí solo.",
  nextCode: "Obteniendo el siguiente código…",
  codeLabel: "Código QR para vincular tu WhatsApp",
  biggerScreen: "Abrir en una pantalla más grande",
  connecting: "Tu teléfono se está conectando. Tarda unos segundos.",
  connectedTitle: "Tu WhatsApp está conectado.",
  connectedText:
    "Los chats nuevos aparecerán en tus tableros a partir de ahora.",
  whoIsWaiting: "Ver quién espera",
  whoIsWaitingMessage: "Muéstrame quién espera una respuesta en WhatsApp.",
  ranOutTitle: "Los códigos se agotaron antes de escanear.",
  ranOutText: "Empieza de nuevo cuando tengas el teléfono listo.",
  pausedTitle: "El código dejó de renovarse.",
  pausedText:
    "Se renueva durante cinco minutos. Empieza de nuevo cuando tengas el teléfono listo.",
  troubleTitle: "No se pudo cargar el código.",
  troubleText:
    "Inténtalo de nuevo o abre la página de vinculación en una pantalla más grande.",
  startAgain: "Empezar de nuevo",
  cannotTitle: "Este WhatsApp no se puede conectar desde aquí.",
  openThePage: "Abrir la página",
};

const pt: CardCopy = {
  product: "WhatsApp Agent",
  loading: "Obtendo seu código…",
  scanTitle: "Escaneie com o telefone que tem o seu WhatsApp",
  steps: [
    "Abra o WhatsApp",
    "Vá em Dispositivos conectados",
    "Toque em Conectar um dispositivo e escaneie",
  ],
  countdown:
    "Este código funciona por mais {s} segundos. O próximo aparece sozinho.",
  nextCode: "Obtendo o próximo código…",
  codeLabel: "Código QR para conectar o seu WhatsApp",
  biggerScreen: "Abrir em uma tela maior",
  connecting: "Seu telefone está conectando. Leva alguns segundos.",
  connectedTitle: "Seu WhatsApp está conectado.",
  connectedText:
    "As novas conversas vão aparecer nos seus quadros a partir de agora.",
  whoIsWaiting: "Ver quem está esperando",
  whoIsWaitingMessage: "Mostre quem está esperando uma resposta no WhatsApp.",
  ranOutTitle: "Os códigos acabaram antes da leitura.",
  ranOutText: "Comece de novo quando o telefone estiver pronto.",
  pausedTitle: "O código parou de se renovar.",
  pausedText:
    "Ele se renova por cinco minutos. Comece de novo quando o telefone estiver pronto.",
  troubleTitle: "Não foi possível carregar o código.",
  troubleText: "Tente de novo ou abra a página de conexão em uma tela maior.",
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
