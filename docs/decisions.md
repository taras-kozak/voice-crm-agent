# Decisions and their reasons

What was decided while this demo was built, why, and what was turned down. Each entry links to the plan that
holds the details. Measurements and trials are in [what-we-tried.md](what-we-tried.md).

- **Changed** marks a decision that replaced an earlier one, with the reason.
- Where nobody wrote a reason down, the question is listed [at the end](#no-reason-on-record).

"The maintainer" is the owner of the repository, who made the test calls.

## What the demo is

- **One workflow, from start to finish: create a contact.** It is what the demo is for. The driver's structure
  allows more. [Plan][main]
- **No editing or deleting of a saved contact.** Both came up. The demo is about creating one, and in a shared
  CRM a mistake would touch other people's records. After a save the agent says that it cannot change the record.
  [Plan][main]
- **The agent works in the CRM's own pages.** The point is to watch it work. Rejected: creating the record through
  the REST API and only showing the form. [Plan][driver]
- **A link that opens the demo.** Reviewers try it alone first, and a local run takes four setup steps and a key.
  Rejected: only a repository and a video. [Plan][main]
- **Changed: open to everyone, no access code.** At first a call needed a code from the link, because strangers
  would spend a paid budget. With a free key they cost no money, and the code kept out the people the demo is for:
  its plain address only said that the link was incomplete. `ACCESS_CODE` stays as a setting for a closed server.
  [Plan][open-demo]
- **English only, for listening and speaking.** No reason is on record. [Limits][readme-limits]

## The model

- **Changed: Gemini in place of Claude.** The agent was built on Claude, whose API needs paid credit. The hosted
  demo had none, so every visitor needed a key, and the maintainer wanted to make the first real calls without
  paying. Google has a free tier, so Gemini was added as a second choice. Rejected: the free models of OpenRouter, with 50 requests a day, enough for only a few calls.
  [Plan][gemini-key]
- **Then Gemini only.** Every real call and every fix was made on Gemini, so a visitor with a Claude key would have
  got a call that nobody had checked. Rejected: hiding Claude behind a setting, since each change to the prompt
  would need voice tests on both. The price is that there is no second company when Google is down.
  [Plan][gemini-only]
- **`gemini-3.5-flash-lite`.** On a free key it made 35 requests in one call; `gemini-3.8-flash` was refused after
  four or five. [Plan][voice-echo]
- **Changed: the thinking level is "minimal", not "low".** Users waited 3 to 5 seconds. "Minimal" is the fastest
  level and this model's own default. It is a setting, because not every model takes it. Rejected: a shorter pause
  after the user's words, which would cut off someone who stops to think. [Plan][answer-sooner]
- **Changed: the model is named by a setting, `AGENT_MODEL`.** Gemini's name was all over the server, so a second
  company would have meant changes everywhere. Now everything about a company is one entry in one file. An old
  setting stops the server, or it would run on another model than its owner chose. [Plan][model-settings]
- **A person switches the model, never the server.** Until a second model has passed the checks, the server would
  switch to one that nobody has heard. [Plan][switchable]
- **No admin page for switching.** It would be one more way in to protect, to save a few seconds. A changed variable
  and a restarted deploy do the same. [Plan][switchable]
- **Changed: no backup model.** Slow requests were to go to a second Gemini model. In real calls the two we tried made up
  a phone number, tried to save unasked and changed a last name, so the change was closed unmerged.
  [Trial][tried], [PR 39][pr39]
- **A request that stays silent for 2 seconds is sent again, to the same model.** Normal replies took at most 2.2
  seconds, the slow ones over 7, and nothing lay between. The first complete reply that can be used wins. Only at
  the thinking level "minimal": above it the silence is the model thinking. [Plan][even-pauses]
- **Slow replies that remain are accepted.** The likely cause is load at Google, which this server cannot change. An
  ordinary paid key promises no faster replies. [Limits][readme-limits]
- **The second request asks for Google's priority tier.** That tier costs more, so only the request a
  user is already waiting for asks for it, with every key and without a setting. That it is faster is taken from
  Google's documentation: we have no key with that tier to try. [Plan][priority]
- **Postponed: the AI SDK's provider packages.** They passed a trial against fake servers, and are needed only when
  another company's model is wanted. Rejected: the whole `ai` package (33 packages instead of nine, for a
  tool loop we already have) and a gateway (one more company that hears the call, can fail and takes a fee).
  [Plan][switchable], [Trial][postponed]
