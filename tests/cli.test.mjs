// The GitHub Copilot plugin as it comes with Beethoven in files/plugins/copilot_cli, run on the cli_host library: its manifest and facts, its
// account and install through Beethoven's installer, where it looks for its program, its start, its sessions, its turns, its permission
// requests, its hook and the hook's answers, and its stop.
// SPDX-License-Identifier: Apache-2.0
//
// Each case loads the plugin and the library into the engine's run mode (tests/rig.mjs): the plugin starts and provides every slot, its account
// offers a login and the vendor's own install command for the platform the host is told it runs on, an install runs exactly the command the user
// was shown through the installer exit. A call is posted through the host to a made-up process of the CLI, which the case answers line by line
// (the Agent Client Protocol), and the case reads what the host sees: the start's arguments and files, the session's requests, the call's reply,
// usage and error, the permission requests put to the serve handler and their answers, and each hook input as the call it is served as. The
// fixtures were written by hand from the protocol, the CLI's ACP server reference and its hooks reference (cli.json's sources,
// fixtures.hand_written): they stand until a logged-in run is recorded.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { manifest } from "./cli_server.mjs";
import { MODEL_LIST, MODEL_OPTION, answerRequest, answerTo, awaitWritten, failRequest, docsReplay, fixtureLines, message, nameNthSession, nameSession, pluginFacts, pluginText, promptTextOf, proveServer, runVendor, sayLine, turn, withMethod, withPlugin } from "./rig.mjs";
import { pluginDir } from "./cli_server.mjs";

const NOTICE_KEY = "web_copilot_cli__notice";
const NAME_KEY = "web_copilot_cli__display_name";
/** Every language folder of the plugin's packs, each with what its web.json holds under the key (undefined: the key is missing). */
const packWords = (key) => readdirSync(join(pluginDir, "localization")).map((lang) => [lang, JSON.parse(readFileSync(join(pluginDir, "localization", lang, "web.json"), "utf8")).web?.[key]]);

/** The install command the vendor's translator gives on Windows: WinGet's package, run by the system PowerShell. */
const WINDOWS_INSTALL = ["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
  "winget install --id GitHub.Copilot --exact --source winget --accept-source-agreements --accept-package-agreements"];

/** And on any other platform: the vendor's install script, piped into bash. */
const POSIX_INSTALL = ["/bin/sh", "-c", "curl -fsSL https://gh.io/copilot-install | bash"];

/** The key of the notice the plugin's section shows: the section is pushed with a status answer, and the notice is its Note `notice`. */
async function noticeKey(engine) {
  await engine.ask("account", "status", {});
  const found = await sectionNode(engine, "notice");
  return found?.words?.key;
}

/** The node @p id of the section the plugin last pushed; undefined when it draws none. */
async function sectionNode(engine, id) {
  const frame = await engine.section();
  const walk = (node) => {
    if (!node || typeof node !== "object") return undefined;
    if (node.id === id) return node;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return undefined;
  };
  return walk(frame?.tree ?? frame);
}

/** Presses Install in the plugin's section and says yes to the question; answers the question once the installer runs. */
async function pressInstall(rig) {
  await rig.engine.ask("account", "status", {});
  await rig.engine.press("install", "install");
  const [asked] = await rig.engine.awaitConsents(1);
  rig.engine.answerConsent(asked.id, "yes");
  await rig.awaitInstalls(1);
  return asked;
}

/** The installer's program as a file of the load, so the engine finds what the target names. */
const installerFile = (platform) => ({ [installCommand(platform)[0]]: "" });

/** The command of the install target the manifest registers for @p platform ("windows" or "posix"). */
const installCommand = (platform) => {
  const target = manifest().targets.install[platform];
  return [target.program, ...target.args];
};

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
    assert.equal((await engine.ask("account", "status", {})).body.display_name, NAME_KEY, "copilot_cli provides no account");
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

