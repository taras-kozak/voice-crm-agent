// The call page: one screen with the CRM view, the transcript and the controls.
import type { ClientMessage, EndReason, ServerMessage } from "../shared/protocol.ts";
import { isWellFormedKey } from "../shared/message-limits.ts";
import { takeAccessCode } from "./access.ts";
import { BrowserSpeaker } from "./browser-speaker.ts";
import { CallConnection } from "./connection.ts";
import { FrameView } from "./frame-view.ts";
import { Listener, recognitionOf, type ListenerFailure } from "./listener.ts";
import { pageLocators } from "./locators.ts";
import {
  BUDGET_SPENT_WITH_VIDEO,
  CONNECTION_LOST,
  ENDINGS,
  KEY_MALFORMED,
  MICROPHONE,
  NO_ANSWER,
  NOT_SECURE,
  RECONNECTING,
  REFUSALS,
} from "./messages.ts";
import { canRecord, Recorder } from "./recorder.ts";
import { SilentSpeaker, type Speaker } from "./speaker.ts";
import { Transcript } from "./transcript.ts";
import { Transcription } from "./transcription.ts";
import { VoiceInput } from "./voice-input.ts";

function byId<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) {
    throw new Error(`The page has no ${kind.name} with id "${id}".`);
  }
  return found;
}

const ui = {
  status: byId(pageLocators.callStatus, HTMLElement),
  frame: byId(pageLocators.frame, HTMLImageElement),
  startPanel: byId(pageLocators.startPanel, HTMLElement),
  startMessage: byId(pageLocators.startMessage, HTMLElement),
  videoLine: byId(pageLocators.videoLine, HTMLElement),
  videoLink: byId(pageLocators.videoLink, HTMLAnchorElement),
  startCall: byId(pageLocators.startCall, HTMLButtonElement),
  ownKeyToggle: byId(pageLocators.ownKeyToggle, HTMLButtonElement),
  keyPanel: byId(pageLocators.keyPanel, HTMLElement),
  key: byId(pageLocators.key, HTMLInputElement),
  transcript: byId(pageLocators.transcript, HTMLElement),
  transcriptLines: byId(pageLocators.transcriptLines, HTMLOListElement),
  microphone: byId(pageLocators.microphone, HTMLButtonElement),
  microphoneReason: byId(pageLocators.microphoneReason, HTMLElement),
  textForm: byId(pageLocators.textForm, HTMLFormElement),
  textInput: byId(pageLocators.textInput, HTMLInputElement),
  sendText: byId(pageLocators.sendText, HTMLButtonElement),
  interrupt: byId(pageLocators.interrupt, HTMLButtonElement),
  endCall: byId(pageLocators.endCall, HTMLButtonElement),
};

// Read once and kept in memory only: never in storage, and no longer in the address bar.
let accessCode = takeAccessCode(window.location, window.history);
const transcript = new Transcript(ui.transcript, ui.transcriptLines);
const frames = new FrameView(ui.frame);
// A browser without speech synthesis shows the sentences only.
const hasVoice = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const speaker: Speaker = hasVoice
  ? new BrowserSpeaker(window.speechSynthesis)
  : new SilentSpeaker();
transcript.announceLines(!hasVoice);

let connection: CallConnection | undefined;
let inCall = false;
/** The server routes the page's text and interrupts: from `call_open` until `call_ending`. */
let listening = false;
/** The server or a lost connection ended the call, not the user. */
let endedByServer = false;
let keyPanelOpen = false;
/** When speech recognition gave up. The user did not turn it off since. */
let recognitionFailedAt: number | undefined;
/** When the page noticed that the connection was cut. */
let lostAt = 0;
/** Recognition can fail this long before the page notices why: it asks the server a few times. */
const NOTICED_AFTER_MS = 15_000;

function setStatus(text: string): void {
  ui.status.textContent = text;
}

function markKeyInvalid(invalid: boolean): void {
  if (invalid) {
    ui.key.setAttribute("aria-invalid", "true");
  } else {
    ui.key.removeAttribute("aria-invalid");
  }
}

/** What the page said about a key does not hold for another key. */
function forgetKeyRemark(): void {
  if (ui.key.getAttribute("aria-invalid") === "true") {
    markKeyInvalid(false);
    showStartMessage(undefined);
  }
}

/** A closed panel forgets its key: nothing typed there outlives the panel. */
function showKeyPanel(open: boolean): void {
  keyPanelOpen = open;
  if (!open) {
    ui.key.value = "";
    forgetKeyRemark();
  }
  ui.keyPanel.hidden = !open;
  ui.ownKeyToggle.setAttribute("aria-expanded", String(open));
}

