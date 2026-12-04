// The rig of this plugin's cases: the plugin loaded on the cli_host library (loadProduct) with the installer's runs and the login console played
// by hand, and the plugin's own translator (lib/vendor.js) run as a module of its world, which is how most cases read what each export answers.
// SPDX-License-Identifier: Apache-2.0
//
// The clock moves only by `engine.advance`. Nothing waits on real time: every wait is an event the case names.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AcpReplay } from "./acp_replay.mjs";
import { facts as pluginFacts, loadProduct, pluginDir, server, turn } from "./cli_server.mjs";

/** The committed text of a file of the plugin, and the parsed JSON file. */
export const pluginText = (relative) => readFileSync(join(pluginDir, relative), "utf8");
export const pluginJson = (relative) => JSON.parse(pluginText(relative));

/** Proves the server mode in @p facts, as a logged-in recording would. */
export function proveServer(facts) { facts.modes.server.served = "proven"; }

/** No model-list command in the facts: the case that is about something else starts no listing. */
export const noListing = (facts) => { facts.list_models_args = []; };

/**
 * An engine with the plugin loaded on facts edited by @p options.edit (as committed otherwise: no mode is proven by a recording yet, so a case
 * that needs routes proves the server mode); @p options.programs is where the program is found (default /ram/bin/copilot, `{}`: nowhere).
 * @p body gets the rig: `routes()`, `installs` (the installer's runs, each with `finish(code)`) and `awaitInstalls(n)`, `consoles`, `settle()`,
 * and for a call posted through the host: `post(text, extra)` (the post's promise), `server(i)` (the made-up server of the i-th process the
 * plugin started), `state` (the serve exit's verdicts, and the serves and permission requests it was handed), `hookOf(input)` and
 * `throughTheHandler(input)` (a hook of the CLI sent on the first process's relay key).
 */
export async function withPlugin(options, body) {
  const vendor = await loadProduct(options);
  const { engine } = vendor;
  const servers = [];
  engine.onExit("spawn", (child) => {
    servers.push(child);
    // A child the library kills ends with its kill.
    child.onKilled(() => { if (!child.exited) child.exit(0); });
    engine.poke();
  });
  // The serve exit: every key opened, serve and permission put to the caller is kept, and the verdicts are the case's.
  const state = { verdict: { allow: true }, permitVerdict: { allow: true }, serves: [], permits: [] };
  engine.onExit("serve", (frame) => {
    if (frame.op === "open_key") {
      return { ok: true, stage_root: `/ram/served/${frame.key}/project`, working_dir: "", server_name: "bvn", served: options.served ?? [] };
    }
    if (frame.op === "serve") {
      state.serves.push(frame);
      engine.poke();
      return state.verdict;
    }
    if (frame.op === "permit") {
      state.permits.push(frame);
      engine.poke();
      return state.permitVerdict;
    }
    return {};
  });
  const installs = [];
  engine.onExit("install", (frame) => new Promise((resolve) => {
    installs.push({ plugin: frame.plugin, argv: frame.argv, finish: (code) => resolve({ code }) });
    engine.poke();
  }));
  const rig = {
    engine, vendor, installs, servers, state,
    id: vendor.id,
    awaitInstalls: (count) => engine.changed(() => installs.length >= count, `${count} installer run(s)`),
    settle: () => engine.ask("account", "status", {}),
    /** The routes the plugin brings now. */
    routes: async () => (await engine.routes(5000)).body.routes,
    /** A call posted through the host on the vendor's route; answers the post's promise (its `asked` member is the ask's id). */
    post(text, extra = {}) {
      const call = engine.post(turn(vendor, text, { model: "claude-sonnet-5.5", messages: [message("user", text)], ...extra }), extra.agentToken);
      call.catch(() => {});
      return call;
    },
    /** The process of the call number @p index (waits for it); a made-up server. */
    async server(index) {
      await engine.changed(() => servers.length > index, `process ${index} of a call`);
      return server(servers[index]);
    },
    /** The CLI's hook input @p input sent on relay key number @p key as its hook command sends it; answers the printed text parsed. */
    async hookOf(input, key = 0) {
      const answer = await engine.hook(`run-key-${key + 1}`, typeof input === "string" ? input : JSON.stringify(input));
      try { return JSON.parse(answer.out); } catch { return answer.out; }
    },
    /** Sends @p input as hookOf does and answers { served, answer }: the call the serve exit was handed for it (none when it was answered
     *  without one) and the printed answer. */
    async throughTheHandler(input, key = 0) {
      const before = state.serves.length;
      const answer = await rig.hookOf(input, key);
      return { served: state.serves.length > before ? state.serves[before] : undefined, answer };
    },
  };
  try {
    await body(rig);
  } finally {
    engine.stop();
  }
}