// The account offers a login (the facts name its arguments) and an install (the plugin gives its command), and no refresh (the CLI has no
// command that prints its models); the panel shows the CLI's name and its notice.
test("CopilotCli.ItsAccountOffersLoginAndInstallAndNoRefresh", () =>
  withPlugin({}, async (rig) => {
    const status = (await rig.engine.ask("account", "status", {})).body;
    // The login and the install are the targets the manifest registers, and the section draws a button for each.
    assert.ok(manifest().targets.login, "the account offers no login");
    assert.ok(manifest().targets.install, "the account offers no install");
    assert.equal(status.refresh, false, "the account offers a refresh, which the CLI has no model-list command for");
    assert.equal(status.display_name, NAME_KEY);
    assert.equal(await noticeKey(rig.engine), NOTICE_KEY);
    assert.equal(pluginFacts().notice, true);
    assert.equal(packWords(NAME_KEY).find(([lang]) => lang === "en")[1], "GitHub Copilot");
    for (const [lang, text] of packWords(NOTICE_KEY)) assert.ok(typeof text === "string" && text.includes("COPILOT_HOME"), `${lang} pack holds no notice`);
    assert.deepEqual(manifest().targets.login.args, ["login"]);

    // The version line and the update command of this vendor: what its facts say and what its manifest grants. The vendor names no update
    // command and no check of its own (none is on record), so the account offers no update anywhere, and the automatic update is on exactly
    // where a recording allows it: never.
    const facts = pluginFacts();
    assert.ok(!manifest().targets.update, "the account offers an update the vendor has no command for");
    assert.deepEqual(facts.version_args, ["--version"]);
    assert.equal(facts.recorded_version, "1.0.114");
    assert.equal(status.recorded_version, "1.0.114");
    for (const name of ["version_args", "recorded_version"]) {
      assert.equal(typeof facts.sources?.[name], "string", `no source for ${name}`);
      assert.notEqual(facts.sources[name], "", `no source for ${name}`);
    }
    const read = await runVendor(rig.engine, `globalThis.bvnCase = JSON.stringify(v.cliVersion({ stdout: ${JSON.stringify("GitHub Copilot CLI 1.0.114\n")} }));`);
    assert.equal(read.version, "1.0.114", "the recorded version line does not read to its version");
    assert.ok(!("update_args" in facts), "copilot_cli names an update command it has not recorded");
    assert.ok(!("update_check_args" in facts), "copilot_cli names a check of its own");
    assert.equal(facts.update_auto === true, existsSync(join(pluginDir, "tests", "fixtures", "update_current.txt")));
    assert.ok("dialog" in manifest().capabilities, "not granted the dialog capability");
    assert.ok("installer" in manifest().capabilities, "not granted the installer");
  }));

// The install the section offers is the vendor's own installer for the platform: the command the manifest registers, word for word.
test("CopilotCli.TheInstallQuestionIsTheVendorsNativeInstallerForThisPlatform/windows", () =>
  withPlugin({ host: "windows" }, async (rig) => {
    // The run holds no file at a Windows path, so the installer is not run here; the question shows the registered command as it is.
    assert.deepEqual(installCommand("windows"), WINDOWS_INSTALL);
    await rig.engine.ask("account", "status", {});
    assert.ok(await sectionNode(rig.engine, "install"), "no install button is drawn");
  }));

// The user's yes runs exactly the command the question showed, through the installer. The plugin has no install step of its own:
// nothing else runs.
test("CopilotCli.TheInstallQuestionIsTheVendorsNativeInstallerForThisPlatform/linux", () =>
  withPlugin({ host: "linux", files: installerFile("posix") }, async (rig) => {
    assert.deepEqual(installCommand("posix"), POSIX_INSTALL);
    const asked = await pressInstall(rig);
    assert.ok(String(asked.target_text).includes(POSIX_INSTALL.at(-1)), `the question does not show the command: ${JSON.stringify(asked)}`);
    assert.equal(rig.installs[0].plugin, "copilot_cli");
    assert.deepEqual(rig.installs[0].argv, POSIX_INSTALL, "the installer ran another command than the one the user was shown");
    rig.installs[0].finish(0);
    await rig.settle();
    assert.equal(rig.installs.length, 1);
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
  await withPlugin({ edit: proveServer, programs: {}, host: "linux", files: installerFile("posix") }, async (rig) => {
    assert.deepEqual(await rig.routes(), [], "the plugin brought routes for a program that is not installed");
    await pressInstall(rig);
    rig.installs[0].finish(0);
    await rig.settle();
  });
  await withPlugin({ edit: proveServer, searchFolders: true }, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the installed program brought no route");
    for (const route of routes) assert.ok(route.key.startsWith("plugin:copilot_cli/"), route.key);
    assert.ok(routes.some((route) => route.model === "claude-sonnet-5.5"), "the CLI's default model brought no route");
  });
});

// ---- the plugin driven through a call posted to the host -----------------------------------------------------------------------------------

/** The arguments the forbidden list names, one a line, comments left out. */
const forbiddenArgs = () => new Set(readFileSync(join(pluginDir, "tests", "fixtures", "forbidden_args.txt"), "utf8").split(/\r?\n/).filter((line) => line !== "" && !line.startsWith("#")));

/** A call of one agent posted through the host on the proven server mode; answers the post, its process and the agent's token. */
async function calledAs(rig, extra = {}) {
  const { token } = await rig.engine.agent("copilot-agent");
  const call = rig.post("Read notes.txt.", { ...extra, agentToken: token });
  return { call, process: await rig.server(0), token };
}