/** End call works as long as there is a call; the rest only while the server listens. */
function setControls(state: "off" | "starting" | "listening" | "ending"): void {
  for (const control of [ui.textInput, ui.sendText, ui.interrupt]) {
    control.disabled = state !== "listening";
  }
  ui.endCall.disabled = state === "off";
}

function showStartMessage(text: string | undefined): void {
  ui.startMessage.hidden = text === undefined;
  ui.startMessage.textContent = text ?? "";
}

/** Only an http(s) address from the server becomes a link. Returns whether there is one. */
function showVideo(address: string | undefined): boolean {
  const valid = address !== undefined && /^https?:\/\//.test(address);
  ui.videoLine.hidden = !valid;
  if (valid) {
    ui.videoLink.href = address;
  }
  return valid;
}

function send(message: ClientMessage): void {
  connection?.send(message);
}

/** Set while the call's server writes speech down and this browser can record it. */
let transcription: Transcription | undefined;
const recorder = new Recorder({
  trackLost: () => {
    listener?.sourceLost();
    showMicrophone("opening");
  },
  trackChanged: () => {
    listener?.sourceChanged();
  },
});

const voice = new VoiceInput({
  speaker,
  transcript,
  listening: () => listening,
  interrupt,
  send,
  received: () => connection?.received ?? 0,
  // Without a connection the browser's own words are used at once.
  recordedText: (from, beforeSending) =>
    connection?.returning === true ? undefined : transcription?.textSince(from, beforeSending),
  recording: () => transcription !== undefined && recorder.recording,
  lastSound: () => (transcription === undefined ? undefined : recorder.lastSound),
  hearsOnlyUser: () => recorder.hearsOnlyUser,
});

const Recognition = recognitionOf(window);
const listener =
  Recognition === undefined
    ? undefined
    : new Listener(
        Recognition,
        {
          interim: (text, heardAt) => {
            voice.interim(text, heardAt);
          },
          final: (text, heardAt) => {
            voice.final(text, heardAt);
          },
          runEnded: () => {
            voice.runEnded();
          },
          failed: (reason) => {
            recorder.stop();
            recognitionFailedAt = reason === "failing" ? performance.now() : undefined;
            showMicrophone(reason);
          },
          listening: () => {
            showMicrophone("on");
          },
        },
        canRecord(navigator)
          ? {
              start: () => recorder.start(transcription !== undefined),
              get track() {
                return recorder.track;
              },
            }
          : undefined,
      );

/** The microphone button and the line next to it. "idle": no call, so nothing to turn on. */
function showMicrophone(state: "idle" | "opening" | "on" | "off" | ListenerFailure): void {
  if (listener === undefined) {
    ui.microphone.disabled = true;
    ui.microphoneReason.textContent = MICROPHONE.unsupported;
    return;
  }
  ui.microphone.disabled = state === "idle";
  ui.microphone.setAttribute("aria-pressed", String(state === "on" || state === "opening"));
  ui.microphoneReason.textContent = state === "idle" || state === "on" ? "" : MICROPHONE[state];
}

function toggleMicrophone(): void {
  if (listener === undefined || !listening) {
    return;
  }
  // From here the user decides whether the microphone is on.
  recognitionFailedAt = undefined;
  if (listener.on) {
    // Before the recording is gone.
    voice.finishTurn();
    stopListening();
    voice.runEnded();
    showMicrophone("off");
  } else {
    startListening();
  }
}

/** Releases the microphone: the browser's indicator goes off. */
function stopListening(): void {
  listener?.stop();
  recorder.stop();
}

function startListening(): void {
  // Before the start, which can begin or fail at once and show that.
  showMicrophone("opening");
  listener?.start();
}

/**
 * Back to the state before a call. Before a call, the note says why none started; after one,
 * why it ended.
 */
function leaveCall(note: string | undefined, by: "user" | "server" = "server"): void {
  const wasInCall = inCall;
  inCall = false;
  endedByServer = by === "server";
  listening = false;
  recognitionFailedAt = undefined;
  speaker.cancel();
  stopListening();
  voice.reset();
  transcription?.reset();
  transcription = undefined;
  showMicrophone("idle");
  connection?.close();
  connection = undefined;
  frames.clear();
  setControls("off");
  ui.textInput.value = "";
  ui.startCall.disabled = false;
  ui.startPanel.hidden = false;
  if (wasInCall) {
    showStartMessage(undefined);
    showVideo(undefined);
    setStatus(note ?? ENDINGS.user);
    if (note !== undefined) {
      transcript.add("system", note);
    }
  } else {
    setStatus("No call yet.");
    if (note !== undefined) {
      showStartMessage(note);
    }
  }
  // The control that had focus is hidden or disabled now. After a call the server ended, the user
  // may still be typing: on Start call, the next space would open a call nobody asked for.
  if (wasInCall && by === "server") {
    ui.status.focus();
  } else {
    (keyPanelOpen ? ui.key : ui.startCall).focus();
  }
}

