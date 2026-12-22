// The ids of the page's elements, in one place for the page code and for the tests that
// drive the page. `public/index.html` spells the same ids.
export const pageLocators = {
  callStatus: "call-status",
  frame: "crm-frame",
  startPanel: "start-panel",
  notice: "call-notice",
  startMessage: "start-message",
  videoLine: "video-line",
  videoLink: "video-link",
  startCall: "start-call",
  ownKeyToggle: "own-key-toggle",
  keyPanel: "key-panel",
  key: "claude-key",
  keyNotice: "key-notice",
  transcript: "transcript",
  microphone: "microphone",
  microphoneReason: "microphone-reason",
  textForm: "text-form",
  textInput: "text-input",
  sendText: "send-text",
  interrupt: "interrupt",
  endCall: "end-call",
} as const;