/** Ends the open call: the CLI's prompt is answered with the end of the turn, and the call's answer is returned. */
async function endTurn(rig, process, call, nth = 1) {
  await awaitWritten(rig, process, "session/prompt", nth);
  const prompt = withMethod(process.lines(), "session/prompt")[nth - 1];
  // The CLI says its reply, then answers the prompt: a turn that ends with no words is the CLI's failure, not a reply.
  sayLine(process, { method: "session/update", params: { sessionId: prompt.params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } } } });
  answerRequest(process, prompt, { stopReason: "end_turn" });
  return (await call).body;
}

/** The text a file the plugin wrote to its folders holds, at a path ending @p suffix; undefined when it wrote none. */
async function writtenFile(rig, suffix) {
  const writes = (await rig.engine.folderLog()).writes.filter((path) => path.endsWith(suffix));
  return writes.length === 0 ? undefined : (await rig.engine.folderRead(writes[writes.length - 1])).text;
}

// The start runs the ACP server with the flags its help names, every one a literal of the facts and none on the forbidden list; the CLI gets a home
// folder of the session's own (its settings, the user's config.json linked for the login, and a hooks file whose one hook before every tool
// starts the relay's words with no shell); the handshake declares no file system and no terminal.
test("CopilotCli.TheStartRunsTheAcpServerOnAHomeOfItsOwn", () =>
  withPlugin({ edit: proveServer }, async (rig) => {
    rig.engine.logStart();
    const { process } = await calledAs(rig);
    const child = process.child;
    assert.deepEqual(child.argv, ["--acp", "--no-auto-update", "--disable-builtin-mcps", "--no-custom-instructions", "--no-ask-user",
      "--disable-client-telemetry", "--disallow-temp-dir"]);
    const facts = pluginFacts();
    const forbidden = forbiddenArgs();
    assert.ok(forbidden.size > 0, "no forbidden argument was read");
    for (const arg of child.argv) {
      assert.ok(facts.literals.includes(arg), `${arg} is not a literal of the facts`);
      assert.ok(!forbidden.has(arg), `${arg} is on the forbidden list`);
    }
    for (const never of ["--allow-all", "--allow-all-tools", "--yolo", "--allow-all-paths", "--autopilot"]) {
      assert.ok(!child.argv.includes(never), `${never} turns the CLI's own approvals off`);
    }
    assert.ok(child.env.COPILOT_HOME.endsWith("/copilot_home"), child.env.COPILOT_HOME);
    assert.equal(child.env.COPILOT_AUTO_UPDATE, "false");
    for (const name of facts.env.set_names) assert.ok(name in child.env, `the start does not set ${name}`);

    // The user's config.json is linked into the run's home where the host knows the user's home folder; here it does not, and says so.
    assert.ok((await rig.engine.logTake()).some((line) => line.includes("cannot link the user's file .copilot/config.json")), "the plugin did not ask for the user's config.json");
    const settings = JSON.parse(await writtenFile(rig, "/copilot_home/settings.json"));
    assert.equal(settings.remoteExport, false, "a session's history is synced to the user's account");
    assert.equal(settings.continueOnAutoMode, false, "a rate limit switches the session to another model");
    const hooks = JSON.parse(await writtenFile(rig, "/copilot_home/hooks/bvn.json"));
    assert.equal(hooks.version, 1);
    const before = hooks.hooks.preToolUse;
    assert.equal(before.length, 1, "there is not one hook before every tool");
    assert.equal(before[0].exec, "/opt/bvn/bvn_relay");
    assert.deepEqual(before[0].args.slice(0, 2), ["hook", "--conf"]);
    assert.ok(!("bash" in before[0] || "powershell" in before[0] || "command" in before[0]), "the hook runs through a shell");
    assert.ok(before[0].timeoutSec > 30, "the CLI's clock for the hook ends before the relay's");

    await process.awaitLines(1);
    const handshake = process.lines()[0];
    assert.equal(handshake.method, "initialize");
    assert.equal(handshake.params.clientCapabilities.fs.readTextFile, false);
    assert.equal(handshake.params.clientCapabilities.terminal, false);
  }));

