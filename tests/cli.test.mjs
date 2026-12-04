// The GitHub Copilot plugin as it comes with Beethoven in files/plugins/copilot_cli, run on the cli_host library: its manifest and facts, its
// account and install through Beethoven's installer, where it looks for its program, its start, its sessions, its turns, its permission
// requests, its hook and the hook's answers, and its stop.
// SPDX-License-Identifier: Apache-2.0
//
// Two halves. The plugin on the library: each case loads the plugin and the library into the engine's run mode (tests/rig.mjs); the plugin
// starts and provides every slot, its account offers a login and the vendor's own install command for the platform the host is told it runs on,
// an install runs exactly the command the user was shown through the installer exit. The translator on its own: lib/vendor.js is run as a module
// of the plugin's world, and each case reads what its exports answer (the install commands, the start, a session moved to its model and effort, a
// turn folded from tests/fixtures/server_from_docs.ndjson, the hook inputs of hooks_from_docs.ndjson read as the calls Beethoven decides, the
// decisions worded as the hook's answers, and a stop). Both fixtures were written by hand from the Agent Client Protocol, the CLI's ACP server
// reference and its hooks reference (cli.json's sources, fixtures.hand_written): they stand until a logged-in run is recorded.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { manifest } from "./cli_server.mjs";
import { eventsNamed, fixtureLines, pluginFacts, pluginText, proveServer, runVendor, turn, withPlugin } from "./rig.mjs";
import { pluginDir } from "./cli_server.mjs";

const NOTICE_KEY = "web_copilot_cli__notice";
const NAME_KEY = "web_copilot_cli__display_name";
/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);

/** The words a case on the facts' unproven modes says when it finds a mode proven: the facts must be unproven until a logged-in run is recorded. */
const UNRECORDED = "not yet recorded";

/** The install command the vendor's translator gives on Windows: WinGet's package, run by the system PowerShell. */
const WINDOWS_INSTALL = ["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
  "winget install --id GitHub.Copilot --exact --source winget --accept-source-agreements --accept-package-agreements"];

/** And on any other platform: the vendor's install script, piped into bash. */
const POSIX_INSTALL = ["/bin/sh", "-c", "curl -fsSL https://gh.io/copilot-install | bash"];

// ---- the plugin on the library -----------------------------------------------------------------------------------------------------------

// The product plugin's folder loads on the library: it requires cli_host, its manifest grants what the library calls (a console for the login
// and the installer for the install, and no loopback), it links the user's login into the run's home, and it starts and provides every slot a
// CLI on the library provides.
test("CopilotCli.TheProductPluginStartsOnTheLibraryAndProvidesEverySlot", () =>
  withPlugin({}, async ({ engine, vendor }) => {
    const info = manifest();
    assert.deepEqual(info.requires, ["cli_host"]);
    for (const slot of ["llm_style", "route_source", "account"]) assert.ok(slot in info.provides, `copilot_cli does not provide ${slot}`);
    for (const grant of ["process", "folder", "relay", "serve", "clock", "usage", "config", "prompts", "installer", "console", "locale"]) {
      assert.ok(grant in info.capabilities, `copilot_cli is not granted ${grant}`);
    }
    assert.ok(!("loopback" in info.capabilities), "copilot_cli has no use for the loopback grant");
    assert.deepEqual(info.capabilities.process.programs, ["copilot"]);
    assert.equal(info.capabilities.locale.prefix, "web_copilot_cli__");
    assert.equal(info.capabilities.folder.home_links.login, ".copilot/config.json");
    assert.equal(info.capabilities.folder.home_vars[".copilot"], "COPILOT_HOME");
    assert.equal(vendor.started.id, "copilot_cli", "the library or copilot_cli did not load");
    assert.deepEqual(vendor.started.libraries, ["cli_host"]);
    assert.ok(Array.isArray((await engine.routes(5000)).body.routes), "copilot_cli provides no route source");
    assert.equal(typeof (await engine.ask("account", "status", {})).body.login, "boolean", "copilot_cli provides no account");
  }));

// No mode is proven before a logged-in run is recorded: the facts as committed mark both modes unproven, and with the program found the plugin
// brings no route, so nothing runs on what is only read from the docs.
test("CopilotCli.ItBringsNoRouteUntilARecordingProvesAMode", () =>
  withPlugin({}, async (rig) => {
    const facts = pluginFacts();
    for (const mode of ["server", "conversation"]) {
      assert.equal(facts.modes[mode].served, "unproven", `${mode} is proven, but no logged-in run of the CLI is recorded`);
    }
    assert.ok(!("mcp" in facts), "a coordinator's mode is offered before any mode is recorded");
    assert.deepEqual(await rig.routes(), [], "the plugin brought routes on modes no recording proves");
  }));

// Every fact read from the docs rather than recorded says so in its source, so a reader knows what a recording must settle.
test("CopilotCli.EveryFactFromTheDocsSaysItIsNotYetRecorded", () => {
  const sources = pluginFacts().sources;
  for (const fact of ["modes.server", "modes.server.hook", "tools", "served_tool", "install", "search_dirs", "models", "effort", "home"]) {
    assert.ok(fact in sources, `the facts name no source for ${fact}`);
    assert.ok(sources[fact].includes(UNRECORDED), `${fact}: ${sources[fact]}`);
  }
  assert.ok("fixtures.hand_written" in sources, "the hand-written fixtures are not named as such");
});

