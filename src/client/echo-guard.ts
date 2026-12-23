// Decides whether a recognition result is the agent's own voice coming back through the
// microphone. Browser speech recognition has no echo cancellation, so on speakers the
// recognizer hears the agent too.
import { SAVE_QUESTION } from "../server/agent/read-back.ts";
import { aboutThisContact, asksToSave, permits, SOUNDS_LIKE_SHALL_I } from "./request-words.ts";
import { changesBetween } from "./taken-words.ts";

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

/** Those of them that agree. */
const YES_WORDS = new Set(["yes", "yeah", "yep", "sure", "okay", "ok"]);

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
/** At most this share of the letters differs when a name of the agent's comes back misheard. */
const MISHEARD = 0.45;
/** Shorter words are too much alike. */
const MISHEARD_LETTERS = 4;
/** Before a "yes" this many words as the agent said them are enough: who agrees corrects nothing. */
const MISHEARD_BEFORE_YES = 2;
/** With one of these among them it takes more: "last name Testenka, yes" corrects and agrees. */
const LABELS = new Set(["name", "email", "phone", "city", "account"]);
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

type KnowsSimilar = Pick<AgentSpeech, "knowsSimilar">;

export interface AgentSpeech {
  /** The sentence being spoken now, if any. */
  speaking: string | undefined;
  /** The sentences that ended, the last one at the end. */
  ended: readonly EndedSentence[];
  /** Whether a sentence was shown after the last of those without a voice. */
  shownAfter?: boolean;
  /** Whether the user was told of a similar contact: "a new one" is a request to save then. */
  knowsSimilar?: boolean;
}

/**
 * The recognizer writes the agent's "and 1 more" with "one" too. Any other "one" stays as it is: in
 * "hold on one second" over "+1 555" it is the user's.
 */
function withCountAsDigit(text: string): string {
  return text.replaceAll(/\bone(?=\s+more\b)/gi, "1");
}