// A session opens in the stage root named like the project, with Beethoven's own server for the tools its caller serves; the CLI's answer names
// the session and its options, and the session is moved to its own model and effort before its first prompt, which leads with the system prompt.
test("CopilotCli.ASessionIsMovedToItsModelAndEffortBeforeItsPrompt", () =>
  withPlugin({ edit: proveServer, served: ["read_file"] }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "gpt-6-luna", effort: "high", served_tools: ["read_file"],
      messages: [message("system", "Be brief."), message("user", "Read notes.txt.")] });
    await awaitWritten(rig, process, "session/new", 1);
    const opened = withMethod(process.lines(), "session/new")[0];
    assert.ok(opened.params.cwd.endsWith("/project"), opened.params.cwd);

    // The CLI's own turn (the fixture): its answer to the session lists the model and the effort, each is moved, then the prompt is sent.
    const replay = docsReplay("server_from_docs.ndjson");
    assert.ok(await replay.playUntil(process, replay.stepOf("session/set_config_option", 1) + 2), replay.why);
    const moves = withMethod(process.lines(), "session/set_config_option");
    assert.equal(moves.length, 2);
    assert.deepEqual(moves[0].params, { sessionId: "SESSION-1", configId: "model", value: "gpt-6-luna" });
    assert.deepEqual(moves[1].params, { sessionId: "SESSION-1", configId: "reasoning_effort", value: "high" });
    await awaitWritten(rig, process, "session/prompt", 1);
    const prompt = promptTextOf(withMethod(process.lines(), "session/prompt")[0]);
    assert.ok(prompt.includes("Be brief.") && prompt.includes("Read notes.txt."), prompt);
    assert.ok(prompt.indexOf("Be brief.") < prompt.indexOf("Read notes.txt."), "the system prompt does not lead");
    // The tool step the CLI shows is paired with the hook that decided it: the hook of the view is sent before the turn goes on.
    await rig.hookOf(fixtureLines("hooks_from_docs.ndjson")[0]);
    assert.ok(await replay.play(process), replay.why);
    assert.ok(!(await call).body.error);

    // The session is given Beethoven's own server for the tools its caller serves.
    assert.equal(opened.params.mcpServers.length, 1, "the session is not given Beethoven's server");
    assert.equal(opened.params.mcpServers[0].name, "bvn");
    assert.equal(opened.params.mcpServers[0].command, "/opt/bvn/bvn_relay");
  }));

// An effort the session's model does not offer is not sent: the session goes straight to its prompt.
test("CopilotCli.AnEffortTheModelDoesNotOfferIsNotSent", () =>
  withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "claude-sonnet-5.5", effort: "max" });
    const replay = docsReplay("server_from_docs.ndjson");
    assert.ok(await replay.playUntil(process, replay.stepOf("session/new") + 2), replay.why);
    await awaitWritten(rig, process, "session/prompt", 1);
    assert.equal(withMethod(process.lines(), "session/set_config_option").length, 0, "an effort the model does not offer was sent");
    const reply = await endTurn(rig, process, call);
    assert.ok(!reply.error, reply.error);
  }));

// A session whose answer lists its models as a list rather than an option is moved with session/set_model.
test("CopilotCli.ASessionThatListsItsModelsIsMovedBySetModel", async () => {
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "gpt-6-luna" });
    await nameSession(rig, process, MODEL_LIST);
    await awaitWritten(rig, process, "session/set_model", 1);
    const moved = withMethod(process.lines(), "session/set_model");
    assert.equal(moved.length, 1);
    assert.deepEqual(moved[0].params, { sessionId: "SESSION-1", modelId: "gpt-6-luna" });
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "the session was prompted before its model was set");
    answerRequest(process, moved[0], {});
    const reply = await endTurn(rig, process, call);
    assert.ok(!reply.error, reply.error);
  });
  // A model the list does not hold is refused, and the session is neither moved nor prompted.
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "no-such-model" });
    await nameSession(rig, process, MODEL_LIST);
    const reply = (await call).body;
    assert.ok(reply.error && reply.error.includes("no-such-model"), "a model the list does not hold was not refused as gone");
    assert.equal(withMethod(process.lines(), "session/set_model").length, 0);
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0);
  });
});

// A model the session does not offer ends the call with an error that says the model is gone, and no prompt is sent; the same holds for a later
// message that asks for such a model.
test("CopilotCli.AModelTheCliDoesNotOfferIsGone", async () => {
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "no-such-model" });
    await nameSession(rig, process, MODEL_OPTION);
    const reply = (await call).body;
    assert.ok(reply.error, "the call did not fail");
    assert.ok(reply.error.includes("no-such-model"), `the error does not name the model: ${reply.error}`);
    assert.equal(withMethod(process.lines(), "session/set_config_option").length, 0, "a session was moved to a model the CLI does not offer");
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "a message was sent for a model the CLI does not offer");
  });
  await withPlugin({ edit: proveServer }, async (rig) => {
    const one = rig.post("First.", { conversation: "plan-run-1", model: "claude-sonnet-5.5", messages: [message("user", "First.")] });
    const process = await rig.server(0);
    await nameSession(rig, process, MODEL_OPTION);
    assert.ok(!(await endTurn(rig, process, one)).error);
    const two = rig.post("Again.", { conversation: "plan-run-1", model: "no-such-model",
      messages: [message("user", "First."), message("assistant", "Done."), message("user", "Again.")] });
    await nameNthSession(rig, process, 2, "SESSION-2", MODEL_OPTION);
    const refused = (await two).body;
    assert.ok(refused.error && refused.error.includes("no-such-model"), "a later message's model the CLI does not offer was not refused");
    assert.equal(withMethod(process.lines(), "session/prompt").length, 1, "the later message was sent on a model the CLI does not offer");
  });
});