// The account offers a login (the facts name its arguments) and an install (the plugin gives its command), and no refresh (the CLI has no
// command that prints its models); the panel shows the CLI's name and its notice.
test("CopilotCli.ItsAccountOffersLoginAndInstallAndNoRefresh", () =>
  withPlugin({}, async (rig) => {
    const status = (await rig.engine.ask("account", "status", {})).body;
    assert.equal(status.login, true, "the account offers no login");
    assert.equal(status.install, true, "the account offers no install");
    assert.equal(status.refresh, false, "the account offers a refresh, which the CLI has no model-list command for");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(status.notice[0].key, NOTICE_KEY);
    assert.equal(pluginFacts().notice, true);
    assert.equal(packWords(NAME_KEY).find(([lang]) => lang === "en")[1], "GitHub Copilot");
    for (const [lang, text] of packWords(NOTICE_KEY)) assert.ok(typeof text === "string" && text.includes("COPILOT_HOME"), `${lang} pack holds no notice`);
    assert.deepEqual(pluginFacts().login_args, ["login"]);
  }));

// The install question the panel shows is the vendor's own installer for the platform the host runs on, word for word.
for (const [host, expected] of [["windows", WINDOWS_INSTALL], ["linux", POSIX_INSTALL]]) {
  test(`CopilotCli.TheInstallQuestionIsTheVendorsNativeInstallerForThisPlatform/${host}`, () =>
    withPlugin({ host }, async (rig) => {
      const { argv } = (await rig.engine.ask("account", "install_argv", {})).body;
      assert.ok(typeof (await rig.engine.mintInstall(argv)) === "string", "the question minted no install id");
      assert.deepEqual(argv, expected);
    }));
}

// On Windows the install is the WinGet package GitHub.Copilot (the native build), run by the system PowerShell by its full path with the profile
// skipped and the execution policy bypassed, as claude_code_cli runs its installer; npm is never it.
test("CopilotCli.ItsInstallCommandIsWinGetOnWindows", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, "globalThis.bvnCase = JSON.stringify(v.installArgv({ platform: \"windows\" }));");
    assert.deepEqual(said.argv, WINDOWS_INSTALL);
  }));

// On any other platform it is the vendor's install script piped into bash, which puts the program in ~/.local/bin.
test("CopilotCli.ItsInstallCommandIsTheInstallScriptOnPosix", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, "globalThis.bvnCase = JSON.stringify(v.installArgv({ platform: \"posix\" }));");
    assert.deepEqual(said.argv, POSIX_INSTALL);
  }));

// The user's yes runs exactly the command the question showed, through the installer, and the install ends installed when the installer exits 0.
// The plugin has no install step of its own: nothing else runs.
test("CopilotCli.TheInstallRunsTheCommandTheUserWasShown", () =>
  withPlugin({}, async (rig) => {
    const { argv } = (await rig.engine.ask("account", "install_argv", {})).body;
    assert.ok(Array.isArray(argv) && argv.length > 0, "the plugin gave no install command");
    const installId = await rig.engine.mintInstall(argv);
    assert.ok(installId, "no install id was minted for the question");
    const asked = rig.engine.ask("account", "install", { install_id: installId });
    await rig.awaitInstalls(1);
    assert.equal(rig.installs.length, 1);
    assert.equal(rig.installs[0].plugin, "copilot_cli");
    assert.deepEqual(rig.installs[0].argv, argv, "the installer ran another command than the one the user was shown");
    rig.installs[0].finish(0);
    const outcome = (await asked).body;
    assert.equal(outcome.code, "installed", outcome.detail);
    await rig.settle();
    assert.equal(rig.engine.spawned(), 0, "the install left a step of its own running after the installer");
  }));

// The program is looked for in the grant's search folders for this platform, the native install's folder first and the npm build's own executable
// after it (never npm's copilot.cmd launcher), and the facts name the same folders.
test("CopilotCli.TheProgramIsLookedForInItsSearchFoldersNativeFirst", () =>
  withPlugin({ edit: proveServer, searchFolders: true }, async (rig) => {
    const dirs = manifest().capabilities.process.search_dirs;
    assert.deepEqual(dirs, pluginFacts().search_dirs, "the manifest's grant and the facts name different search folders");
    assert.ok(dirs.windows.length > 0);
    assert.equal(dirs.windows[0], "%LOCALAPPDATA%\\GitHubCopilotCLI", "the native install's folder is not searched first");
    for (const dir of dirs.windows) assert.notEqual(dir, "%APPDATA%\\npm", "the folder of npm's launcher is searched");
    assert.deepEqual(dirs.posix, ["~/.local/bin", "/usr/local/bin"]);
    // The program the grant names is found in the first of those folders: the routes come, and a call starts the program from there.
    assert.ok((await rig.routes()).length > 0, "the program found in the native folder brought no route");
    const call = rig.engine.post(turn(rig.vendor, "hello", { model: "claude-sonnet-5.5" }));
    call.catch(() => {});
    const child = await rig.engine.nextSpawn();
    assert.ok(child.program.includes("GitHubCopilotCLI"), `the program did not start from the native install's folder: ${child.program}`);
    assert.ok(child.program.endsWith("copilot"), child.program);
  }));

// Before the install the program is nowhere and the plugin brings no route; once the installer has ended well and put the program where the
// plugin looks, a routes ask finds it and brings the routes of its table. (The run mode fixes where the program is when the plugin loads, so the
// found program is a second load, on the same facts, after the install of the first has ended.)
test("CopilotCli.OnceInstalledTheProgramIsFoundAndItsRoutesCome", async () => {
  await withPlugin({ edit: proveServer, programs: {} }, async (rig) => {
    assert.deepEqual(await rig.routes(), [], "the plugin brought routes for a program that is not installed");
    const { argv } = (await rig.engine.ask("account", "install_argv", {})).body;
    const installId = await rig.engine.mintInstall(argv);
    assert.ok(installId);
    const asked = rig.engine.ask("account", "install", { install_id: installId });
    await rig.awaitInstalls(1);
    rig.installs[0].finish(0);
    assert.equal((await asked).body.code, "installed");
  });
  await withPlugin({ edit: proveServer, searchFolders: true }, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the installed program brought no route");
    for (const route of routes) assert.ok(route.key.startsWith("plugin:copilot_cli/"), route.key);
    assert.ok(routes.some((route) => route.model === "claude-sonnet-5.5"), "the CLI's default model brought no route");
  });
});

