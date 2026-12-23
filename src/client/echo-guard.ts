// Decides whether a recognition result is the agent's own voice coming back through the
// microphone. Browser speech recognition has no echo cancellation, so on speakers the
// recognizer hears the agent too.
import { permits } from "../server/agent/save-gate.ts";

/** "Mostly": at least this share of the words. */
const MOSTLY = 0.7;
/** The final result of an echo arrives late: the guard looks back this long. */
export const ECHO_TAIL_MS = 1000;
/** One result can span several sentences: those that ended this long ago still count. */
export const ECHO_SPAN_MS = 10_000;
/** That many words in a row from an earlier sentence are its echo; fewer can be an answer. */
const ECHO_RUN_WORDS = 4;

/** Words of an answer: one that is the user's makes the result theirs, whatever stands beside it. */
const ANSWER_WORDS = new Set([
  "yes",
  "yeah",
  "yep",
  "sure",
  "okay",
  "ok",
  "no",
  "nope",
  "nah",
  "incorrect",
  "not",
  "don't",
  "cannot",
  "stop",
  "wait",
  "cancel",
  "actually",
  "wrong",
  "never",
  "forget",
  "later",
]);

/** Those of them that take a permission back. */
const REFUSALS = new Set([
  "no",
  "nope",
  "cannot",
  "nah",
  "incorrect",
  "not",
  "stop",
  "wait",
  "cancel",
  "wrong",
  "never",
  "forget",
  "later",
]);

/** The recognizer writes the agent's "I am" as "I'm", and the other way round. */
const SHORT_FORMS = new Map([
  ["i'm", ["i", "am"]],
  ["i've", ["i", "have"]],
  ["i'll", ["i", "will"]],
  ["it's", ["it", "is"]],
  ["here's", ["here", "is"]],
  ["that's", ["that", "is"]],
  ["there's", ["there", "is"]],
  ["what's", ["what", "is"]],
  ["you're", ["you", "are"]],
  ["we're", ["we", "are"]],
]);