// ---- the made-up CLI's lines -------------------------------------------------------------------------------------------------------------------

/** A message of a turn's ask. */
export const message = (role, content) => ({ role, content, text: content, segments: [] });

/** The lines of @p lines whose method is @p method, in order. */
export const withMethod = (lines, method) => lines.filter((line) => line && typeof line === "object" && line.method === method);

/** Waits until the library has written @p count messages of @p method to @p process. */
export const awaitWritten = (rig, process, method, count) =>
  rig.engine.changed(() => withMethod(process.lines(), method).length >= count, `${count} ${method} message(s)`);

/** The text of a prompt request's first block, empty when it has none. */
export const promptTextOf = (line) => (Array.isArray(line?.params?.prompt) && line.params.prompt.length > 0 ? String(line.params.prompt[0].text ?? "") : "");

/** Prints the CLI's answer to @p request (a line the library wrote): @p result under the request's own id. */
export const answerRequest = (process, request, result) => process.printRaw(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result })}\n`);

/** Prints the CLI's error answer to @p request. */
export const failRequest = (process, request, error) => process.printRaw(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, error })}\n`);

/** Prints a line of the CLI's own (a notification or a request) as it is. */
export const sayLine = (process, line) => process.printRaw(`${JSON.stringify({ jsonrpc: "2.0", ...line })}\n`);

/** The library's answer to the CLI's own request @p id (a line with that id and no method). */
export async function answerTo(rig, process, id) {
  const find = () => process.lines().find((line) => line && typeof line === "object" && line.method === undefined && line.id === id);
  await rig.engine.changed(() => find() !== undefined, `the library's answer to the CLI's request ${id}`);
  return find();
}

/** Answers the next session/new the library wrote with the session SESSION-1 and what the CLI lists with it (@p listing). */
export async function nameSession(rig, process, listing = MODEL_OPTION) {
  await awaitWritten(rig, process, "session/new", 1);
  answerRequest(process, withMethod(process.lines(), "session/new")[0], { sessionId: "SESSION-1", ...listing });
}

/** Answers the @p nth session/new the library wrote with the session @p session and what the CLI lists with it (@p listing). */
export async function nameNthSession(rig, process, nth, session, listing = MODEL_OPTION) {
  await awaitWritten(rig, process, "session/new", nth);
  answerRequest(process, withMethod(process.lines(), "session/new")[nth - 1], { sessionId: session, ...listing });
}

/** The models of a session that lists them as an option, and as a list. */
export const MODEL_OPTION = { configOptions: [{ id: "model", type: "select", currentValue: "claude-sonnet-5.5",
  options: [{ value: "claude-sonnet-5.5", name: "Claude Sonnet 5.5" }, { value: "gpt-6-luna", name: "GPT-6 Luna" }] }] };
export const MODEL_LIST = { models: { currentModelId: "claude-sonnet-5.5", availableModels: [{ modelId: "claude-sonnet-5.5" }, { modelId: "gpt-6-luna" }] } };