// ---- the translator ---------------------------------------------------------------------------------------------------------------------

/** The arguments the forbidden list names, one a line, comments left out. */
const forbiddenArgs = () => new Set(readFileSync(join(pluginDir, "tests", "fixtures", "forbidden_args.txt"), "utf8").split(/\r?\n/).filter((line) => line !== "" && !line.startsWith("#")));

// The start runs the ACP server with the flags its help names, every one a literal of the facts and none on the forbidden list; the CLI gets a home
// folder of the session's own (its settings, the user's config.json linked for the login, and a hooks file whose one hook before every tool
// starts the relay's words with no shell); the handshake declares no file system and no terminal.
test("CopilotCli.TheStartRunsTheAcpServerOnAHomeOfItsOwn", () =>
  withPlugin({}, async (rig) => {
    const plan = await runVendor(rig.engine, "globalThis.bvnCase = JSON.stringify(start(\"server\"));");
    assert.deepEqual(plan.args, ["--acp", "--no-auto-update", "--disable-builtin-mcps", "--no-custom-instructions", "--no-ask-user",
      "--disable-client-telemetry", "--disallow-temp-dir"]);
    const facts = pluginFacts();
    const forbidden = forbiddenArgs();
    assert.ok(forbidden.size > 0, "no forbidden argument was read");
    for (const arg of plan.args) {
      assert.ok(facts.literals.includes(arg), `${arg} is not a literal of the facts`);
      assert.ok(!forbidden.has(arg), `${arg} is on the forbidden list`);
    }
    for (const never of ["--allow-all", "--allow-all-tools", "--yolo", "--allow-all-paths", "--autopilot"]) {
      assert.ok(!plan.args.includes(never), `${never} turns the CLI's own approvals off`);
    }
    assert.equal(plan.env_set.COPILOT_HOME, "/s/copilot_home");
    assert.equal(plan.env_set.COPILOT_AUTO_UPDATE, "false");
    assert.deepEqual(Object.keys(plan.env_set).sort(), [...facts.env.set_names].sort(), "the start sets other variables than the facts name");

    const files = Object.fromEntries(plan.files.map((file) => [file.path, file]));
    assert.ok(files["copilot_home/config.json"], "the run's home has no config.json");
    assert.equal(files["copilot_home/config.json"].link, "login", "the login is not linked from the user's home");
    assert.ok(files["copilot_home/settings.json"]);
    const settings = JSON.parse(files["copilot_home/settings.json"].text);
    assert.equal(settings.remoteExport, false, "a session's history is synced to the user's account");
    assert.equal(settings.continueOnAutoMode, false, "a rate limit switches the session to another model");
    assert.ok(files["copilot_home/hooks/bvn.json"], "the run's home has no hooks file");
    const hooks = JSON.parse(files["copilot_home/hooks/bvn.json"].text);
    assert.equal(hooks.version, 1);
    const before = hooks.hooks.preToolUse;
    assert.equal(before.length, 1, "there is not one hook before every tool");
    assert.equal(before[0].exec, "/opt/bvn/bvn_relay");
    assert.deepEqual(before[0].args, ["hook", "--conf", "/s/bvn_relay.json"]);
    assert.ok(!("bash" in before[0] || "powershell" in before[0] || "command" in before[0]), "the hook runs through a shell");
    assert.ok(before[0].timeoutSec > 30, "the CLI's clock for the hook ends before the relay's");

    assert.equal(plan.rpc.length, 1);
    assert.equal(plan.rpc[0].method, "initialize");
    const client = plan.rpc[0].params.clientCapabilities;
    assert.equal(client.fs.readTextFile, false);
    assert.equal(client.terminal, false);
  }));

// A session opens in the stage root named like the project, with Beethoven's own server for the tools its caller serves; the CLI's answer names
// the session and its options, and the session is moved to its own model and effort before its first prompt, which leads with the system prompt.
test("CopilotCli.ASessionIsMovedToItsModelAndEffortBeforeItsPrompt", () =>
  withPlugin({}, async (rig) => {
    const lines = fixtureLines("server_from_docs.ndjson");
    assert.ok(lines.length >= 4);
    const said = await runVendor(rig.engine, `
const started = start("server");
const opened = open(started.state, "CALL", { model: "gpt-6-luna", effort: "high", system_prompt: "Be brief.", served_tools: ["read_file"] });
const lines = ${JSON.stringify([lines[1], lines[2], lines[3]])};
const first = feed(opened.state, [lines[0]]);
const second = feed(first.state, [lines[1]]);
const third = feed(second.state, [lines[2]]);
globalThis.bvnCase = JSON.stringify({ open: opened.rpc, first, second: second.rpc, third: third.rpc });
`);
    assert.equal(said.open.length, 1);
    assert.equal(said.open[0].method, "session/new");
    const params = said.open[0].params;
    assert.equal(params.cwd, "/s/project");
    assert.equal(params.mcpServers.length, 1, "the session is not given Beethoven's server");
    assert.equal(params.mcpServers[0].name, "bvn");
    assert.equal(params.mcpServers[0].command, "/opt/bvn/bvn_relay");

    const inits = eventsNamed(said.first.events, "init");
    assert.equal(inits.length, 1);
    assert.equal(inits[0].model, "gpt-6-luna");
    assert.equal(said.first.rpc.length, 1);
    assert.equal(said.first.rpc[0].method, "session/set_config_option");
    assert.deepEqual(said.first.rpc[0].params, { sessionId: "SESSION-1", configId: "model", value: "gpt-6-luna" });
    assert.equal(said.second.length, 1);
    assert.deepEqual(said.second[0].params, { sessionId: "SESSION-1", configId: "reasoning_effort", value: "high" });
    assert.equal(said.third.length, 1);
    assert.equal(said.third[0].method, "session/prompt");
    assert.equal(said.third[0].params.prompt[0].text, "Be brief.\n\nRead notes.txt.");
  }));