/** The refusals that a key of the visitor's own gets around. */
const KEY_HELPS: ReadonlySet<keyof typeof REFUSALS> = new Set([
  "key_required",
  "key_rejected",
  "budget_spent",
]);

function refuse(type: keyof typeof REFUSALS, videoUrl?: string): void {
  const hasVideo = showVideo(videoUrl);
  showStartMessage(type === "budget_spent" && hasVideo ? BUDGET_SPENT_WITH_VIDEO : REFUSALS[type]);
  if (KEY_HELPS.has(type)) {
    showKeyPanel(true);
  }
  markKeyInvalid(type === "key_rejected");
}

function sayAloud(id: string, text: string): void {
  const line = transcript.add("agent", text);
  speaker.say(text, (result, aloud, failed) => {
    if (aloud) {
      voice.sentenceEnded(result.spoken, text);
    } else if (result.complete) {
      voice.sentenceShown();
    }
    // The end of the call cut it off. A goodbye may be the only word on whether the contact was
    // saved, so a screen reader reads what the voice could not finish.
    const cutByTheEnd = !result.complete && !inCall && endedByServer;
    if (failed || cutByTheEnd) {
      transcript.announceLines(true);
      // One the user stopped is not read: they went on without it.
      if (result.complete || cutByTheEnd) {
        line.announce();
      }
      line.announceLater();
    } else if (aloud) {
      transcript.announceLines(false);
    }
    // Only an interruption shortens the line. A sentence the end of the call cut off stays whole:
    // a goodbye may be the only word on whether the contact was saved.
    if (!result.complete && listening) {
      line.cutOff(result.spoken);
    }
    send({ type: "speech_done", id, ...result });
  });
}

function endedBy(reason: EndReason): void {
  leaveCall(ENDINGS[reason]);
}

function onServerMessage(message: ServerMessage): void {
  switch (message.type) {
    case "call_started":
      inCall = true;
      transcript.clear();
      // A voice that failed in the last call may work in this one.
      transcript.announceLines(!hasVoice);
      ui.startPanel.hidden = true;
      // The server holds the key for this call now: the page needs it no longer.
      showKeyPanel(false);
      setControls("starting");
      setStatus("Opening the CRM…");
      // Not End call: a user who already types would press it with the first space.
      ui.status.focus();
      break;
    case "call_open":
      listening = true;
      setControls("listening");
      setStatus("In call.");
      if (canRecord(navigator)) {
        transcription = new Transcription({
          recorder,
          send,
          sendAudio: (samples) => {
            connection?.sendAudio(samples);
          },
        });
      }
      startListening();
      ui.textInput.focus();
      break;
    case "call_ending": {
      const active = document.activeElement;
      listening = false;
      // The goodbye comes next and has a time limit: it does not wait behind older sentences.
      speaker.cancel();
      // The server takes no more words, so no more audio goes to the recognition service.
      stopListening();
      voice.dropAll();
      showMicrophone("idle");
      setControls("ending");
      setStatus("Ending the call…");
      // A disabled control keeps no focus. The status takes it, not End call: the user may be in
      // the middle of a line, and a space there would press the button.
      if (
        active === ui.textInput ||
        active === ui.sendText ||
        active === ui.interrupt ||
        active === ui.microphone
      ) {
        ui.status.focus();
      }
      break;
    }
    case "transcribed":
      transcription?.answered(message.id, message.text);
      break;
    case "say":
      if (message.about === "similar_contact") {
        voice.warnedOfSimilar();
      }
      sayAloud(message.id, message.text);
      break;
    case "action":
      transcript.add("action", message.text);
      if (message.form !== undefined) {
        voice.formIs(message.form);
      }
      break;
    case "call_ended":
      endedBy(message.reason);
      break;
    case "error":
      // After a call started the server may still fail it: the reason stays on screen.
      if (inCall) {
        leaveCall(ENDINGS.error);
      }
      showStartMessage(message.message);
      break;
    case "budget_spent":
      refuse(message.type, message.videoUrl);
      break;
    case "denied":
    case "busy":
    case "address_open":
    case "address_time":
    case "key_required":
    case "key_rejected":
      refuse(message.type);
      break;
    default:
      // A type this page does not know (a newer server): nothing to show.
      break;
  }
}