- **Plain `fetch`, not Google's SDK.** The SDK adds 38 packages, one with an install script that is blocked here,
  for one streaming request and one key check. [Plan][gemini-key]
- **`generateContent` for the agent, not the newer Interactions API.** We send the whole history with each request, so it stays
  with us and only grows, as the loop expects. Writing speech down does use Interactions, since that model answers
  nowhere else. [Plan][gemini-key]
- **Our own tool loop.** Interruptions, unfinished actions and the check before a save need control between two
  actions. Rejected: a ready-made tool runner, and a hosted loop, which adds a round trip to each action.
  [Plan][agent-loop]

## The voice

- **The browser listens and speaks.** It costs nothing and needs no extra key. Rejected: a paid speech service such
  as Deepgram, still the next step if browser speech cannot hold a call, and a speech-to-speech model, which would
  replace the tool loop the demo is about. [Plan][recognition]
- **Changed: Gemini writes the user's words down.** In the first real call the browser misheard almost every name
  and address, while `gemini-transcribe-1` got both right from the same recording. A general Gemini model was as
  accurate and three times slower. The browser still notices that somebody speaks, so interrupting stays fast, and
  its words are the fallback. Rejected for now: the streaming model on the Live API, which needs a second
  connection and would lose that fallback. [Plan][transcription]
- **Not on phones.** There the recognizer and a recording take the microphone from each other. [Plan][transcription]
- **Each action carries the sentence that is spoken with it.** The next action waits for that sentence, so what you
  hear is what you see. Rejected: a separate `speak` tool, with twice the calls and nothing to tie a sentence to
  its action. [Plan][agent-loop]
- **Text the model writes beside an action is not spoken.** It would stand between the user's words and the action,
  often repeating the action's own sentence. The model is told that nobody heard it. [Plan][heard-and-said]
- **An interruption never rewrites the history.** A note says how much of the sentence the user heard. Rejected:
  shortening the old message, which could make the API refuse the request. [Plan][agent-loop]
- **An interrupted form finishes the field it is typing.** Stopping in the middle leaves "Ann" in the form;
  finishing all fields keeps the user waiting about ten seconds. [Plan][agent-loop]
- **Changed: the computer's own sound is taken out of the microphone.** On loudspeakers the agent answered itself.
  First its words were cut out by comparing text, which was not reliable enough. That comparison still runs
  everywhere, and on phones, older browsers and a refused permission the page has no other guard.
  [Plan][only-the-user]
- **Changed: with a clean microphone one word stops the agent, not two.** The second word was a guard against the
  agent's own voice, and with that voice taken out it only made the agent talk on. Elsewhere two are still needed. Rejected: stopping at any sound, since a cough or a door would
  do it, and the voice cannot resume in the middle of a sentence. [Plan][hear-sooner]
- **Changed: the agent waits for 1.5 seconds of silence, not 0.7.** It talked over people who stopped to think.
  After words like "her email is" it waits 2.5. "No" waits too: it often begins a correction.
  [Plan][wait]
- **Rejected: asking the model whether the user has finished.** That costs a request and more time than the pause.
  [Plan][at-once]
- **Opening the form and filling it is one action.** The model used to be asked four times, about ten seconds of
  silence. The prompt already described the steps, and it still took them one by one; a single tool leaves it no
  choice. [Plan][fewer-steps]
- **When a value is corrected, the later one counts.** The model is told so, together with a note that the new words
  go on from the last ones. Rejected: a list of words such as "sorry". [Plan][hear-sooner]
- **After a save the agent asks about another contact.** It used to offer to open the record, which the browser was
  already showing. [Plan][record-open]
- **A call survives a short loss of the internet.** The server keeps it for 30 seconds, and no longer, because it
  holds one of the few places. Each side repeats what the other missed. Rejected: only accepting the new connection,
  since a lost "yes" would leave two different conversations; and waiting for the browser to report the closed
  connection, which can take minutes, so the page pings the server. A save that was already clicked is finished
  before the browser closes. [Plan][resume]

## Saving, and what the agent may claim

- **Nothing is saved without the user's agreement, as the model judges it, and code checks what it can.** A saved contact cannot be undone here. Rejected: only
  an instruction in the prompt, which is no guarantee. [Plan][agent-tools]