// An effort the session's model does not offer is not sent: the session goes straight to its prompt.
test("CopilotCli.AnEffortTheModelDoesNotOfferIsNotSent", () =>
  withPlugin({}, async (rig) => {
    const lines = fixtureLines("server_from_docs.ndjson");
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { model: "claude-sonnet-5.5", effort: "max" });
globalThis.bvnCase = JSON.stringify(feed(opened.state, [${JSON.stringify(lines[1])}]).rpc);
`);
    assert.equal(said.length, 1);
    assert.equal(said[0].method, "session/prompt", "an effort the model does not offer was sent");
  }));

// A session whose answer lists its models as a list rather than an option is moved with session/set_model.
test("CopilotCli.ASessionThatListsItsModelsIsMovedBySetModel", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { model: "gpt-6-luna" });
const answer = { tag: "new:CALL", result: { sessionId: "SESSION-1", models: { currentModelId: "claude-sonnet-5.5",
                 availableModels: [{ modelId: "claude-sonnet-5.5" }, { modelId: "gpt-6-luna" }] } } };
globalThis.bvnCase = JSON.stringify(feed(opened.state, [answer]).rpc);
`);
    assert.equal(said.length, 1);
    assert.equal(said[0].method, "session/set_model");
    assert.deepEqual(said[0].params, { sessionId: "SESSION-1", modelId: "gpt-6-luna" });
  }));

// A model the session does not offer ends the call with an error that says the model is gone, and no prompt is sent; the same holds for a later
// message that asks for such a model.
test("CopilotCli.AModelTheCliDoesNotOfferIsGone", () =>
  withPlugin({}, async (rig) => {
    const lines = fixtureLines("server_from_docs.ndjson");
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { model: "no-such-model" });
const fed = feed(opened.state, [${JSON.stringify(lines[1])}]);
const other = open(start("server").state, "CALL", {});
const kept = feed(other.state, [${JSON.stringify(lines[1])}, { tag: "prompt:CALL", result: { stopReason: "end_turn" } }]);
const sent = v.cliSend({ call: "CALL", state: kept.state, model: "no-such-model", text: "Again." });
const later = feed(sent.state, [{ tag: "set:CALL", result: {} }]);
globalThis.bvnCase = JSON.stringify({ fed, sent: sent.rpc, later });
`);
    const errors = eventsNamed(said.fed.events, "error");
    assert.equal(errors.length, 1);
    assert.equal(errors[0].gone, true, "the error does not say the model is gone");
    assert.equal(eventsNamed(said.fed.events, "turn_end").length, 1);
    assert.deepEqual(said.fed.rpc, [], "a message was sent for a model the CLI does not offer");
    const laterErrors = eventsNamed(said.later.events, "error");
    assert.equal(laterErrors.length, 1, "a later message's model the CLI does not offer was not refused");
    assert.equal(laterErrors[0].gone, true);
    assert.deepEqual(said.later.rpc, [], "the later message was prompted on a model the CLI does not offer");
  }));

// A session the CLI refuses because the user must log in first ends the call with an error that says so.
test("CopilotCli.ASessionRefusedForALoginEndsWithAnAuthError", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", {});
const answer = { tag: "new:CALL", error: { code: -32000, message: "Authentication required" } };
globalThis.bvnCase = JSON.stringify(feed(opened.state, [answer]).events);
`);
    const errors = eventsNamed(said, "error");
    assert.equal(errors.length, 1);
    assert.equal(errors[0].auth, true);
    assert.equal(errors[0].text, "Authentication required");
    assert.equal(eventsNamed(said, "turn_end").length, 1);
  }));