// A session the CLI refuses because the user must log in first ends the call with an error that says so.
test("CopilotCli.ASessionRefusedForALoginEndsWithAnAuthError", async () => {
  const login = { code: -32000, message: "Authentication required" };
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig);
    await awaitWritten(rig, process, "session/new", 1);
    failRequest(process, withMethod(process.lines(), "session/new")[0], login);
    const reply = (await call).body;
    assert.equal(reply.auth_required, true, "a refusal for a login was not marked as the account's fault");
    assert.equal(reply.error, "Authentication required");
  });
  // The code is an auth error whichever request it answers: the prompt, and the switch of the session's model.
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig);
    await nameSession(rig, process, MODEL_OPTION);
    await awaitWritten(rig, process, "session/prompt", 1);
    failRequest(process, withMethod(process.lines(), "session/prompt")[0], login);
    assert.equal((await call).body.auth_required, true, "a refused prompt was not marked as the account's fault");
  });
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "gpt-6-luna" });
    await nameSession(rig, process, MODEL_OPTION);
    await awaitWritten(rig, process, "session/set_config_option", 1);
    failRequest(process, withMethod(process.lines(), "session/set_config_option")[0], login);
    assert.equal((await call).body.auth_required, true, "a refused switch was not marked as the account's fault");
  });
});

// The turn of the fixture: the reply is the text after the last tool call, a permission request is the call itself put to the serve handler with
// the options to allow it once or refuse it once (never the one that allows for good) and answered by the option the verdict asks for, a thought
// is no part of the reply, the prompt's answer gives the usage (cache in the input, thought in the output); a tool step the CLI shows is not
// the call's reply; and a session that lists its models as an option is moved before its first prompt.
test("CopilotCli.TheTurnFromTheDocsFoldsToItsReplyToolsAndUsage", async () => {
  await withPlugin({ edit: proveServer }, async (rig) => {
    rig.engine.logStart();
    const { call, process } = await calledAs(rig, { model: "gpt-6-luna", effort: "high", conversation: "plan-run-1" });
    const replay = docsReplay("server_from_docs.ndjson");
    // The CLI's own tool step is paired with the hook that decided it: the host's hook for the view is sent once the session is named.
    assert.ok(await replay.playUntil(process, replay.stepOf("session/set_config_option", 1) + 2), replay.why);
    await rig.hookOf(fixtureLines("hooks_from_docs.ndjson")[0]);
    assert.ok(await replay.playUntil(process, replay.steps.length - 1), replay.why);

    await rig.engine.changed(() => rig.state.permits.length >= 1, "the permission request was never put to the serve handler");
    const asked = rig.state.permits[0].request;
    assert.equal(asked.tool, "bash");
    assert.equal(asked.allow_option, "OPTION-ALLOW-ONCE");
    assert.equal(asked.reject_option, "OPTION-REJECT-ONCE");
    assert.deepEqual((await answerTo(rig, process, 7)).result, { outcome: { outcome: "selected", optionId: "OPTION-ALLOW-ONCE" } });

    assert.ok(await replay.play(process), replay.why);
    const reply = (await call).body;
    assert.ok(!reply.error, reply.error);
    assert.equal(reply.content, "The file holds two lines.", "the narration before the tool call was kept");
    assert.equal(reply.prompt_tokens, 2000);
    assert.equal(reply.cached_tokens, 800);
    assert.equal(reply.completion_tokens, 52);
    assert.deepEqual((await rig.engine.logTake()).filter((line) => line.includes("[WARN ") && line.includes("usage")), [], "something was said about the response's usage");

    // The answer to a switch lists the options the session offers from then on: a later message that names a model the listing lacks is refused.
    const prompts = withMethod(process.lines(), "session/prompt").length;
    const later = rig.post("Again.", { conversation: "plan-run-1", model: "no-such-model",
      messages: [message("user", "Read notes.txt."), message("assistant", "The file holds two lines."), message("user", "Again.")] });
    await nameNthSession(rig, process, 2, "SESSION-2", MODEL_OPTION);
    const laterBody = (await later).body;
    assert.ok(laterBody.error && laterBody.error.includes("no-such-model"), "a model the CLI does not offer was not refused");
    assert.equal(withMethod(process.lines(), "session/prompt").length, prompts, "a model the session no longer offers was prompted");
  });
  // A session whose answer lists no models is moved to the model asked for; when the switch's answer then lists the models and that one is
  // not among them, the call ends with an error that says the model is gone and no prompt is sent.
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig, { model: "no-such-model" });
    await nameSession(rig, process, {});
    await awaitWritten(rig, process, "session/set_config_option", 1);
    const first = withMethod(process.lines(), "session/set_config_option")[0];
    assert.equal(first.params.value, "no-such-model");
    answerRequest(process, first, MODEL_OPTION);
    const reply = (await call).body;
    assert.ok(reply.error && reply.error.includes("no-such-model"), "a model the switch's own listing lacks was not refused as gone");
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "a prompt was sent on a model the session does not offer");
  });
});