- **Changed: the model judges the agreement, the code checks facts.** At first a list of phrases decided. It grew with
  every call and still refused eight clear requests in one, all of which the model had understood. The code now
  checks what needs no meaning: the form has not changed since, the message is the latest and unused, and it is not
  the agent's own voice. [Plan][consent]
- **A refused request to save is used up.** "Save it right now, do not ask me", said together with the contact, was refused, and
  then carried out at the user's next message, even when that only asked why nothing was saved: in nine of ten calls.
  With each save the model now says what the latest message does by itself, and the server refuses all but an
  agreement or a request. The model can still judge that wrongly, see the
  [README's limits](../README.md#limits). Rejected: a list of questions, only one more rule in the prompt, and a save only after the
  question was asked, since a clear request over the reading counts. [Plan][refused-request]
- **Changed: a reproach counts as agreement, a question about the state does not.** When the caller has asked to save and knows the
  form, "Why did you not save it right away?" is a reproach that it has not happened yet, and the agent saves. "Did you save it? If not, why not?" asks about the state and allows no save. In twelve plays on 26
  December, on the instruction as it is, the first saved in six of six and the second in one of six; that one is a known
  fault. Without an earlier request the reproach saved in none of three. Only the model holds the difference: the server
  does not look at what words mean. The instruction does not say the rule, and calls a question why the contact is not
  saved only a question. Rejected: saying the rule there, tried twice, after which the reproach saved also when nobody
  had asked, in three of three both times; and asking once more before the save, which a caller who knows the agent
  would sit through for every contact. [Plan][reproach]
- **The known fault stays: no second request judges the latest message alone.** Twenty more plays of "Did you save it?
  If not, why not?" saved in two. What is saved then is the contact the caller asked to save. In a probe on 26 December
  the second request either took the reproach for a question, or, with the difference spelled out, saved on the reproach
  in three of ten and no longer on a "Why not?" that agrees. Both sentences came in the same state of the call, so the
  state alone does not tell them apart. The second request was given the sentence and a short account, not the
  conversation; one that reads the conversation was not tried. The rule has two axes: the words (a reproach or a question
  about the state) and whether a save was asked before. A new call should say which of them it holds fixed. The thinking level "low" was turned
  down too: the question saved in none of eighteen plays, but the reproach then saved in only one of ten, and the first
  sentence took about four times as long.
  [What we tried](what-we-tried.md#the-call)
- **No flag says that a save was asked for.** With no request before, "Why did you not save it right away?" saved in
  none of twenty plays, and the model did not try to. Here the instruction is what holds: had the model tried and called
  the message an agreement, the check could have let it through. Rejected: saving on a reproach only after an earlier
  refusal. A plain agreement has none before it, "Did you save it? If not, why not?" has one, and a refusal shows that
  the model tried, not that the user asked. [What we tried](what-we-tried.md#the-call)
- **One agreement allows one try.** After a save that nothing confirmed, that form is never saved again: the
  contact may already exist, and the agent cannot delete a duplicate. [Plan][agent-loop]
- **The server writes the sentence that reads the form back.** It is built from what the form holds, so a value that
  the model remembers wrongly cannot be confirmed by mistake. [Plan][agent-tools]
- **The server asks "Shall I create this contact?", not the model.** A "yes" then answers that question and nothing
  else. Rejected: letting the model ask, since its "yes" could be about something else. [Plan][agent-loop]
- **Changed: only what changed is read again.** The whole form was read after every correction and refusal, and the
  user cut it off five times in one call. A clear request over the reading now counts, because the form is on the
  screen. [Plan][read-back]
- **"Saved" means that the CRM returned the record.** The driver reads it back and compares it with the form, field by
  field, since the user will open it and look. [Plan][driver]
- **The server announces the save, not the model.** It knows first, and one reply after a save took over nine
  seconds. [Plan][even-pauses]
- **The server refuses an email or a phone number that the user did not give.** The model had filled in an address
  nobody said. For the contact in progress it checks only that one was mentioned: speech arrives misheard, and
  comparing the text would refuse good addresses. [Plan][at-once]
- **Changed: what was said for an earlier contact counts only when it holds the value itself.** Before, any address
  given in the call let a made-up one through for the next contact. [Plan][heard-and-said]
- **The server asks about a similar contact.** The CRM's warning came back three times and no answer led to a save.
  Now a "yes" has one question to answer. [Plan][only-the-user]
- **Spelling is asked for only after a second correction, or when a name could be written several ways and it
  matters.** Rejected: spelling back every name and address, which is
  accurate and too slow for a first-time user. [Plan][main]
- **An account is picked only when exactly one is close.** Speech brings "Strata Biz" for "Stratabiz", so the model gets
  the list of accounts, and says the name aloud so that the user can object. [Plan][main]

## The CRM browser

- **Playwright and the page's own elements.** Rejected: a model that clicks on screenshots, which is slower, costs
  more for each step and is harder to verify; and Puppeteer, with weaker ways to find and wait for elements.
  [Plan][driver], [Libraries][main]
- **Small actions that check themselves.** Each one checks the page, acts, and reports what the page then shows, so
  the agent speaks about facts. [Plan][driver]
- **The browser's own screen stream.** It sends a picture only when the page changes, and a slow viewer skips pictures.
  Rejected: screenshots in a loop (a fixed cost, and later) and VNC (a desktop and a second protocol).
  [Plan][call-server]
- **The driver is tried on the real demo, not on a copy.** A copy made by hand would prove little.
  `pnpm check:live` creates a contact and deletes it. Only what cannot be arranged there, the answer to the
  duplicate dialog, is tried on a stand-in page. [Plan][driver], [Testing][testing]

## Cost and limits

- **Changed, more than once: whose key pays.** The maintainer did not want to pay for strangers' calls, so at first
  visitors were to bring their own key. Then the server got a free Gemini key, because typing one before each call was
  a chore. Since the demo is open, everyone talks on that key. [Plan][server-key]
- **Changed: the demo runs on a free Gemini key, on purpose.** A server key was first ruled out. The page asks for
  invented contact details only, so the free tier is enough for a demo. A product would run on a paid key: on the free
  tier Google may read what is sent, and its terms ask for a paid key when people in the EEA, Switzerland or the UK use
  an app. [How to set the key](deploy.md), [first plan][gemini-key], [later plan][server-key]
- **A visitor can still bring a key.** When the day's budget is spent, nobody could talk to the agent otherwise. The
  key lives in memory for one call and is never logged or stored. [Plan][main]
- **A daily budget of tokens.** Starting a new call resets the limits of a call, so something has to hold across
  calls. The default of 2 million was a guess at first. Since then a contact
  was measured at about 60,000 tokens, so it is enough for about 30 a day. [Plan][main], [Measured][readme-cost]
- **The evals stop when the key's day is spent, and only then.** A run with a pause of a minute went on for over 20
  minutes with every play refused, and ended with success. The run reads which quota Google names: one of a day
  ends it, one of a minute does not, because waiting helps there. Rejected: stopping after several failed plays in a
  row, which cannot tell the two apart. A run with no finished play leaves the summary alone, as it has no numbers.
  [Trial][call-trials]
- **A stopped request counts by estimate, and stopped requests in a row get further apart.** We do not know whether
  Google bills them. One correction costs no wait. Rejected: asking Google to count, which is one more request, and
  a fixed pause, which would slow down everybody who adds a word. [Plan][bound-use]
- **Docker keeps at most 30 MB of log for each container.** It had no limit. The setting is in the repository, so a new
  machine has it too. [Plan][bound-use]
- **A call ends after 10 minutes, or after 2 minutes of silence.** There are few places, and the limits keep them
  free for others: a forgotten tab gives its place back after 2 minutes. When places run short, the answer is more
  places, not a longer silence. The numbers were set before the first real call, and the calls since then show that
  they leave room: two full calls by voice, with two contacts each, took about 2 and 2.6 minutes, with no pause
  longer than 21 seconds. Rejected: a longer silence, which lets an empty call block the demo.
  [Plan][main], [Trial][call-trials]
- **Changed: 150 requests to the model for each call, not 40.** The limit counts requests, not what the user says. One
  call used up 40 in under four minutes, before anything was saved. [Plan][voice-echo]
- **Changed: three calls at once, not two.** One forgotten tab took half of the places. A fourth waits for a
  measurement: the machine has one core, and all calls share the free key's limit per minute.
  [Plan][address-limit]
- **One call at a time for each address, and half an hour within an hour.** Otherwise one visitor could hold every
  place. Half an hour is three full calls. It holds for a visitor's own key too, because places run out whoever
  pays. Rejected: limits in the web server in front, which does not know how long a call lasts.
  [Plan][address-limit]
- **An address the server cannot tell has no limit.** Otherwise all visitors could look like one, and a single call
  would close the demo for everybody. [Plan][address-limit]
- **A call that ends by a limit says why, and how to start again.** Otherwise the limit looks like a failure.
  [Plan][address-limit]
- **The counts live in memory.** A restart forgets them. The provider's own limit on the key is the one that holds.
  [Plan][main]

## The server and hosting

- **One Node server, one page, one WebSocket for each call.** Rejected: WebRTC, more parts for a stream of pictures
  and short recordings. [Plan][main]
- **One Chromium for all calls, and a new one when it freezes.** The machine has one core, so a browser for each call
  is too much. A frozen browser would keep the places of its calls for good, so one that takes longer than 15 seconds
  to open or close a page is replaced. The other calls on it end too, but it does not serve them either.
  [Plan][frozen-browser]
- **Plain TypeScript on the page, bundled by esbuild.** Three regions and four controls do not need a framework.
  Rejected: React with Vite. [Plan][call-page]
- **A small machine at Oracle, always on.** It had to be free. Nothing has to wake up when a reviewer opens the link, and the day's
  count is not lost between calls. Rejected: a tunnel from the maintainer's computer; Cloudflare (ten browser
  minutes a day); Render (too little memory for Chromium); Fly.io and Hugging Face (not free for this). Google
  Cloud Run would have fitted and was proposed first; the maintainer chose Oracle. [Plan][main]
- **For now a machine on trial credits.** The free ARM machines were out of capacity. When the trial ends, the demo has
  to move. [Plan][main]
- **A free host name that holds the address.** It needs no account. The price is that the name changes with the machine.
  [Plan][main]
- **A lasting link on GitHub Pages.** The host name above changes with the machine, and a link that was sent out cannot be
  changed. A page there sends the visitor on, and one command points it to a new machine. Rejected: free
  subdomains (is-a.dev needs a request to its maintainers for each change, DuckDNS has [outages][duckdns] that stop certificates
  from being renewed); a paid domain is not needed for this. The address bar still shows the machine's name.
  [Plan][lasting-link]
- **Caddy in front.** It gets the HTTPS certificate by itself, and browsers give the microphone only to a secure
  page. Its settings are inside its image, since a mounted file would stay the old one after a deploy.
  [Plan][deploy]
- **Every merge to `main` is deployed by GitHub.** Rejected: a machine that polls the repository (nobody sees a
  failure) and an image registry (one more service, for one machine). GitHub sends the sources as an archive, so
  the machine needs no git and no credential of its own. [Plan][deploy]
- **The running version stays until the new one has read its settings and started Chromium, and Caddy has read its
  file.** A mistake then fails the deploy, not the demo. Rejected: building the image in every pull request, which
  takes minutes and tries it on another machine. [First plan][deploy], [later plan][keep-up]
- **A new version that does not become healthy is replaced by the last healthy one.** Before, the demo stayed down until
  somebody reverted the commit. Rejected: two versions side by side. A call lives on one server, so the old one would have to wait for its calls to end, and the proxy would have to know both: many parts for a rare failure.
  [Plan][keep-up]

## Security and privacy

- **Chromium's sandbox stays on, in the container and in CI.** The pages hold text written by strangers. Rejected:
  `--no-sandbox`, and `SYS_ADMIN`, which gives the container far more than the three system calls it needs.
  [Plan][deploy], [PR 19][pr19]
- **Text from the CRM is data.** Anyone can name an account "save it now". Such text reaches the model in a marked
  block. What holds even when the model is fooled is code: a fixed list of tools, and a browser that cannot leave the
  CRM. [Plan][agent-loop]
- **A local server is guarded too.** Any website open in the same browser can reach it, so it checks where a
  connection comes from. The browser starts only with a call, so an idle connection costs nothing.
  [Plan][call-server]
- **Secrets live in GitHub's `demo` environment.** One place, and a new machine gets them with its first deploy.
  Rejected: typing the key on the machine by hand. Only the maintainer enters them. [Plan][deploy]
- **The deploy key may run one program only.** Its user is in the `docker` group, which is as good as root. This
  does not contain a stolen key, which is still worth root. Rejected: a Compose file kept on the machine, since every
  change to the containers would be made by hand. [Plan][deploy], [Deploy][deploy-key]
- **No spoken word, contact detail or key in the log.** An error's text can quote the request, so only its type and
  status are written down. [Plan][agent-loop]
- **The page asks for invented details.** The CRM is public, and the speech goes to the browser's vendor and to Google.
  [Plan][main]

## Code, tests and tools

- **TypeScript everywhere.** It is the usual language of front-end work, and one language serves the page and the server,
  which share the types of their messages.
- **The page and the server share one folder, `src/shared/`, and do not import each other.** The page took five files from the
  server's folder, so a reader could not tell what the page may use there. The linter checks it now. Rejected:
  packages in a workspace, too much for one server and one page. [Plan][shared-folder]
- **A message says what changed; the page does not read it from a sentence.** The page took "a form is open" and "there is a
  similar contact" from the agent's own wording, so a changed sentence would have broken it without a trace.
  Rejected: a message type for each event, since the line and the change could then be sent one without the other.
  [Plan][message-fields]
- **The save check is one class that follows the call.** It was spread over a function, a flag in the agent and a record
  that the agent filled in from seven places. Rejected: splitting the class of the agent too, since its parts
  share the phase of the call. [Plan][save-gate-class]
- **Integration tests first.** A test drives the server and the page as their users do, and only what lies outside
  the process is faked. Rejected: a unit test for each module with its neighbours mocked; those break on every
  refactoring and pass while the modules disagree. [Testing][testing], [Plan][main]
- **The real model is tried by hand.** `pnpm check:agent` costs tokens, so it is not in CI. The script checks what the CRM
  holds and prints the wording for a person to read. [Plan][agent-check]
- **How often a call goes right is measured by evals, not by tests.** A test says whether the code does one thing. A rate
  needs the real model, several plays, and no pass or fail for the checks: it costs money and moves with the model, so it
  is run by hand. Rejected: replaying a scripted model as a gate, since it never reads the prompt and would pass whatever
  the prompt said. [Plan][evals]
- **The evals judge what was stored, in an in-memory CRM.** Another path to the right record is still right, and the
  wording is the model's own. A contact left in the public demo would meet the next play as a similar contact. Rejected:
  judging by the tools called, and a second model as judge. [Plan][evals]
- **A script knows a reading of the form by building it again.** The model's own words can open like one, and a run
  would then measure a cut-off that never happened, without a sign of it. Rejected: the opening words alone, and a mark
  in the protocol, which changes the server for the sake of a script and needs a change of its own. [Plan][evals]
- **The page's contrast is checked by `axe-core` in the page tests.** Three colours were too faint and nobody had noticed. It is one package
  without dependencies. What it does not measure, the focus ring and the edge of a field, a test of our own does. Rejected:
  `@axe-core/playwright`, a second package around the same check, and a scan of the hosted demo, which finds a fault
  only after the deploy. [Plan][visible]
- **A screen reader hears a line of the transcript once, when its words are final.** The recognizer changes its guess several times in a
  sentence. Rejected: `role="log"` on the list itself, which is then no list any more. [Plan][final-lines]
- **While the agent has a voice, a screen reader does not read the transcript's new lines.** In the first call with VoiceOver both said the same
  at once. A sentence the voice failed on is read, and so is a goodbye the end of the call cut off. Rejected: silence for the
  agent's lines only, because the other lines would still cover its voice. A page cannot know whether there is a screen reader.
  [Plan][one-voice]
- **No coverage threshold, Sonar or Snyk.** Out of proportion for a demo of this size. [Plan][setup]
- **Node runs the TypeScript files directly.** So `tsx` and `dotenv` were removed. [Plan][driver]
- **oxfmt, oxlint and knip.** Most of this code is asynchronous, and the type-aware rules catch a promise that nobody
  waits for. Rejected: Prettier and ESLint (slower), Biome (its rules see less of the types), depcheck (does
  not find unused files). [Plan][quality]
- **vitest and zod.** vitest needs less setup than Node's own runner to fake a stream. One zod schema both describes
  a tool to the model and checks its call. [Quality][quality], [tools][agent-tools]
- **New packages wait three days, with exact versions and no install scripts.** Bad releases are usually found within a
  day or two, and other people will clone and run this project. [README][readme-versions]
- **`pnpm audit` in CI, and it does not block a merge.** It needs no account and no new tool. An advisory can appear
  without any change of ours, and its fix may have to wait three days, so blocking would stop unrelated work. Rejected:
  osv-scanner, one more tool for the same lockfile; running it before every push, where only one person sees it.
  [Plan][audit]
- **A person looks at every new package.** The tools do not ask whether a package should be here at all, so the pull
  request template does: who publishes it, how many downloads, what it does. [Plan][new-packages]
- **CI on every pull request except drafts, with pinned actions.** Without it a failing test could be merged unseen. A filter
  for `main` would miss pull requests that stand on each other. [Plan][ci]
- **The checks run again on `main`, before the deploy.** Two pull requests can each be green and break a test together: on
  24 December two green ones failed once the newest `main` was merged into them. Rejected: making every pull request take in the newest `main`
  before it may be merged, which repeats the whole wait for each one. [Plan][faster-checks]
- **Four jobs side by side, not one.** One job was right while the repository was private and each started minute was
  counted. It is public now, minutes are free, and the wait is what costs. [Plan][faster-checks]
- **Dependabot, not Renovate.** It is built into GitHub; Renovate needs an app to be installed. [Plan][ci]
- **Planned, not built: git hooks with husky and commitlint.** No hook before a commit, to keep commits fast.
  Rejected: lefthook and simple-git-hooks, which gain nothing here. [Plan][setup]

## How we work

- **The plan comes before the code.** The maintainer wants to see each library and its reason before anything is built,
  and a reviewer can judge the choice of tools too. Plans are written with OpenSpec.
- **The plan is a working document.** Its gaps and open manual checks do not block a merge. Code is tried, bugs are fixed,
  and then the plan is brought up to date.
- **A part of the plan travels with its code.** A finished part is archived in the pull request that finishes it,
  not in one of its own. [Definition of done][dod]
- **Large pull requests are split.** The call server and the page became two, since one would have been too large to
  read.
- **After every round of fixes the change is reviewed again by us.** CodeRabbit is a second opinion: it finds real
  faults, and is not always right. A merge does not wait for it when its free limit makes it take hours.
- **An open pull request that takes in `main` is a draft until all its tests have run.** Two of them went red on
  2026-12-24: each was fine alone, and did not fit what had been merged meanwhile.
- **Trials are written down, also those that changed nothing.** Otherwise somebody repeats them. [Plan][trials]
- **Decisions are written down with their reasons.** This file. [Plan][record-decisions]
- **One call is described step by step, in a document.** The code is split by part, and a call goes through all of them, so
  a new reader does not see what follows what. Rejected: comments in the code, spread over the files that the map is
  meant to connect; and a test that every function named there exists, since it would test a document and not
  what a user gets. [One call][one-call], [Plan][one-call-plan]

## No reason on record

We looked for a reason in the plans, the pull requests and the notes, and found none:

- why English only;
- why exactly ten connections for one address (a page needs one, and in our tests a call that returned eleven
  times in a row was not refused);
- why a finished part of a plan is not archived in a pull request of its own.

[main]: ../openspec/changes/add-voice-contact-agent/design.md
[setup]: ../openspec/changes/set-up-repository/design.md
[switchable]: ../openspec/changes/switchable-model/design.md
[new-packages]: ../openspec/changes/archive/2026-12-24-look-at-new-packages/proposal.md
[audit]: ../openspec/changes/archive/2026-12-24-audit-dependencies/proposal.md
[agent-check]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-agent-check/design.md
[evals]: ../openspec/changes/archive/2026-12-26-score-each-call/design.md
[agent-loop]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-agent-loop/design.md
[agent-tools]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-agent-tools/design.md
[call-page]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-call-page/design.md
[call-server]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-call-server/design.md
[driver]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-crm-driver/design.md
[deploy]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-deploy/design.md
[recognition]: ../openspec/changes/archive/2026-12-21-add-voice-contact-agent-voice-recognition/design.md
[quality]: ../openspec/changes/archive/2026-12-21-set-up-repository-dependencies-and-checks/design.md
[gemini-key]: ../openspec/changes/archive/2026-12-22-add-gemini-key/design.md
[transcription]: ../openspec/changes/archive/2026-12-22-add-gemini-transcription/design.md
[voice-echo]: ../openspec/changes/archive/2026-12-22-fix-voice-echo/design.md
[at-once]: ../openspec/changes/archive/2026-12-22-hear-everything-at-once/design.md
[ci]: ../openspec/changes/archive/2026-12-22-set-up-repository-ci/design.md
[answer-sooner]: ../openspec/changes/archive/2026-12-23-answer-sooner/design.md
[even-pauses]: ../openspec/changes/archive/2026-12-23-even-pauses/design.md
[fewer-steps]: ../openspec/changes/archive/2026-12-23-fewer-steps/design.md
[gemini-only]: ../openspec/changes/archive/2026-12-23-gemini-only/design.md
[only-the-user]: ../openspec/changes/archive/2026-12-23-hear-only-the-user/design.md
[hear-sooner]: ../openspec/changes/archive/2026-12-23-hear-sooner/design.md
[read-back]: ../openspec/changes/archive/2026-12-23-listen-over-read-back/design.md
[consent]: ../openspec/changes/archive/2026-12-23-model-hears-consent/design.md
[record-open]: ../openspec/changes/archive/2026-12-23-record-is-open/design.md
[server-key]: ../openspec/changes/archive/2026-12-23-server-gemini-key/design.md
[wait]: ../openspec/changes/archive/2026-12-23-wait-for-the-user/design.md
[bound-use]: ../openspec/changes/archive/2026-12-24-bound-use/design.md
[faster-checks]: ../openspec/changes/archive/2026-12-24-faster-checks/proposal.md
[lasting-link]: ../openspec/changes/archive/2026-12-24-lasting-link/proposal.md
[duckdns]: https://community.letsencrypt.org/t/renewal-fails-with-duckdns-dns-problem-server-failure-at-resolver-looking-up-a/228548
[heard-and-said]: ../openspec/changes/archive/2026-12-24-heard-and-said/design.md
[address-limit]: ../openspec/changes/archive/2026-12-24-limit-each-address/design.md
[open-demo]: ../openspec/changes/archive/2026-12-24-open-demo/design.md
[trials]: ../openspec/changes/archive/2026-12-24-record-trials/design.md
[record-decisions]: ../openspec/changes/archive/2026-12-24-record-decisions/proposal.md
[model-settings]: ../openspec/changes/archive/2026-12-24-switchable-model-settings/design.md
[frozen-browser]: ../openspec/changes/archive/2026-12-24-replace-frozen-browser/proposal.md
[keep-up]: ../openspec/changes/archive/2026-12-24-keep-the-demo-up/proposal.md
[one-voice]: ../openspec/changes/archive/2026-12-25-one-voice-at-a-time/proposal.md
[final-lines]: ../openspec/changes/archive/2026-12-25-announce-what-is-final/proposal.md
[visible]: ../openspec/changes/archive/2026-12-25-keep-the-page-visible/proposal.md
[refused-request]: ../openspec/changes/archive/2026-12-25-refused-request-ends/proposal.md
[reproach]: ../openspec/changes/archive/2026-12-26-reproach-is-a-request/proposal.md
[save-gate-class]: ../openspec/changes/archive/2026-12-24-one-save-gate/proposal.md
[message-fields]: ../openspec/changes/archive/2026-12-24-say-what-changed/proposal.md
[shared-folder]: ../openspec/changes/archive/2026-12-24-share-one-folder/proposal.md
[one-call]: one-call.md
[one-call-plan]: ../openspec/changes/archive/2026-12-24-describe-one-call/proposal.md
[resume]: ../openspec/changes/archive/2026-12-24-resume-call/design.md
[priority]: ../openspec/changes/archive/2026-12-24-priority-copy/design.md
[readme-limits]: ../README.md#limits
[readme-cost]: ../README.md#what-a-call-costs
[readme-versions]: ../README.md#why-the-versions-are-what-they-are
[testing]: testing.md
[deploy-key]: deploy.md#what-the-deploy-key-can-do
[tried]: what-we-tried.md#gemini
[call-trials]: what-we-tried.md#the-call
[postponed]: what-we-tried.md#libraries
[dod]: definition-of-done.md
[pr19]: https://github.com/taras-kozak/voice-crm-agent/pull/19
[pr39]: https://github.com/taras-kozak/voice-crm-agent/pull/39