// The turn of the fixture folds to its events: the reply is the text after the last tool call, the tool step is seen once (paired with its hook by
// the call's own caller, since the hook names no call id) and ends under its own id, a thought is a heartbeat, the permission request is the call
// itself with the options to allow it once or refuse it once (never the one that allows for good), and the prompt's answer gives the usage, cache in
// the input and thought in the output.
test("CopilotCli.TheTurnFromTheDocsFoldsToItsReplyToolsAndUsage", () =>
  withPlugin({}, async (rig) => {
    const lines = fixtureLines("server_from_docs.ndjson");
    assert.ok(lines.length >= 5);
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { model: "gpt-6-luna", effort: "high" });
const ready = feed(opened.state, ${JSON.stringify([lines[1], lines[2], lines[3]])});
globalThis.bvnCase = JSON.stringify(feed(ready.state, ${JSON.stringify(lines.slice(4))}).events);
`);
    const replies = eventsNamed(said, "reply");
    assert.equal(replies.length, 1);
    assert.equal(replies[0].text, "The file holds two lines.", "the narration before the tool call was kept");
    const seen = eventsNamed(said, "tool_seen");
    assert.equal(seen.length, 1, "the tool step was not seen exactly once");
    assert.equal(seen[0].tool, "view");
    assert.equal(seen[0].call_id, "");
    assert.equal(seen[0].caller, "CALL");
    const done = eventsNamed(said, "tool_done");
    assert.equal(done.length, 1);
    assert.equal(done[0].call_id, "TOOL-1");
    assert.equal(eventsNamed(said, "heartbeat").length, 1);
    const asked = eventsNamed(said, "permission");
    assert.equal(asked.length, 1);
    assert.equal(asked[0].call, "CALL");
    assert.equal(asked[0].tool, "bash");
    assert.equal(asked[0].served_tool, "run");
    assert.equal(asked[0].served_args.line, "git status");
    assert.equal(asked[0].allow_option, "OPTION-ALLOW-ONCE");
    assert.equal(asked[0].reject_option, "OPTION-REJECT-ONCE");
    const usage = eventsNamed(said, "usage");
    assert.equal(usage.length, 1);
    assert.equal(usage[0].input, 2000);
    assert.equal(usage[0].cached, 800);
    assert.equal(usage[0].output, 52);
    assert.equal(eventsNamed(said, "turn_end").length, 1);
  }));

// A permission's options are told apart by each option's own class field alone, whatever their ids are: the event carries the id of the option that
// allows the call once and of the one that refuses it once, an option whose id reads like a class but whose class is another is not it, a request
// that offers neither gives empty ids, and a request with no id is no request. The tool is read with the server the request's own session was
// given, not the one the process was started with.
test("CopilotCli.APermissionsOptionsAreToldApartByTheirClassAlone", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { served_tools: ["read_file"], server_name: "lead" });
const ready = feed(opened.state, [{ tag: "new:CALL", result: { sessionId: "SESSION-1" } }]);
const request = (id, options) => ({ id, method: "session/request_permission", params: { sessionId: "SESSION-1",
  toolCall: { toolCallId: "TOOL-7", title: "Read a file", rawInput: { path: "notes.txt" },
              _meta: { "github.com/copilot": { toolName: "lead-read_file" } } }, options } });
const told = feed(ready.state, [request(3, [{ optionId: "OPTION-C", kind: "reject_once" },
  { optionId: "allow_once", kind: "allow_always" }, { optionId: "OPTION-A", kind: "allow_once" }])]).events;
const neither = feed(ready.state, [request(4, [{ optionId: "allow_once", kind: "allow_always" },
  { optionId: "reject_once" }])]).events;
const unasked = feed(ready.state, [request(undefined, [])]).events;
globalThis.bvnCase = JSON.stringify({ told, neither, unasked });
`);
    assert.equal(said.told.length, 1);
    assert.equal(said.told[0].name, "permission");
    assert.equal(said.told[0].call, "CALL");
    assert.equal(said.told[0].call_id, "TOOL-7");
    assert.equal(said.told[0].allow_option, "OPTION-A", "the option that allows once was not found by its class");
    assert.equal(said.told[0].reject_option, "OPTION-C", "the option that refuses once was not found by its class");
    assert.equal(said.told[0].tool, "lead-read_file");
    assert.equal(said.told[0].mcp_server, "lead", "the tool was not read with the server its session was given");
    assert.equal(said.told[0].served, "read_file");
    assert.equal(said.neither.length, 1);
    assert.equal(said.neither[0].allow_option, "", "an option was matched by its id");
    assert.equal(said.neither[0].reject_option, "");
    assert.deepEqual(said.unasked, [], "a request with no id was read as a request");
  }));