// A permission's options are told apart by each option's own class field alone, whatever their ids are: the request put to the serve handler
// carries the id of the option that allows the call once and of the one that refuses it once, an option whose id reads like a class but whose
// class is another is not it, a request that offers neither is cancelled, and a request with no id is no request. The tool is read with the
// server the session was given.
test("CopilotCli.APermissionsOptionsAreToldApartByTheirClassAlone", () =>
  withPlugin({ edit: proveServer, served: ["read_file"] }, async (rig) => {
    const { call, process } = await calledAs(rig, { served_tools: ["read_file"] });
    await nameSession(rig, process);
    await awaitWritten(rig, process, "session/prompt", 1);
    const request = (id, options) => ({ id, method: "session/request_permission", params: { sessionId: "SESSION-1",
      toolCall: { toolCallId: "TOOL-7", title: "Read a file", rawInput: { path: "notes.txt" },
                  _meta: { "github.com/copilot": { toolName: "bvn-read_file" } } }, options } });
    sayLine(process, request(3, [{ optionId: "OPTION-C", kind: "reject_once" }, { optionId: "allow_once", kind: "allow_always" },
      { optionId: "OPTION-A", kind: "allow_once" }]));
    await rig.engine.changed(() => rig.state.permits.length >= 1, "the first request");
    const told = rig.state.permits[0].request;
    assert.equal(told.call_id, "TOOL-7");
    assert.equal(told.allow_option, "OPTION-A", "the option that allows once was not found by its class");
    assert.equal(told.reject_option, "OPTION-C", "the option that refuses once was not found by its class");
    assert.equal(told.tool, "bvn-read_file");
    assert.deepEqual((await answerTo(rig, process, 3)).result, { outcome: { outcome: "selected", optionId: "OPTION-A" } });

    sayLine(process, request(4, [{ optionId: "allow_once", kind: "allow_always" }, { optionId: "reject_once" }]));
    await rig.engine.changed(() => rig.state.permits.length >= 2, "the second request");
    assert.equal(rig.state.permits[1].request.allow_option, "", "an option was matched by its id");
    assert.equal(rig.state.permits[1].request.reject_option, "");
    assert.deepEqual((await answerTo(rig, process, 4)).result, { outcome: { outcome: "cancelled" } }, "a request that offers neither was not cancelled");

    sayLine(process, request(undefined, []));
    await rig.settle();
    assert.equal(rig.state.permits.length, 2, "a request with no id was read as a request");

    // The request's tool is filled from the same entry of the table as a hook's: an argument the model put under another name the entry lists is
    // served under the entry's own, and the call's own arguments hold it there.
    sayLine(process, { id: 5, method: "session/request_permission", params: { sessionId: "SESSION-1",
      toolCall: { toolCallId: "TOOL-8", title: "Read a file", rawInput: { file_path: "notes.txt", view_range: [3, 9] },
                  _meta: { "github.com/copilot": { toolName: "view" } } },
      options: [{ optionId: "OPTION-A", kind: "allow_once" }, { optionId: "OPTION-C", kind: "reject_once" }] } });
    await rig.engine.changed(() => rig.state.permits.length >= 3, "the third request");
    const filled = rig.state.permits[2].request;
    assert.equal(filled.tool, "view");
    assert.equal(filled.call_id, "TOOL-8");
    assert.equal(filled.served_tool, "read_file");
    assert.deepEqual(filled.served_args, { path: "notes.txt", from: "3", to: "9" }, "an argument under a name the entry lists was not served under the entry's own");
    assert.equal(filled.rewrite_key, "path");
    await endTurn(rig, process, call);
  }));

