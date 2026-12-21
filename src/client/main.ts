// The call page: one screen with the CRM view, the transcript and the controls.
import type { ClientMessage, EndReason, ServerMessage } from "../server/protocol.ts";
import { takeAccessCode } from "./access.ts";
import { CallConnection } from "./connection.ts";
import { FrameView } from "./frame-view.ts";
import { pageLocators } from "./locators.ts";
import { CONNECTION_LOST, ENDINGS, REFUSALS } from "./messages.ts";
import { SilentSpeaker, type Speaker } from "./speaker.ts";
import { Transcript } from "./transcript.ts";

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
  microphoneReason: byId(pageLocators.microphoneReason, HTMLElement),
  textForm: byId(pageLocators.textForm, HTMLFormElement),
  textInput: byId(pageLocators.textInput, HTMLInputElement),
  sendText: byId(pageLocators.sendText, HTMLButtonElement),
  interrupt: byId(pageLocators.interrupt, HTMLButtonElement),
  endCall: byId(pageLocators.endCall, HTMLButtonElement),
};

// Read once and kept in memory only: never in storage, and no longer in the address bar.
const accessCode = takeAccessCode(window.location, window.history);
const transcript = new Transcript(ui.transcript);
const frames = new FrameView(ui.frame);
const speaker: Speaker = new SilentSpeaker();

let connection: CallConnection | undefined;
let inCall = false;
let keyPanelOpen = false;

function setStatus(text: string): void {
  ui.status.textContent = text;
}

function showKeyPanel(open: boolean): void {
  keyPanelOpen = open;
  ui.keyPanel.hidden = !open;
  ui.ownKeyToggle.setAttribute("aria-expanded", String(open));
}

function setControls(enabled: boolean): void {
  for (const control of [ui.textInput, ui.sendText, ui.interrupt, ui.endCall]) {
    control.disabled = !enabled;
  }
}

function showStartMessage(text: string | undefined): void {
  ui.startMessage.hidden = text === undefined;
  ui.startMessage.textContent = text ?? "";
}

/** Only an http(s) address from the server becomes a link. */
function showVideo(address: string | undefined): void {
  const valid = address !== undefined && /^https?:\/\//.test(address);
  ui.videoLine.hidden = !valid;
  if (valid) {
    ui.videoLink.href = address;
  }
}

function send(message: ClientMessage): void {
  connection?.send(message);
}

/** Back to the state before a call. A key that was used is forgotten here. */
function leaveCall(note: string | undefined): void {
  const wasInCall = inCall;
  inCall = false;
  speaker.cancel();
  connection?.close();
  connection = undefined;
  frames.clear();
  setControls(false);
  ui.startCall.disabled = false;
  ui.startPanel.hidden = false;
  if (wasInCall) {
    ui.key.value = "";
    showKeyPanel(false);
    showStartMessage(undefined);
    showVideo(undefined);
    setStatus(note ?? ENDINGS.user);
    if (note !== undefined) {
      transcript.add("system", note);
    }
  } else {
    setStatus("No call yet.");
  }
}

function refuse(type: keyof typeof REFUSALS, videoUrl?: string): void {
  showStartMessage(REFUSALS[type]);
  showVideo(videoUrl);
  if (type !== "denied" && type !== "busy") {
    showKeyPanel(true);
  }
}

function sayAloud(id: string, text: string): void {
  const line = transcript.add("agent", text);
  speaker.say(text, (result) => {
    if (!result.complete) {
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
      ui.startPanel.hidden = true;
      setControls(true);
      setStatus("Opening the CRM…");
      break;
    case "say":
      sayAloud(message.id, message.text);
      break;
    case "action":
      transcript.add("action", message.text);
      break;
    case "call_ended":
      endedBy(message.reason);
      break;
    case "error":
      showStartMessage(message.message);
      break;
    case "budget_spent":
      refuse(message.type, message.videoUrl);
      break;
    default:
      refuse(message.type);
  }
}

function startCall(): void {
  if (connection !== undefined) {
    return;
  }
  const key = keyPanelOpen ? ui.key.value.trim() : "";
  ui.startCall.disabled = true;
  showStartMessage(undefined);
  showVideo(undefined);
  setStatus("Connecting…");
  connection = new CallConnection(
    {
      type: "start_call",
      ...(accessCode === undefined ? {} : { code: accessCode }),
      ...(key === "" ? {} : { key }),
    },
    {
      message: onServerMessage,
      frame: (jpeg) => {
        if (inCall) {
          setStatus("In call.");
          frames.show(jpeg, () => {
            send({ type: "frame_ack" });
          });
        }
      },
      closed: () => {
        if (connection !== undefined) {
          leaveCall(inCall ? CONNECTION_LOST : undefined);
        }
      },
    },
  );
}

/** The same path for the button, the Escape key and (later) the user's voice. */
function interrupt(): void {
  if (!inCall) {
    return;
  }
  const heard = speaker.cancel();
  send({
    type: "interrupt",
    spoken: heard?.spoken ?? "",
    approximate: heard?.approximate ?? false,
  });
}

function sendTypedText(): void {
  const text = ui.textInput.value.trim();
  if (!inCall || text === "") {
    return;
  }
  if (speaker.speaking) {
    interrupt();
  }
  transcript.add("user", text);
  send({ type: "user_text", text });
  ui.textInput.value = "";
}

ui.startCall.addEventListener("click", startCall);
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
ui.interrupt.addEventListener("click", interrupt);
ui.endCall.addEventListener("click", () => {
  send({ type: "end_call" });
  leaveCall(ENDINGS.user);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    interrupt();
  }
});
ui.microphoneReason.textContent = "Voice is not connected in this build: type instead.";