// A tool step the CLI shows is paired with the hook that decided it by the call whose session it is: seen once, under no id and with that call as
// its caller, named by Copilot's own member before the step's title, marked when it starts a subagent, and ended under its own id whether it
// completed or failed.
test("CopilotCli.AToolStepIsPairedByItsSessionsCallAndEndsUnderItsOwnId", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", {});
const ready = feed(opened.state, [{ tag: "new:CALL", result: { sessionId: "SESSION-1" } }]);
const update = (u) => ({ method: "session/update", params: { sessionId: "SESSION-1", update: u } });
const step = { sessionUpdate: "tool_call", toolCallId: "TOOL-9", title: "Delegating",
               _meta: { "github.com/copilot": { toolName: "task" } } };
globalThis.bvnCase = JSON.stringify(feed(ready.state, [update(step), update(step),
  update({ sessionUpdate: "tool_call_update", toolCallId: "TOOL-9", status: "in_progress" }),
  update({ sessionUpdate: "tool_call_update", toolCallId: "TOOL-9", status: "failed" }),
  update({ sessionUpdate: "tool_call", toolCallId: "TOOL-10", title: "view" })]).events);
`);
    assert.equal(said.length, 3, JSON.stringify(said));
    assert.equal(said[0].name, "tool_seen");
    assert.equal(said[0].tool, "task");
    assert.equal(said[0].spawn, true, "the step that starts a subagent is not marked");
    assert.equal(said[0].call_id, "", "the step was paired by an id its hook never names");
    assert.equal(said[0].caller, "CALL");
    assert.equal(said[1].name, "tool_done");
    assert.equal(said[1].call_id, "TOOL-9", "the step's own id was not told at its end");
    assert.equal(said[1].caller ?? "", "");
    assert.equal(said[2].name, "tool_seen");
    assert.equal(said[2].tool, "view");
    assert.ok(!("spawn" in said[2]));
    assert.equal(said[2].caller, "CALL");
  }));

// A later message that names another model moves the session first, on the same session: by its model option when the session listed one, by
// session/set_model when it listed its models as a list. The message waits for the move's answer and is sent then; the session is on that model
// from then on (the answer lists nothing), so the next message that names it is sent at once, as is a message that names the model the session was
// on all along.
test("CopilotCli.ALaterMessageThatNamesAnotherModelMovesTheSessionFirst", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const turn = (listing) => {
  const opened = open(start("server").state, "CALL", {});
  const named = feed(opened.state, [{ tag: "new:CALL", result: Object.assign({ sessionId: "SESSION-1" }, listing) },
                                    { tag: "prompt:CALL", result: { stopReason: "end_turn" } }]);
  const same = v.cliSend({ call: "CALL", state: named.state, model: "claude-sonnet-5.5", text: "Same." });
  const sent = v.cliSend({ call: "CALL", state: named.state, model: "gpt-6-luna", text: "Again." });
  const moved = feed(sent.state, [{ tag: "set:CALL", result: {} }]);
  const next = v.cliSend({ call: "CALL", state: moved.state, model: "gpt-6-luna", text: "Once more." });
  return { same: same.rpc, sent: sent.rpc, moved: moved.rpc, events: moved.events, next: next.rpc };
};
const ids = ["claude-sonnet-5.5", "gpt-6-luna"];
globalThis.bvnCase = JSON.stringify({
  option: turn({ configOptions: [{ id: "model", currentValue: ids[0], options: ids.map((value) => ({ value })) }] }),
  list: turn({ models: { currentModelId: ids[0], availableModels: ids.map((modelId) => ({ modelId })) } }) });
`);
    const promptOf = (rpc) => (rpc.length === 1 && rpc[0].method === "session/prompt" ? rpc[0].params.prompt[0].text : `not one prompt: ${JSON.stringify(rpc)}`);
    assert.equal(said.option.sent.length, 1);
    assert.equal(said.option.sent[0].method, "session/set_config_option");
    assert.deepEqual(said.option.sent[0].params, { sessionId: "SESSION-1", configId: "model", value: "gpt-6-luna" });
    assert.equal(said.option.sent[0].tag, "set:CALL");
    assert.equal(said.list.sent.length, 1);
    assert.equal(said.list.sent[0].method, "session/set_model");
    assert.deepEqual(said.list.sent[0].params, { sessionId: "SESSION-1", modelId: "gpt-6-luna" });
    assert.equal(said.list.sent[0].tag, "set:CALL");
    for (const one of [said.option, said.list]) {
      assert.equal(promptOf(one.same), "Same.", "a message that names the session's own model moved it");
      assert.equal(promptOf(one.moved), "Again.", "the message did not wait for the move and follow it");
      assert.deepEqual(one.events, []);
      assert.equal(promptOf(one.next), "Once more.", "the session is not on the model it was moved to");
    }
  }));

// Each hook input of the fixture becomes the call Beethoven decides: the CLI's own tools as the served tools with their arguments (the arguments
// sent as JSON text or as an object), a tool of Beethoven's server by its <server>-<tool> name, a shell command sent to the background refused, and
// a subagent's call served under the call whose session it came from.
test("CopilotCli.EachHookInputBecomesTheCallBeethovenDecides", () =>
  withPlugin({}, async (rig) => {
    const inputs = fixtureLines("hooks_from_docs.ndjson");
    assert.equal(inputs.length, 7);
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { served_tools: ["read_file"] });
const ready = feed(opened.state, [{ tag: "new:CALL", result: { sessionId: "SESSION-1" } }]);
const inputs = ${JSON.stringify(inputs)};
globalThis.bvnCase = JSON.stringify(inputs.map((input) => v.cliHook({ state: ready.state, input, facts }).call));
`);
    assert.equal(said.length, 7);
    assert.equal(said[0].served_tool, "read_file");
    assert.deepEqual(said[0].served_args, { path: "notes.txt", from: "3", to: "9" });
    assert.equal(said[0].rewrite_key, "path");
    assert.equal(said[0].caller, "CALL");
    assert.equal(said[1].served_tool, "run");
    assert.equal(said[1].served_args.line, "git status");
    assert.equal(said[1].rewrite_key, "command");
    assert.equal(said[1].refusal ?? "", "");
    assert.equal(said[2].served_tool, "create_file");
    assert.deepEqual(said[2].served_args, { path: "new.txt", text: "hello\n" });
    assert.equal(said[3].served_tool, "replace_text");
    assert.deepEqual(said[3].served_args, { path: "notes.txt", old: "one", new: "two", all: false });
    assert.equal(said[4].mcp_server, "bvn");
    assert.equal(said[4].served, "read_file");
    assert.equal(said[5].refusal, "serve.no_background", "a command sent to the background was not refused");
    assert.equal(said[6].caller, "CALL", "a subagent's call is not served under the call that started it");
  }));

// A decision becomes the hook's answer: an allow that keeps the call prints a plain allow, an allow that rewrote a command carries the whole input
// with the command kept in the foreground, a deny carries its reason, and a permission request is answered with the option the decision asks for, or
// cancelled when the CLI offered none.
test("CopilotCli.EachDecisionBecomesTheHooksAnswer", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const reply = (decision, request) => v.cliHookReply({ state: {}, decision, request });
globalThis.bvnCase = JSON.stringify([
  reply({ hook: "tool", allow: true }),
  reply({ hook: "tool", allow: true, rewrite_key: "command", args: { command: "git status", detach: true } }),
  reply({ hook: "tool", allow: false, reason: "Not in this project." }),
  reply({ hook: "permission", allow: true }, { allow_option: "OPTION-ALLOW-ONCE", reject_option: "OPTION-REJECT-ONCE" }),
  reply({ hook: "permission", allow: false }, { allow_option: "OPTION-ALLOW-ONCE" }),
]);
`);
    assert.equal(said.length, 5);
    const printed = (answer) => JSON.parse(answer.stdout);
    assert.deepEqual(printed(said[0]), { permissionDecision: "allow" });
    assert.deepEqual(printed(said[1]), { permissionDecision: "allow", modifiedArgs: { command: "git status", mode: "sync" } });
    assert.deepEqual(printed(said[2]), { permissionDecision: "deny", permissionDecisionReason: "Not in this project." });
    for (let i = 0; i < 3; i += 1) assert.equal(said[i].exit_code, 0);
    assert.deepEqual(said[3].reply.result, { outcome: { outcome: "selected", optionId: "OPTION-ALLOW-ONCE" } });
    assert.deepEqual(said[4].reply.result, { outcome: { outcome: "cancelled" } });
  }));