/** The hand-written turn @p file (server_from_docs.ndjson) as a replay the made-up process plays: each tagged answer gets the id of the request of
 *  its method (the fixture has no ids), every other line is printed as it stands. */
export function docsReplay(file) {
  const methods = { initialize: "initialize", new: "session/new", set: "session/set_config_option", prompt: "session/prompt" };
  const steps = [];
  let id = 0;
  for (const line of fixtureText(file).split(/\r?\n/).filter((one) => one !== "")) {
    const message = JSON.parse(line);
    if (typeof message.tag === "string") {
      id += 1;
      const { tag, ...answer } = message;
      steps.push({ dir: "out", line: { jsonrpc: "2.0", id, method: methods[tag.split(":")[0]] } });
      steps.push({ dir: "in", line: { jsonrpc: "2.0", id, ...answer } });
    } else {
      steps.push({ dir: "in", line: { jsonrpc: "2.0", ...message } });
    }
  }
  return new AcpReplay(steps);
}

/** The text of the hand-written fixture @p file. */
export const fixtureText = (file) => readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8");

// ---- the translator run as a module of the plugin's world ------------------------------------------------------------------------------------

/** The helpers every module case shares, as source: `facts` (the committed cli.json), `start(mode)` (the plan of a start on the rig's relay words),
 *  `open(state, call, request)` (a session for a call, the request filled out as the library fills it) and `feed(state, lines)` (each line read by
 *  cliLine in turn: the state carried, the events and messages gathered). */
const HELPERS = (facts) => `
const facts = ${JSON.stringify(facts)};
const relay = { hook: ["/opt/bvn/bvn_relay", "hook", "--conf", "/s/bvn_relay.json"], hook_timeout_s: 30,
                mcp: ["/opt/bvn/bvn_relay", "mcp", "--conf", "/s/bvn_relay.json"], stage_path: "/s/project" };
function start(mode) {
  return v.cliStart({ mode, request: { mode, dir: "/s", call_timeout_s: 60, server_name: "bvn", relay } });
}
function open(state, call, request) {
  return v.cliOpen({ call, state, request: Object.assign({ dir: "/s", relay, transcript: "Read notes.txt." }, request) });
}
function feed(state, lines) {
  let events = [];
  let rpc = [];
  for (const message of lines) {
    const read = v.cliLine({ state, message });
    state = read.state;
    events = events.concat(read.events);
    rpc = rpc.concat(read.rpc || []);
  }
  return { state, events, rpc };
}
`;

/** Runs @p body in the plugin's module world after `import * as v from "./lib/vendor.js"` and the helpers above, and answers the JSON the body
 *  left in globalThis.bvnCase, parsed. The host's one answer to the module is the plugin's own facts, which the translator reads (the `acp`
 *  block) as it does in a running plugin. */
export async function runVendor(engine, body) {
  const text = pluginText("cli.json");
  engine.onExit("module_op", (frame) => (frame.op === "asset.read" ? { ok: true, result: { text }, error_token: "" }
    : { ok: false, result: null, error_token: "unavailable" }));
  const answer = await engine.script(`import * as v from "./lib/vendor.js";\n${HELPERS(JSON.parse(text))}${body}`);
  assert.equal(answer.error, undefined, answer.error);
  return typeof answer.value === "string" ? JSON.parse(answer.value) : answer.value;
}

/** The events named @p name among @p events. */
export const eventsNamed = (events, name) => (Array.isArray(events) ? events : []).filter((event) => event?.name === name);

/** The lines of the hand-written fixture @p file, parsed (one JSON object a line). */
export function fixtureLines(file) {
  const lines = readFileSync(join(pluginDir, "tests", "fixtures", file), "utf8").split(/\r?\n/).filter((line) => line !== "").map((line) => JSON.parse(line));
  assert.ok(lines.length > 0, `no lines in the fixture ${file}`);
  return lines;
}

/** The facts as committed. */
export { pluginFacts, turn };