/** A piece of a phone number, as the recognizer writes it; the last one can end a phrase. */
const IS_NUMBER = /^(?:[+(]?\d[\d()./-]*[.,;:!?]*|-)$/;

/** The agent's words at the start of a result are cut off it from this many on. */
const ECHO_START_WORDS = 3;
/** The recognizer can miss or invent this many words before the echo it hears. */
const MISHEARD_AT_START = 1;
/** Fewer words than this beside the agent's own can be its voice, misheard. */
const USER_WORDS = 2;
const SHORT_ANSWER_WORDS = 2;
/** A recording can hold this many words more than the browser heard: "contact for" for "contact". */
const MORE_WORDS_RECORDED = 3;
/** The voice can get this many words further than the part of a cut-off sentence reported. */
const UNREPORTED_WORDS = 2;

/** A recording begins this long before the first word the browser heard, at most. */
export const RECORDING_LEAD_MS = 1500;

interface EndedSentence {
  /** The sentence, or its spoken part if it was cut off. */
  text: string;
  /** The whole sentence: the voice can get further than the part that was reported. */
  whole?: string;
  /** How long before the result's first words it ended; 0 when it ended after them. */
  agoMs: number;
}

export interface AgentSpeech {
  /** The sentence being spoken now, if any. */
  speaking: string | undefined;
  /** The sentences that ended, the last one at the end. */
  ended: readonly EndedSentence[];
  /** Whether a sentence was shown after the last of those without a voice. */
  shownAfter?: boolean;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replaceAll("’", "'")
    .replaceAll(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter((word) => word !== "")
    .flatMap((word) => SHORT_FORMS.get(word) ?? [word]);
}

/** The sentence as far as the voice can have got with it. */
function wholeWordsOf(sentence: EndedSentence): string[] {
  const spoken = wordsOf(sentence.text);
  return sentence.whole === undefined
    ? spoken
    : wordsOf(sentence.whole).slice(0, spoken.length + UNREPORTED_WORDS);
}

/** Whether no voice of the agent could be heard when the words were: they are the user's. */
export function isSilent(agent: AgentSpeech): boolean {
  const last = agent.ended.at(-1);
  return agent.speaking === undefined && (last === undefined || last.agoMs > ECHO_TAIL_MS);
}

/** Whether most of these words are among the others. */
function mostlyIn(words: string[], others: string[]): boolean {
  if (words.length === 0) {
    return false;
  }
  const known = new Set(others);
  return words.filter((word) => known.has(word)).length / words.length >= MOSTLY;
}

/** Whether some of these words repeat a long enough piece of the sentence, word for word. */
function repeatsPieceOf(sentence: string[], words: string[]): boolean {
  const spoken = ` ${sentence.join(" ")} `;
  return words.some((_, start) => {
    const run = words.slice(start, start + ECHO_RUN_WORDS);
    return run.length === ECHO_RUN_WORDS && spoken.includes(` ${run.join(" ")} `);
  });
}

/** The agent's sentences that can still come back through the microphone, in order. */
function sentencesOf(agent: AgentSpeech): string[][] {
  const ended = agent.ended.filter((sentence) => sentence.agoMs <= ECHO_SPAN_MS);
  return [
    ...ended.map(wholeWordsOf),
    ...(agent.speaking === undefined ? [] : [wordsOf(agent.speaking)]),
  ];
}

/**
 * Where the first answer of the user's own stands in a result, or -1. That the agent said the same
 * word is not enough to make it an echo: a read-back can hold "no" or "stop" too. The agent's
 * comes back beside a word the agent said beside it, or as a sentence of that one word. The first
 * word of a sentence can be the agent's with another word after it: the name after "Okay," is
 * often misheard.
 */
function ownAnswerAt(words: string[], agent: AgentSpeech): number {
  const sentences = sentencesOf(agent);
  const audible = sentencesOf({
    ...agent,
    ended: agent.ended.filter((sentence) => sentence.agoMs <= ECHO_TAIL_MS),
  });
  return words.findIndex((word, index) => {
    if (!ANSWER_WORDS.has(word)) {
      return false;
    }
    const pairs = [words.slice(Math.max(0, index - 1), index + 1), words.slice(index, index + 2)];
    const echoed =
      audible.some((sentence, at) =>
        opensSentence(words, index, sentence, audible[at - 1] ?? [], audible.flat()),
      ) ||
      sentences.some(
        (sentence) =>
          (words.length > 1 && sentence.length === 1 && sentence[0] === word) ||
          pairs.some((pair) => pair.length === 2 && standsIn(pair, sentence)),
      );
    return !echoed;
  });
}

/**
 * Whether this word of a result can be the start of the agent's sentence: it opens the result or
 * follows the end of the sentence before, whose last word can be a misheard name, and what comes
 * next is misheard or stands near the start. "No, the contact" over "No problem, I'm saving the
 * contact" is the user's.
 */
function opensSentence(
  words: string[],
  index: number,
  sentence: string[],
  before: string[],
  said: string[],
): boolean {
  const next = words[index + 1];
  return (
    sentence[0] === words[index] &&
    (index === 0 ||
      words[index - 1] === before.at(-1) ||
      (index > 1 &&
        !said.includes(words[index - 1] ?? "") &&
        words[index - 2] === before.at(-2))) &&
    (next === undefined || !said.includes(next) || sentence.slice(1, 3).includes(next))
  );
}

/** The agent's words found at the start of a result. */
interface EchoStart {
  /** How many of the first words they are. */
  length: number;
  /** The words that agree, less those that do not. */
  score: number;
  /** What the agent said up to the last of them, and its next word. */
  spoken: string[];
  next: string | undefined;
}

/**
 * How many of the first words repeat what the agent said, from the start of a sentence on. Each
 * word that agrees counts for the echo and each that does not counts against it, so a misheard
 * word in the middle does not end the echo when the agent's words go on after it.
 */
function echoStart(words: string[], said: string[]): EchoStart {
  const start = (skipped: number) => (skipped > MISHEARD_AT_START ? -Infinity : -skipped);
  /** The best count for the words so far against each number of the agent's words. */
  let row = [0, ...said].map((_, skipped) => start(skipped));
  let best = ECHO_START_WORDS - 1;
  let length = 0;
  let end = 0;
  for (const [index, word] of words.entries()) {
    const next = [start(index + 1)];
    for (const [position, other] of said.entries()) {
      const agrees = word === other;
      const score = Math.max(
        (row[position] ?? -Infinity) + (agrees ? 1 : -1),
        (row[position + 1] ?? -Infinity) - 1,
        (next[position] ?? -Infinity) - 1,
      );
      next.push(score);
      if (agrees && score > best) {
        best = score;
        length = index + 1;
        end = position + 1;
      }
    }
    row = next;
  }
  return { length, score: best, spoken: said.slice(0, end), next: said[end] };
}

/** The longest echo at the start of the words; of equal ones the closest, then the latest. */
function longestEchoStart(words: string[], sentences: string[][]): EchoStart | undefined {
  return sentences
    .map((_, first) => echoStart(words, sentences.slice(first).flat()))
    .toSorted((one, other) => one.length - other.length || one.score - other.score)
    .at(-1);
}

/** Whether the words begin like a sentence of the agent, as an echo that follows others does. */
function beginsAsEcho(text: string, agent: AgentSpeech): boolean {
  return (longestEchoStart(wordsOf(text), sentencesOf(agent))?.length ?? 0) > 0;
}

/**
 * The user's own words in a result; "" when it is only the agent's voice coming back. One result
 * often holds the end of the agent's sentence and the user's answer to it: the agent's words are
 * cut off its start. Only words from the start of a sentence on are cut: "first name Anna, last
 * name Shevchenko" corrects a read-back and stays whole. After a sentence has ended, its echo is
 * cut only when it holds most of the sentence, as a late echo does. Nothing is cut when that would
 * leave only permission to save and the part before it is not the agent's sentence word for word:
 * it can hold the user's "never mind", and the Save check has to see it.
 */
export function userWords(result: string, agent: AgentSpeech): string {
  const whole = isEcho(result, agent) ? "" : result;
  const last = agent.ended.at(-1);
  if (isSilent(agent)) {
    return whole;
  }
  const sentences = sentencesOf(agent);
  const tokens = result.split(/\s+/).filter((token) => token !== "");
  const heard = tokens.flatMap((token, index) => wordsOf(token).map((word) => ({ word, index })));
  const words = heard.map(({ word }) => word);
  // The user's own answer ends the echo: "no, shall I create this contact" begins with their "no".
  const answer = ownAnswerAt(words, agent);
  const before = answer === -1 ? words : words.slice(0, answer);
  const start = longestEchoStart(before, sentences);
  const cut = start?.length ?? 0;
  const lastCut = heard[cut - 1];
  if (start === undefined || lastCut === undefined || cut === words.length) {
    return whole;
  }
  const echo = words.slice(0, cut);
  if (agent.speaking === undefined && last !== undefined && !mostlyIn(wordsOf(last.text), echo)) {
    return whole;
  }
  // The rest can be made of the agent's words too ("create a contact" after "I can create a
  // contact for you"). It is the user's when the sentence was heard to its last word before it.
  const heardToTheEnd = agent.speaking === undefined && lastCut.word === sentences.at(-1)?.at(-1);
  if (whole === "" && !heardToTheEnd) {
    return "";
  }
  const said = sentences.flat();
  const rest = tokens.slice(restStart(tokens, lastCut.index, heard[cut]?.index, start)).join(" ");
  return permits(rest) && !standsIn(echo, said) ? result : rest;
}

/** Whether these words stand together in the agent's. */
function standsIn(run: string[], said: string[]): boolean {
  return ` ${said.join(" ")} `.includes(` ${run.join(" ")} `);
}

/**
 * Where the user's words begin. A number the cut would split belongs to them as a whole, unless
 * its first part is a number the agent said to its end in the sentence the echo repeats.
 */
function restStart(
  tokens: string[],
  lastCut: number,
  next: number | undefined,
  echo: EchoStart,
): number {
  const end = next === lastCut ? lastCut : lastCut + 1;
  let start = end;
  while (
    start > 0 &&
    IS_NUMBER.test(tokens[start] ?? "") &&
    IS_NUMBER.test(tokens[start - 1] ?? "")
  ) {
    start -= 1;
  }
  const number = wordsOf(tokens.slice(start, end).join(" "));
  const saidWhole =
    next !== lastCut &&
    !IS_NUMBER.test(echo.next ?? "") &&
    number.join(" ") === echo.spoken.slice(echo.spoken.length - number.length).join(" ");
  return saidWhole ? end : start;
}

export function tokensOf(text: string): string[] {
  return text.split(/\s+/).filter((token) => token !== "");
}

/**
 * The user's own words in a result whose first words were heard before the agent's voice. Those
 * are not its echo, and neither is what follows them, unless it begins like a sentence of the
 * agent: "save it but change the last name" must not become "save it".
 */
export function userWordsBegunInSilence(text: string, known: number, agent: AgentSpeech): string {
  const tokens = tokensOf(text);
  const rest = tokens.slice(known).join(" ");
  if (!beginsAsEcho(rest, agent)) {
    return text;
  }
  const words = [...tokens.slice(0, known), ...tokensOf(userWords(rest, agent))].join(" ");
  // The Save check has to see what came with the permission: it can be a correction.
  return permits(words) ? text : words;
}

/**
 * The user's words in the text of a recording. A recording begins a moment before the first word
 * the browser heard, so it can open with the end of the agent's sentence, which `userWords` keeps
 * as a correction. The browser's own version tells the two apart: it did not hear those words.
 * The browser's version is used when only it holds a refusal, or when only permission to save is
 * left and the recording lost words or a question mark: "don't save it" must not become "save it".
 * `known` is how many of the first words the browser heard before the agent's voice: the recording
 * begins with them too, though it can hold a few words more for them.
 */
export function userWordsRecorded(
  recorded: string,
  browserHeard: string,
  agent: AgentSpeech,
  known = 0,
): string {
  const text =
    known === 0
      ? withoutLeadIn(userWords(recorded, agent), browserHeard, agent)
      : withoutEchoAfter(recorded, browserHeard, agent, known);
  const refusalLost = refuses(browserHeard) && !refuses(text);
  const wordsLost = wordsOf(text).length < wordsOf(browserHeard).length;
  const doubtLost = wordsLost || browserHeard.includes("?");
  const onlyPermissionLeft = doubtLost && permits(text) && !permits(browserHeard);
  return refusalLost || onlyPermissionLeft ? browserHeard : text;
}

/**
 * The recording without the echo after the known words. The browser's version went through the same
 * rule: when it kept more words than the cut leaves, the cut took words of the user.
 */
function withoutEchoAfter(
  recorded: string,
  browserHeard: string,
  agent: AgentSpeech,
  known: number,
): string {
  const cut = userWordsBegunInSilence(recorded, echoAfter(recorded, known, agent), agent);
  return wordsOf(cut).length < wordsOf(browserHeard).length ? recorded : cut;
}

/**
 * Where a sentence of the agent begins after the known words, or the end when none does. Its first
 * word has to be right: the echo's search forgives one, and that can be the user's last.
 */
function echoAfter(recorded: string, known: number, agent: AgentSpeech): number {
  const tokens = tokensOf(recorded);
  const firstWords = new Set(sentencesOf(agent).map(([first]) => first));
  for (let at = known; at <= known + MORE_WORDS_RECORDED; at += 1) {
    const rest = tokens.slice(at).join(" ");
    const [first] = wordsOf(rest);
    if (first !== undefined && firstWords.has(first) && beginsAsEcho(rest, agent)) {
      return at;
    }
  }
  return tokens.length;
}

/** Whether the words hold a "no" of any kind. */
export function refuses(text: string): boolean {
  return wordsOf(text).some((word) => REFUSALS.has(word) || word.endsWith("n't"));
}

function withoutLeadIn(text: string, browserHeard: string, agent: AgentSpeech): string {
  // The recording holds nothing that was said before it.
  const recordedToo = agent.ended.filter((sentence) => sentence.agoMs <= RECORDING_LEAD_MS);
  const said = [...recordedToo.flatMap(wholeWordsOf), ...wordsOf(agent.speaking ?? "")];
  const tokens = tokensOf(text);
  let cut = 0;
  while (cut < tokens.length && standsIn(wordsOf(tokens.slice(0, cut + 1).join(" ")), said)) {
    cut += 1;
  }
  const leadIn = wordsOf(tokens.slice(0, cut).join(" "));
  if (
    cut === tokens.length ||
    leadIn.length < USER_WORDS ||
    mostlyIn(leadIn, wordsOf(browserHeard))
  ) {
    return text;
  }
  return tokens.slice(cut).join(" ");
}

/** An answer too short to gain from a better recognizer: it goes to the agent at once. */
export function isShortAnswer(words: string): boolean {
  const own = wordsOf(words);
  return (
    own.length <= SHORT_ANSWER_WORDS &&
    own.some((word) => ANSWER_WORDS.has(word)) &&
    own.every((word) => ANSWER_WORDS.has(word) || word === "please")
  );
}

/**
 * Whether words that may still change are enough to stop the agent. One unfamiliar word can be
 * the agent's own, misheard; an answer such as "no" or "stop" is never too short.
 */
export function interruptsAgent(words: string, agent: AgentSpeech): boolean {
  const sentences = sentencesOf(agent);
  const said = new Set(sentences.flat());
  const own = wordsOf(words);
  return (
    ownAnswerAt(own, agent) !== -1 || own.filter((word) => !said.has(word)).length >= USER_WORDS
  );
}

/**
 * While the agent speaks, a result made mostly of the sentence's words is an echo; the
 * sentence that ended just before counts too, since one result can span both. In the second
 * after a sentence, only a result that is mostly that sentence and holds most of it is an
 * echo: a late echo is the whole sentence, its last words alone may be an answer.
 * In both cases a result can also reach further back, over a read-back and the question after
 * it: it is an echo when it is mostly the last sentences' words and repeats a piece of an
 * earlier one. A piece is enough: the recognizer can split a long read-back anywhere. A piece
 * of the sentence that has just ended is not: it can be the answer to a question with options.
 * It is one again when a later sentence was only shown: that one is what the user answers.
 * A result with an answer of the user's own in it (see `ownAnswerAt`) is never an echo: "yes
 * create this contact" over that very question.
 */
export function isEcho(result: string, agent: AgentSpeech): boolean {
  const words = wordsOf(result);
  const spanned = agent.ended
    .filter((sentence) => sentence.agoMs <= ECHO_SPAN_MS)
    .map((sentence) => wordsOf(sentence.text));
  const last = agent.ended.at(-1);
  const fresh = last !== undefined && last.agoMs <= ECHO_TAIL_MS ? last : undefined;
  const recent = fresh === undefined ? undefined : wordsOf(fresh.text);
  const recentWhole = fresh === undefined ? [] : wholeWordsOf(fresh);
  if (ownAnswerAt(words, agent) !== -1) {
    return false;
  }
  if (agent.speaking !== undefined) {
    const current = wordsOf(agent.speaking);
    return (
      mostlyIn(words, [...current, ...recentWhole]) ||
      (mostlyIn(words, [...current, ...spanned.flat()]) &&
        spanned.some((sentence) => repeatsPieceOf(sentence, words)))
    );
  }
  if (recent === undefined) {
    return false;
  }
  const earlier = agent.shownAfter === true ? spanned : spanned.slice(0, -1);
  return (
    (mostlyIn(words, recentWhole) && mostlyIn(recent, words)) ||
    (mostlyIn(words, spanned.flat()) && earlier.some((sentence) => repeatsPieceOf(sentence, words)))
  );
}
