// The rig of this plugin's cases: the plugin loaded on the cli_host library (loadProduct) with the installer's runs and the login console played
// by hand, and the plugin's own translator (lib/vendor.js) run as a module of its world, which is how most cases read what each export answers.
// SPDX-License-Identifier: Apache-2.0
//
// The clock moves only by `engine.advance`. Nothing waits on real time: every wait is an event the case names.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { facts as pluginFacts, loadProduct, pluginDir, turn } from "./cli_server.mjs";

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
 * @p body gets the rig: `routes()`, `installs` (the installer's runs, each with `finish(code)`) and `awaitInstalls(n)`, `consoles`, `settle()`.
 */
export async function withPlugin(options, body) {
  const vendor = await loadProduct(options);
  const { engine } = vendor;
  const installs = [];
  engine.onExit("install", (frame) => new Promise((resolve) => {
    installs.push({ plugin: frame.plugin, argv: frame.argv, finish: (code) => resolve({ code }) });
    engine.poke();
  }));
  const rig = {
    engine, vendor, installs,
    id: vendor.id,
    awaitInstalls: (count) => engine.changed(() => installs.length >= count, `${count} installer run(s)`),
    settle: () => engine.ask("account", "status", {}),
    /** The routes the plugin brings now. */
    routes: async () => (await engine.routes(5000)).body.routes,
  };
  try {
    await body(rig);
  } finally {
    engine.stop();
  }
}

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