function wordsOf(text: string): string[] {
  return (
    withCountAsDigit(text)
      .toLowerCase()
      .replaceAll("’", "'")
      .replaceAll(/[^\p{L}\p{N}\s']/gu, " ")
      .split(/\s+/)
      // "anna at example dot com" is how the voice says an address that is written with signs.
      .filter((word) => word !== "" && word !== "at" && word !== "dot")
      .flatMap((word) => SHORT_FORMS.get(word) ?? [word])
  );
}

/** The sentence as far as the voice can have got with it. */
function wholeWordsOf(sentence: EndedSentence): string[] {
  if (sentence.whole === undefined) {
    return wordsOf(sentence.text);
  }
  // Counted as the voice does: an address is one word.
  const spoken = tokensOf(sentence.text).length;
  return wordsOf(
    tokensOf(sentence.whole)
      .slice(0, spoken + UNREPORTED_WORDS)
      .join(" "),
  );
}

/** Whether the last thing the agent said is a question: a "yes" to it can save. */
function isAsking(agent: AgentSpeech): boolean {
  const last = agent.speaking ?? agent.ended.at(-1)?.whole ?? agent.ended.at(-1)?.text;
  return last?.trimEnd().endsWith("?") === true;
}

/** Whether the recognizer can have written the agent's word as this one. */
function isMisheard(word: string, said: string): boolean {
  const letters = Math.max(word.length, said.length);
  return (
    Math.min(word.length, said.length) >= MISHEARD_LETTERS &&
    !/\d/.test(word + said) &&
    !ANSWER_WORDS.has(word) &&
    !ANSWER_WORDS.has(said) &&
    changesBetween(word, said) <= letters * MISHEARD
  );
}

/**
 * The words with the agent's own put back as it said them: "first name Tishiana last name Testenko
 * email" after "First name: Tetiana. Last name: Testenko. Email". Only in a piece of what the agent
 * said that holds several words in a row as it said them: a name alone, or each after its label, can
 * be the user's correction.
 */
function asSaid(words: string[], agent: AgentSpeech): string[] {
  const said = sentencesOf(agent).flat();
  const result = openingAsSaid(words, agent);
  const agrees = (index: number, other: string | undefined) => {
    const word = words[index];
    return word !== undefined && other !== undefined && (word === other || isMisheard(word, other));
  };
  for (let shift = 1 - words.length; shift < said.length; shift += 1) {
    let start = Math.max(0, -shift);
    for (let end = start; end <= words.length; end += 1) {
      if (agrees(end, said[end + shift])) {
        continue;
      }
      const piece = said.slice(start + shift, end + shift);
      if (isPieceOfAgent(words.slice(start, end), piece, words[end], agent)) {
        result.splice(start, piece.length, ...piece);
      }
      start = end + 1;
    }
  }
  return result;
}

function isPieceOfAgent(
  heard: string[],
  said: string[],
  next: string | undefined,
  agent: AgentSpeech,
): boolean {
  if (repeatsPieceOf(said, heard)) {
    return true;
  }
  const exact = heard.filter((word, index) => word === said[index]).length;
  const enough = said.some((word) => LABELS.has(word)) ? ECHO_RUN_WORDS : MISHEARD_BEFORE_YES;
  return next !== undefined && YES_WORDS.has(next) && !isAsking(agent) && exact >= enough;
}

/** How the agent opens a sentence about its own work. No correction of the user begins like that. */
const AGENT_OPENING = /^(?:i (?:am|have|will|can)|here is) /;
const OPENING_WORDS = 3;
const REQUEST_OPENINGS = new Set(["add", "hold", "call"]);
/** The user can begin a request or a correction where the name would come: these are no names. */
const NEVER_A_NAME = new Set([
  ...ANSWER_WORDS,
  ...LABELS,
  ...REQUEST_OPENINGS,
  ..."please create save change correct can could you i it".split(" "),
]);

/**
 * The names, addresses and numbers in the agent's sentences: words the recognizer can write as any
 * others ("cherry cossack" for "Yaroslav Kozlenko").
 */
function valuesIn(agent: AgentSpeech): Set<string> {
  const texts = [
    ...agent.ended.map(({ text, whole }) => whole ?? text),
    ...(agent.speaking === undefined ? [] : [agent.speaking]),
  ];
  return new Set(texts.flatMap(valuesOf));
}

function valuesOf(text: string): string[] {
  const tokens = text.split(/\s+/).filter((token) => token !== "");
  const isCapital = (token = "") => /^\p{Lu}/u.test(token) && !/^I\b/.test(token);
  const isInside = (index: number) => !/[.?!]$/.test(tokens[index - 1] ?? ".");
  return tokens
    .filter(
      (token, index) =>
        /[@\d]/.test(token) ||
        // "Last name: de Witt": what follows a label is a value, also without a capital.
        tokens[index - 1]?.endsWith(":") === true ||
        // A sentence begins with a capital too: its first word is a name when another one follows.
        (isCapital(token) &&
          (isInside(index) || (isCapital(tokens[index + 1]) && isInside(index + 1)))),
    )
    .flatMap(wordsOf);
}

/** The same for a sentence about the agent's work: whatever stands in a name's place is the name. */
function openingAsSaid(words: string[], agent: AgentSpeech): string[] {
  const result = [...words];
  const values = valuesIn(agent);
  const agrees = (word = "", other = "") => word === other || isMisheard(word, other);
  const openings = sentencesOf(agent).filter((said) => AGENT_OPENING.test(`${said.join(" ")} `));
  for (const said of openings) {
    const start = words.findIndex((_, index) =>
      said.slice(0, OPENING_WORDS).every((word, offset) => agrees(words[index + offset], word)),
    );
    if (start === -1) {
      continue;
    }
    for (const [offset, word] of said.entries()) {
      const heard = words[start + offset];
      if (
        heard === undefined ||
        (!agrees(heard, word) && (!values.has(word) || NEVER_A_NAME.has(heard)))
      ) {
        break;
      }
      result[start + offset] = word;
    }
  }
  return result;
}

/**
 * How many words the agent cannot have said. A word in the place of a name does not count: it
 * follows the agent's words as the name does, or opens the sentence.
 */
function countUnfamiliar(words: string[], agent: AgentSpeech): number {
  const values = valuesIn(agent);
  const sentences = sentencesOf(agent);
  const said = sentences.flat();
  let count = 0;
  /** Where the next word would stand in what the agent said. */
  let next = sentences.map((_, index) => sentences.slice(0, index).flat().length);
  for (const word of words) {
    let places = [...said.keys()].filter(
      (index) => word === said[index] || isMisheard(word, said[index] ?? ""),
    );
    if (places.length === 0) {
      places = next.filter((index) => values.has(said[index] ?? ""));
    }
    if (places.length === 0) {
      count += 1;
    }
    next = places.map((index) => index + 1);
  }
  return count;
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
 * it can hold the user's "never mind", and the model has to see it.
 */
export function userWords(result: string, agent: AgentSpeech): string {
  const whole = isEcho(result, agent) ? "" : result;
  const last = agent.ended.at(-1);
  if (isSilent(agent)) {
    return whole;
  }
  const sentences = sentencesOf(agent);
  const tokens = result.split(/\s+/).filter((token) => token !== "");
  const heard = tokensOf(withCountAsDigit(result)).flatMap((token, index) =>
    wordsOf(token).map((word) => ({ word, index })),
  );
  const written = heard.map(({ word }) => word);
  const words = asSaid(written, agent);
  // The user's own answer ends the echo: "no, shall I create this contact" begins with their "no".
  const answer = ownAnswerAt(words, agent);
  const before = answer === -1 ? words : words.slice(0, answer);
  const said = sentences.flat();
  const agreesAfterEcho =
    YES_WORDS.has(words[answer] ?? "") &&
    endsInPieceOf(said, before) &&
    // After a question, a word the agent did not say can be a correction.
    (isAsking(agent) && !holdsFrame(before) ? standsIn(before, said) : mostlyIn(before, said));
  const start = longestEchoStart(before, sentences);
  const cut = agreesAfterEcho ? answer : (start?.length ?? 0);
  const lastCut = heard[cut - 1];
  if (start === undefined || lastCut === undefined || cut === words.length) {
    return whole;
  }
  const echo = words.slice(0, cut);
  if (
    !agreesAfterEcho &&
    agent.speaking === undefined &&
    last !== undefined &&
    !mostlyIn(wordsOf(last.text), echo)
  ) {
    return whole;
  }
  // The rest can be made of the agent's words too ("create a contact" after "I can create a
  // contact for you"). It is the user's when the sentence was heard to its last word before it.
  const heardToTheEnd = agent.speaking === undefined && lastCut.word === sentences.at(-1)?.at(-1);
  const rest = tokens.slice(restStart(tokens, lastCut.index, heard[cut]?.index, start)).join(" ");
  if (whole === "" && !heardToTheEnd && !beginsOwnRequest(rest, echo, agent)) {
    return "";
  }
  if (!canSave(rest, agent)) {
    return rest;
  }
  // A name that was only close to the agent's can be a correction the save must not overtake.
  const isMisspelled = echo.some((word, index) => word !== written[index]);
  const saves = asksToSave(asRead(rest, agent)) || isAsking(agent);
  const isSure = standsIn(echo, said) && (!isMisspelled || !saves || holdsFrame(echo));
  return isSure ? rest : result;
}

/** Whether the last words before a "yes" are the agent's, wherever in its sentence they began. */
function endsInPieceOf(said: string[], words: string[]): boolean {
  return words.length >= ECHO_START_WORDS && standsIn(words.slice(-ECHO_START_WORDS), said);
}

/** Whether these words hold what no user says: the opening of a read-back or a warning, or the question. */
function holdsFrame(words: string[]): boolean {
  return (
    standsIn(["here", "is", "what"], words) ||
    standsIn(["crm", "already", "has"], words) ||
    standsIn(wordsOf(SAVE_QUESTION).slice(-ECHO_RUN_WORDS), words)
  );
}

/** Whether no word of the user's can be among these: a name close to the agent's can be theirs. */
export function isSurelyEcho(text: string, agent: AgentSpeech): boolean {
  const words = wordsOf(text);
  return (
    holdsFrame(words) ||
    (words.length >= ECHO_RUN_WORDS && standsIn(words, sentencesOf(agent).flat()))
  );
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
  const own = tokensOf(userWords(rest, agent));
  const words = [...tokens.slice(0, known), ...own].join(" ");
  const echo = wordsOf(tokens.slice(known, tokens.length - own.length).join(" "));
  // The model has to see what came with the permission: it can be a correction. A request to
  // create is often what the agent repeats, so there its exact words are cut.
  const canCorrect =
    permits(asRead(words, agent)) ||
    (asksToSave(asRead(words, agent)) && !standsIn(echo, sentencesOf(agent).flat()));
  return canCorrect ? text : words;
}

/**
 * The user's words in the text of a recording. A recording begins a moment before the first word
 * the browser heard, so it can open with the end of the agent's sentence, which `userWords` keeps
 * as a correction. The browser's own version tells the two apart: it did not hear those words.
 * The browser's version is used when only it holds a refusal, or when only permission to save is
 * left, or a request to save, and the recording lost words or a question mark: "don't save it" must not become "save it".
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
  const wordsLost =
    wordsOf(text).length < wordsOf(withoutOpening(browserHeard, agent, known)).length;
  const doubtLost = wordsLost || browserHeard.includes("?");
  const onlyPermissionLeft = doubtLost && canSave(text, agent) && !canSave(browserHeard, agent);
  return refusalLost || onlyPermissionLeft ? browserHeard : text;
}

/**
 * The browser's words without the first one or two of a sentence of the agent after the known ones:
 * they are too few to be cut as an echo, and the recording did not lose them.
 */
function withoutOpening(browserHeard: string, agent: AgentSpeech, known: number): string {
  const tokens = tokensOf(browserHeard);
  const rest = wordsOf(tokens.slice(known).join(" "));
  // What the agent had said before the known words cannot follow them.
  const since = { ...agent, ended: agent.ended.filter(({ agoMs }) => agoMs === 0) };
  const isOpening =
    known > 0 &&
    rest.length < ECHO_START_WORDS &&
    sentencesOf(since).some((said) => rest.every((word, index) => word === said[index]));
  return isOpening ? tokens.slice(0, known).join(" ") : browserHeard;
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

/** Whether a save is likely to follow these words alone. */
export function canSave(text: string, state: KnowsSimilar): boolean {
  const words = asRead(text, state);
  return permits(words) || asksToSave(words);
}

function asRead(text: string, { knowsSimilar }: KnowsSimilar): string {
  return knowsSimilar === true ? aboutThisContact(text) : text;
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
  while (
    cut < tokens.length &&
    standsIn(asSaid(wordsOf(tokens.slice(0, cut + 1).join(" ")), agent), said)
  ) {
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

/**
 * The text without the start of what the agent went on to say: a recording made while the agent
 * speaks on can end with its next sentence.
 */
export function withoutNextSentences(text: string, next: readonly string[]): string {
  const tokens = text.split(/\s+/).filter((token) => token !== "");
  const said = next.flatMap(wordsOf);
  const cut = tokens.findIndex((_, start) => {
    const rest = wordsOf(tokens.slice(start).join(" "));
    return (
      rest.length >= USER_WORDS &&
      rest.every((word, index) => word === said[index] || isMisheard(word, said[index] ?? ""))
    );
  });
  return cut === -1 ? text : tokens.slice(0, cut).join(" ");
}

/**
 * Whether the user asks for something in words close to the agent's question: "please create this
 * contact" over "Shall I create this contact?", or "change the last name" over that name. The word
 * the agent did not say tells them apart.
 */
function isOwnRequest(result: string, words: string[], agent: AgentSpeech): boolean {
  const said = new Set(sentencesOf(agent).flat());
  return (
    ["please", "change"].some((word) => words.includes(word) && !said.has(word)) ||
    (asksToSave(asRead(result, agent)) &&
      words.some(
        (word) => !said.has(word) && !(said.has("shall") && SOUNDS_LIKE_SHALL_I.has(word)),
      ))
  );
}

/** Whether words that no longer change hold a request that only the user can have made. */
export function isRequestOfUser(result: string, agent: AgentSpeech): boolean {
  return isOwnRequest(result, wordsOf(result), agent);
}

/**
 * Whether the user began to ask for something right after the agent's words, in the same result:
 * "create the contact", or "hold on" and "add a phone" in words the agent did not say.
 */
function beginsOwnRequest(rest: string, echo: string[], agent: AgentSpeech): boolean {
  const words = wordsOf(rest);
  const spoken = sentencesOf(agent).flat();
  const said = new Set(spoken);
  const values = valuesIn(agent);
  // Where the agent's next word is a name, "save it" or "call is Nick" can be that name, misheard.
  const [previous, before] = echo.slice(-2);
  const places = [...spoken.keys()].filter((index) => spoken[index] === before);
  // "Tetiana" stands in "tetiana@example.com" too: the word before it tells the two apart.
  const exact = places.filter((index) => spoken[index - 1] === previous);
  const isNamePlace = (exact.length > 0 ? exact : places).some((index) =>
    values.has(spoken[index + 1] ?? ""),
  );
  if (isNamePlace && !(asksToSave(asRead(rest, agent)) && words.includes("contact"))) {
    return false;
  }
  return (
    (asksToSave(asRead(rest, agent)) && isOwnRequest(rest, words, agent)) ||
    (REQUEST_OPENINGS.has(words[0] ?? "") &&
      words.filter((word) => !said.has(word)).length >= USER_WORDS)
  );
}

/** An answer too short to gain from a better recognizer: it goes to the agent as it was heard. */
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
 * the agent's own, misheard, unless the microphone does not hear the agent (`isClean`). An answer
 * such as "no" or "stop" is never too short.
 */
export function interruptsAgent(words: string, agent: AgentSpeech, isClean = false): boolean {
  const own = wordsOf(words);
  return (
    ownAnswerAt(own, agent) !== -1 ||
    (asksToSave(asRead(words, agent)) && isOwnRequest(words, own, agent)) ||
    countUnfamiliar(own, agent) >= (isClean ? 1 : USER_WORDS)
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
 * A result with an answer or a request of the user's own in it is never an echo: "yes create this
 * contact" or "please create this contact" over that very question.
 */
export function isEcho(result: string, agent: AgentSpeech): boolean {
  const words = asSaid(wordsOf(result), agent);
  const spanned = agent.ended
    .filter((sentence) => sentence.agoMs <= ECHO_SPAN_MS)
    .map((sentence) => wordsOf(sentence.text));
  const last = agent.ended.at(-1);
  const fresh = last !== undefined && last.agoMs <= ECHO_TAIL_MS ? last : undefined;
  const recent = fresh === undefined ? undefined : wordsOf(fresh.text);
  const recentWhole = fresh === undefined ? [] : wholeWordsOf(fresh);
  if (ownAnswerAt(words, agent) !== -1 || isOwnRequest(result, words, agent)) {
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