// A later message of a conversation that names the model the session is on is prompted at once; one that names another model is given a session
// of its own on the same process, which is moved to that model by its model option when it listed one, by session/set_model when it listed its
// models as a list, and then prompted.
test("CopilotCli.ALaterMessageThatNamesAnotherModelMovesTheSessionFirst", async () => {
  const conversation = (text, history) => ({ conversation: "plan-run-1", messages: [...history, message("user", text)] });
  for (const [form, listing, method, moveOf] of [
    ["option", MODEL_OPTION, "session/set_config_option", { configId: "model", value: "gpt-6-luna" }],
    ["list", MODEL_LIST, "session/set_model", { modelId: "gpt-6-luna" }],
  ]) {
    await withPlugin({ edit: proveServer }, async (rig) => {
      const one = rig.post("First.", { ...conversation("First.", []), model: "claude-sonnet-5.5" });
      const process = await rig.server(0);
      await nameSession(rig, process, listing);
      assert.ok(!(await endTurn(rig, process, one, 1)).error);
      const history = [message("user", "First."), message("assistant", "Done.")];

      // The model the session is on: sent at once.
      const same = rig.post("Same.", { ...conversation("Same.", history), model: "claude-sonnet-5.5" });
      assert.ok(!(await endTurn(rig, process, same, 2)).error);
      assert.ok(promptTextOf(withMethod(process.lines(), "session/prompt")[1]).includes("Same."), form);
      assert.equal(withMethod(process.lines(), method).length, 0, `${form}: a message that names the session's own model moved it`);

      // Another model: a session of its own on the same process, moved to the model, then prompted.
      const more = [...history, message("user", "Same."), message("assistant", "Done.")];
      const again = rig.post("Again.", { ...conversation("Again.", more), model: "gpt-6-luna" });
      await nameNthSession(rig, process, 2, "SESSION-2", listing);
      assert.equal(rig.servers.length, 1, `${form}: a message that names another model started a process of its own`);
      await awaitWritten(rig, process, method, 1);
      const sent = withMethod(process.lines(), method)[0];
      assert.deepEqual(sent.params, { sessionId: "SESSION-2", ...moveOf }, form);
      assert.equal(withMethod(process.lines(), "session/prompt").length, 2, `${form}: the message did not wait for the move`);
      answerRequest(process, sent, {});
      assert.ok(!(await endTurn(rig, process, again, 3)).error);
      assert.ok(promptTextOf(withMethod(process.lines(), "session/prompt")[2]).includes("Again."), form);
    });
  }
});

// Each hook input of the fixture becomes the call Beethoven decides, and each decision the hook's answer: the CLI's own tools as the served
// tools with their arguments (sent as JSON text or as an object), a tool of Beethoven's server by its <server>-<tool> name, a shell command sent
// to the background refused, and a subagent's call served under the call whose session it came from; an allow that keeps the call prints a plain
// allow, an allow that rewrote a command carries the whole input with the command kept in the foreground, a deny carries its reason. A tool of
// the table is filled the way its entry says (the served tool, each served argument, the argument a rewrite replaces, a refusal), and a tool
// the table denies is denied.
test("CopilotCli.EachHookInputBecomesTheCallBeethovenDecides", () =>
  withPlugin({ edit: proveServer, served: ["read_file"] }, async (rig) => {
    const { process } = await calledAs(rig, { served_tools: ["read_file"] });
    await nameSession(rig, process);
    const inputs = fixtureLines("hooks_from_docs.ndjson");
    assert.equal(inputs.length, 7);
    const seen = [];
    for (const input of inputs) seen.push(await rig.throughTheHandler(input));
    const served = (at) => seen[at].served;
    assert.equal(served(0).served_tool, "read_file");
    assert.deepEqual(served(0).args, { path: "notes.txt", from: "3", to: "9" });
    assert.equal(served(0).rewrite_key, "path");
    assert.notEqual(served(0).caller, "");
    assert.equal(served(1).served_tool, "run");
    assert.equal(served(1).args.line, "git status");
    assert.equal(served(1).rewrite_key, "command");
    assert.equal(served(2).served_tool, "create_file");
    assert.deepEqual(served(2).args, { path: "new.txt", text: "hello\n" });
    assert.equal(served(3).served_tool, "replace_text");
    assert.deepEqual(served(3).args, { path: "notes.txt", old: "one", new: "two", all: false });
    assert.equal(served(4).mcp_server, "bvn");
    assert.equal(served(4).vendor_tool, "bvn-read_file");
    assert.equal(served(5).refusal, "serve.no_background", "a command sent to the background was not refused");
    assert.equal(served(6).caller, served(0).caller, "a subagent's call is not served under the call that started it");

    // The tools the table fills, each as its function filled it (the inputs no recording holds are written from the functions).
    const filled = [
      [{ toolName: "view", toolArgs: { path: "notes.txt", view_range: [5, -1] } }, "read_file", { path: "notes.txt", from: "5" }, "path"],
      [{ toolName: "view", toolArgs: { file_path: "notes.txt", view_range: [0, 4] } }, "read_file", { path: "notes.txt", from: "1", to: "4" }, "path"],
      [{ toolName: "powershell", toolArgs: { command: "Get-ChildItem" } }, "run", { line: "Get-ChildItem", cwd: "" }, "command"],
      [{ toolName: "glob", toolArgs: { pattern: "**/*.md", dir: "docs" } }, "list_files", { path: "docs", pattern: "**/*.md" }, "path"],
      [{ toolName: "grep", toolArgs: { pattern: "heron", path: "src", type: "ts", "-i": true } }, "search", { text: "heron", path: "src", glob: "*.ts", regex: true, ignore_case: true }, "path"],
      [{ toolName: "web_fetch", toolArgs: { url: "https://example.com/harbour" } }, "web", { url: "https://example.com/harbour" }, undefined],
    ];
    for (const [input, tool, args, rewriteKey] of filled) {
      const one = await rig.throughTheHandler({ sessionId: "SESSION-1", ...input });
      assert.ok(one.served, `${input.toolName} reached no served call: ${JSON.stringify(one.answer)}`);
      assert.equal(one.served.served_tool, tool, input.toolName);
      assert.deepEqual(one.served.args, args, input.toolName);
      if (rewriteKey !== undefined) assert.equal(one.served.rewrite_key, rewriteKey, input.toolName);
    }
    for (const [input, refusal] of [[{ toolName: "powershell", toolArgs: { command: "npm run dev", detach: true } }, "serve.no_background"],
      [{ toolName: "rg", toolArgs: { pattern: "heron", glob: "*.md", type: "ts", multiline: true } }, "serve.no_multiline"]]) {
      const one = await rig.throughTheHandler({ sessionId: "SESSION-1", ...input });
      assert.equal(one.served?.refusal, refusal, input.toolName);
    }
    // A tool the table denies is denied, and says why in words the host holds.
    const tools = pluginFacts().tools;
    assert.ok(Object.keys(tools).length > 0);
    const tells = new Set(["serve.denied", "serve.no_background", "serve.no_interactive"]);
    for (const [name, entry] of Object.entries(tools)) {
      if (entry.form !== "deny") continue;
      assert.ok(tells.has(entry.tell), `${name} is denied with no known tell`);
      const one = await rig.throughTheHandler({ sessionId: "SESSION-1", toolName: name, toolArgs: {} });
      assert.equal(one.served?.refusal, entry.tell, `${name} is denied with another word than its tell`);
    }
    assert.equal(tools.bash.shell, "posix_sh");
    assert.equal(tools.powershell.shell, "powershell");

    // The decisions as the hook prints them.
    rig.state.verdict = { allow: true };
    const allowed = (await rig.throughTheHandler(inputs[0])).answer;
    assert.equal(allowed.permissionDecision, "allow");
    // The read's entry rewrites its path, so an allow carries the call's own arguments back.
    assert.deepEqual(allowed.modifiedArgs, { path: "notes.txt", view_range: [3, 9] });
    rig.state.verdict = { allow: true, args: { command: "git status", detach: true }, rewrite_key: "command" };
    assert.deepEqual((await rig.throughTheHandler(inputs[1])).answer, { permissionDecision: "allow", modifiedArgs: { command: "git status", description: "Show the working tree", mode: "sync" } });
    rig.state.verdict = { allow: false, reason: "Not in this project.", answer: "" };
    assert.deepEqual((await rig.throughTheHandler(inputs[0])).answer, { permissionDecision: "deny", permissionDecisionReason: "Not in this project." });
  }));