function startCall(): void {
  if (connection !== undefined) {
    return;
  }
  const key = keyPanelOpen ? ui.key.value.trim() : "";
  showVideo(undefined);
  // A call may carry a code or a key, so none starts over an unencrypted socket, not even one
  // without them. Loopback counts as secure, for development.
  if (!window.isSecureContext) {
    showStartMessage(NOT_SECURE);
    return;
  }
  // The server closes on a start it cannot parse, without a reason the page could show, so a
  // key that cannot be right never leaves.
  if (key !== "" && !isWellFormedKey(key)) {
    showStartMessage(KEY_MALFORMED);
    markKeyInvalid(true);
    ui.key.focus();
    return;
  }
  ui.startCall.disabled = true;
  showStartMessage(undefined);
  markKeyInvalid(false);
  setStatus("Connecting…");
  let answered = false;
  let statusBefore = "";
  // Events of an earlier call's socket can still arrive while the next call opens: each
  // handler acts only while its own connection is the current one.
  const own: CallConnection = new CallConnection(
    {
      type: "start_call",
      ...(accessCode === undefined ? {} : { code: accessCode }),
      ...(key === "" ? {} : { key }),
    },
    {
      message: (message) => {
        if (connection === own) {
          answered = true;
          onServerMessage(message);
        }
      },
      frame: (jpeg) => {
        if (connection === own && inCall) {
          frames.show(jpeg, () => {
            send({ type: "frame_ack" });
          });
        }
      },
      lost: () => {
        if (connection === own) {
          lostAt = performance.now();
          statusBefore = ui.status.textContent;
          setStatus(RECONNECTING);
          // Speech on its way to the server did not all arrive: the browser's own words are used.
          transcription?.reset();
        }
      },
      returned: () => {
        if (connection !== own) {
          return;
        }
        setStatus(statusBefore);
        listener?.networkBack();
        // It failed because of the outage: it starts again now that the call is back.
        if (
          listening &&
          recognitionFailedAt !== undefined &&
          recognitionFailedAt > lostAt - NOTICED_AFTER_MS
        ) {
          recognitionFailedAt = undefined;
          startListening();
        }
      },
      closed: () => {
        if (connection !== own) {
          return;
        }
        if (inCall) {
          leaveCall(CONNECTION_LOST);
        } else {
          leaveCall(answered ? undefined : NO_ANSWER);
        }
      },
    },
  );
  connection = own;
}

/** The button and the Escape key. A "save it" said before them must not arrive after them. */
function stopAgent(): void {
  voice.sendNow();
  interrupt();
}

/** The same path for the button, the Escape key and the user's voice. */
function interrupt(): void {
  if (!listening) {
    return;
  }
  speaker.cancel((heard) => {
    send({
      type: "interrupt",
      spoken: heard?.spoken ?? "",
      approximate: heard?.approximate ?? false,
    });
  });
}

function sendTypedText(): void {
  const text = ui.textInput.value.trim();
  if (!listening || text === "") {
    return;
  }
  if (speaker.speaking) {
    interrupt();
  }
  voice.sendTyped(text);
  ui.textInput.value = "";
}

// A full link pasted into the open page changes only the fragment, and the page does not reload.
window.addEventListener("hashchange", () => {
  const code = takeAccessCode(window.location, window.history);
  if (code === undefined) {
    return;
  }
  accessCode = code;
  // The link is complete now. Any other message still holds.
  if (ui.startMessage.textContent === REFUSALS.denied) {
    showStartMessage(undefined);
  }
});
ui.startCall.addEventListener("click", startCall);
ui.key.addEventListener("input", () => {
  forgetKeyRemark();
});
ui.key.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.repeat && !event.isComposing) {
    startCall();
  }
});
ui.ownKeyToggle.addEventListener("click", () => {
  showKeyPanel(!keyPanelOpen);
  if (keyPanelOpen) {
    ui.key.focus();
  }
});
ui.textForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendTypedText();
});
ui.interrupt.addEventListener("click", stopAgent);
ui.microphone.addEventListener("click", toggleMicrophone);
ui.endCall.addEventListener("click", () => {
  send({ type: "end_call" });
  leaveCall(ENDINGS.user, "user");
});
document.addEventListener("keydown", (event) => {
  // A held key repeats, and Escape during composition only cancels the composition.
  if (event.key === "Escape" && !event.repeat && !event.isComposing) {
    stopAgent();
  }
  // End call hands focus to Start call: a held Enter would press that too.
  if (event.key === "Enter" && event.repeat && event.target instanceof HTMLButtonElement) {
    event.preventDefault();
  }
});
showMicrophone("idle");