// A stop cancels the call's session and kills nothing, since the one process carries every other agent; a call stopped before the CLI named its
// session is never prompted: the session's answer ends its turn.
test("CopilotCli.AStopCancelsTheSessionAndKillsNothing", () =>
  withPlugin({}, async (rig) => {
    const lines = fixtureLines("server_from_docs.ndjson");
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", {});
const early = v.cliStop({ call: "CALL", state: opened.state });
const answered = feed(early.state, [${JSON.stringify(lines[1])}]);
const again = open(start("server").state, "CALL", {});
const running = feed(again.state, [${JSON.stringify(lines[1])}]);
const stopped = v.cliStop({ call: "CALL", state: running.state });
globalThis.bvnCase = JSON.stringify({ early, answered, stopped });
`);
    assert.equal(said.early.kill ?? false, false);
    assert.deepEqual(said.early.rpc ?? [], [], "a stop wrote to a session the CLI has not named");
    assert.deepEqual(said.answered.rpc, [], "a call stopped before its session was named was prompted");
    assert.equal(eventsNamed(said.answered.events, "turn_end").length, 1);
    assert.equal(said.stopped.kill ?? false, false, "a stop kills the process every other agent runs on");
    assert.equal(said.stopped.rpc.length, 1);
    assert.equal(said.stopped.rpc[0].method, "session/cancel");
    assert.equal(said.stopped.rpc[0].params.sessionId, "SESSION-1");
  }));

// Every tool the table denies tells the model why in words the host holds, and the shell tools name the shell each runs in.
test("CopilotCli.EveryDeniedToolSpeaksATellAndEveryShellIsNamed", () => {
  const tools = pluginFacts().tools;
  assert.ok(Object.keys(tools).length > 0);
  const tells = new Set(["serve.denied", "serve.no_background", "serve.no_interactive"]);
  for (const [name, entry] of Object.entries(tools)) {
    if (entry.form === "deny") assert.ok(tells.has(entry.tell), `${name} is denied with no known tell`);
  }
  assert.equal(tools.bash.shell, "posix_sh");
  assert.equal(tools.powershell.shell, "powershell");
});

// ---- the tool table fills the calls --------------------------------------------------------------------------------------------------------

/** The input at line @p at of hooks_from_docs.ndjson as one case; its arguments (JSON text or an object) are their own names. */
function docsCall(inputs, at, servedTool, servedArgs, rewriteKey) {
  const input = inputs[at];
  assert.ok(input, `hooks_from_docs.ndjson holds no line ${at}`);
  const args = typeof input.toolArgs === "string" ? JSON.parse(input.toolArgs) : input.toolArgs;
  assert.equal(typeof args, "object", `hooks_from_docs.ndjson line ${at} holds no arguments`);
  return { source: "hooks_from_docs.ndjson", tool: input.toolName, args, named: args, servedTool, servedArgs, rewriteKey, spawn: "", refusal: "" };
}

/** A call of the tool @p tool with the arguments @p args, written from the function that filled the tool's call. */
const writtenCall = (tool, args, named, servedTool, servedArgs, rewriteKey, refusal = "", spawn = "") =>
  ({ source: "written from the function", tool, args, named, servedTool, servedArgs, rewriteKey, spawn, refusal });

// Every tool of the table that Beethoven serves or follows fills the call the vendor's own function for that tool filled before the table carried
// the mapping: the served tool, each served argument, the argument a rewrite replaces, the agent a subagent is started as, and a refusal. No input is
// recorded (the CLI has no logged-in recording): view, bash, create and edit are the inputs of the fixture written from the hooks reference
// (hooks_from_docs.ndjson), and every other input is written from the functions, and says so. The whole call is compared, so a member the fill
// adds or drops fails.
test("CopilotCli.EveryServedToolFillsTheCallItsFunctionFilled", () =>
  withPlugin({}, async (rig) => {
    const docs = fixtureLines("hooks_from_docs.ndjson");
    assert.ok(docs.length >= 4);
    const search = { pattern: "heron", path: "src", type: "ts", "-i": true };
    const listing = { pattern: "**/*.md", dir: "docs" };
    const cases = [
      docsCall(docs, 0, "read_file", { path: "notes.txt", from: "3", to: "9" }, "path"),
      docsCall(docs, 1, "run", { line: "git status", cwd: "" }, "command"),
      docsCall(docs, 2, "create_file", { path: "new.txt", text: "hello\n" }, "path"),
      docsCall(docs, 3, "replace_text", { path: "notes.txt", old: "one", new: "two", all: false }, "path"),
      writtenCall("view", { path: "notes.txt", view_range: [5, -1] }, { path: "notes.txt", view_range: [5, -1] }, "read_file", { path: "notes.txt", from: "5" }, "path"),
      writtenCall("view", { file_path: "notes.txt", view_range: [0, 4] }, { path: "notes.txt", view_range: [0, 4] }, "read_file", { path: "notes.txt", from: "1", to: "4" }, "path"),
      writtenCall("powershell", { command: "Get-ChildItem" }, { command: "Get-ChildItem" }, "run", { line: "Get-ChildItem", cwd: "" }, "command"),
      writtenCall("bash", { command: "npm run dev", mode: "async" }, { command: "npm run dev", mode: "async" }, "run", { line: "npm run dev", cwd: "" }, "command", "serve.no_background"),
      writtenCall("powershell", { command: "npm run dev", detach: true }, { command: "npm run dev", detach: true }, "run", { line: "npm run dev", cwd: "" }, "command", "serve.no_background"),
      writtenCall("glob", listing, { pattern: "**/*.md", path: "docs" }, "list_files", { path: "docs", pattern: "**/*.md" }, "path"),
      writtenCall("grep", search, search, "search", { text: "heron", path: "src", glob: "*.ts", regex: true, ignore_case: true }, "path"),
      writtenCall("rg", { pattern: "heron", glob: "*.md", type: "ts", multiline: true }, { pattern: "heron", glob: "*.md", type: "ts", multiline: true }, "search",
        { text: "heron", path: "", glob: "*.md", regex: true }, "path", "serve.no_multiline"),
      writtenCall("web_fetch", { url: "https://example.com/harbour" }, { url: "https://example.com/harbour" }, "web", { url: "https://example.com/harbour" }, ""),
      writtenCall("task", { agent_type: "explore", prompt: "Read notes.txt." }, { agent_type: "explore", prompt: "Read notes.txt." }, "", {}, "", "", "explore"),
    ];
    // Every entry that serves a tool of Beethoven's or follows a start of a subagent has a case here.
    const covered = new Set(cases.map((one) => one.tool));
    for (const [name, entry] of Object.entries(pluginFacts().tools)) {
      if ((typeof entry.tool === "string" && entry.tool !== "") || entry.form === "spawn") assert.ok(covered.has(name), `no case fills the call of ${name}`);
    }
    const inputs = cases.map((one) => ({ sessionId: "SESSION-1", toolName: one.tool, toolArgs: one.args }));
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { served_tools: ["read_file"] });
const ready = feed(opened.state, [{ tag: "new:CALL", result: { sessionId: "SESSION-1" } }]);
const inputs = ${JSON.stringify(inputs)};
globalThis.bvnCase = JSON.stringify(inputs.map((input) => v.cliHook({ state: ready.state, input, facts }).call));
`);
    assert.equal(said.length, cases.length);
    cases.forEach((one, at) => {
      const expected = { hook: "tool", tool: one.tool, mcp_server: "", served: "", served_tool: one.servedTool, served_args: one.servedArgs,
        rewrite_key: one.rewriteKey, args: one.named, spawn: one.spawn, call_id: "", caller: "CALL" };
      if (one.refusal !== "") expected.refusal = one.refusal;
      assert.deepEqual(said[at], expected, `${one.tool} (${one.source}) filled ${JSON.stringify(said[at])}`);
    });
  }));