// A stop cancels the call's session and kills nothing, since the one process carries every other agent; a call stopped before the CLI named its
// session is never prompted: the session's answer ends its turn.
test("CopilotCli.AStopCancelsTheSessionAndKillsNothing", async () => {
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig);
    await awaitWritten(rig, process, "session/new", 1);
    const before = process.lines().length;
    rig.engine.stop_turn(await call.asked).catch(() => {});
    await rig.settle();
    assert.equal(process.killed(), false, "a stop kills the process every other agent runs on");
    assert.equal(withMethod(process.lines(), "session/cancel").length, 0, "a stop wrote to a session the CLI has not named");
    assert.equal(process.lines().length, before);
    answerRequest(process, withMethod(process.lines(), "session/new")[0], { sessionId: "SESSION-1" });
    await rig.settle();
    assert.equal(withMethod(process.lines(), "session/prompt").length, 0, "a call stopped before its session was named was prompted");
  });
  await withPlugin({ edit: proveServer }, async (rig) => {
    const { call, process } = await calledAs(rig);
    await nameSession(rig, process);
    await awaitWritten(rig, process, "session/prompt", 1);
    rig.engine.stop_turn(await call.asked).catch(() => {});
    await awaitWritten(rig, process, "session/cancel", 1);
    const cancel = withMethod(process.lines(), "session/cancel")[0];
    assert.equal(cancel.params.sessionId, "SESSION-1");
    assert.equal(process.killed(), false, "a stop kills the process every other agent runs on");
  });
});

// The tasks of a model the CLI's table names: the plugin has no listing, so its facts declare the task its models do for the successor's candidates.
test("CopilotCli.ItsFactsDeclareTheTasksOfItsModels", () =>
  withPlugin({ edit: proveServer }, async () => {
    assert.deepEqual(pluginFacts().listing_tasks, ["text-generation"]);
    assert.equal(pluginFacts().listing_complete, undefined, "a plugin with no listing calls no list complete");
  }));