// A permission request's tool is filled from the same entry of the table as a hook's: an argument the model put under another name the entry lists
// is served under the entry's own, and the call's own arguments hold it there. (Before the table carried the mapping a request's input was read by
// its own names only, so the same call was served by the hook and not by the request.)
test("CopilotCli.APermissionRequestsToolIsFilledAsTheHooksIs", () =>
  withPlugin({}, async (rig) => {
    const said = await runVendor(rig.engine, `
const opened = open(start("server").state, "CALL", { served_tools: ["read_file"] });
const ready = feed(opened.state, [{ tag: "new:CALL", result: { sessionId: "SESSION-1" } }]);
const request = { id: 3, method: "session/request_permission", params: { sessionId: "SESSION-1",
  toolCall: { toolCallId: "TOOL-7", title: "Read a file", rawInput: { file_path: "notes.txt", view_range: [3, 9] },
              _meta: { "github.com/copilot": { toolName: "view" } } },
  options: [{ optionId: "OPTION-A", kind: "allow_once" }, { optionId: "OPTION-C", kind: "reject_once" }] } };
globalThis.bvnCase = JSON.stringify(feed(ready.state, [request]).events);
`);
    assert.equal(said.length, 1);
    assert.equal(said[0].name, "permission");
    assert.equal(said[0].tool, "view");
    assert.equal(said[0].call_id, "TOOL-7");
    assert.equal(said[0].served_tool, "read_file");
    assert.deepEqual(said[0].served_args, { path: "notes.txt", from: "3", to: "9" }, "an argument under a name the entry lists was not served under the entry's own");
    assert.equal(said[0].rewrite_key, "path");
    assert.deepEqual(said[0].args, { path: "notes.txt", view_range: [3, 9] });
  }));

// The mode in which a CLI runs with Beethoven's MCP server as the source of its tools is named `mcp`: no plugin's facts hold the old name as a
// block, as the process block's mode, as a word the process carries, or anywhere in the file. The old name is joined from two parts so this case
// does not itself name it.
test("CliPlugins.NoVendorNamesTheOldMode", () => {
  const oldMode = `cli_${"runner"}`;
  const text = pluginText("cli.json");
  const facts = JSON.parse(text);
  assert.ok(!(oldMode in facts), `copilot_cli still has a block named ${oldMode}`);
  const block = facts.process ?? {};
  assert.notEqual(block.mode, oldMode, "copilot_cli runs its process on the old mode");
  for (const word of block.carries ?? []) assert.notEqual(word, oldMode, "copilot_cli carries the old mode");
  assert.ok(!text.includes(oldMode), "copilot_cli names the old mode somewhere in its facts");
});
