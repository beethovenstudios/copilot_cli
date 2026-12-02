// The version line and the update command of this vendor: what its facts say and what its manifest grants. The vendor names no update command
// (none is on record), so it offers no update anywhere.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { manifest, pluginDir } from "./cli_server.mjs";
import { pluginFacts, runVendor, withPlugin } from "./rig.mjs";

/** This vendor's program as its plugin describes it: the line its version command printed on the recording machine, as the facts' binary sentence quotes it. */
const VENDOR = { version_line: "GitHub Copilot CLI 1.0.114", version: "1.0.114", installer: true };

const sourceSentence = (facts, name) => (typeof facts.sources?.[name] === "string" ? facts.sources[name] : "");

// The line the version command printed on the recording machine reads, by the plugin's own version reader, to the recorded version.
test("CopilotUpdate.TheRecordedVersionLineReadsToItsVersion", () =>
  withPlugin({}, async ({ engine }) => {
    const read = await runVendor(engine, `globalThis.bvnCase = JSON.stringify(v.cliVersion({ stdout: ${JSON.stringify(`${VENDOR.version_line}\n`)} }));`);
    assert.equal(read.version, VENDOR.version);
  }));

// The facts name the version command and the recorded version, each with its source sentence.
test("CopilotUpdate.TheFactsNameTheVersionCommandAndTheRecordedVersion", () => {
  const facts = pluginFacts();
  assert.deepEqual(facts.version_args, ["--version"]);
  assert.equal(facts.recorded_version, VENDOR.version);
  assert.notEqual(sourceSentence(facts, "version_args"), "", "no source for version_args");
  assert.notEqual(sourceSentence(facts, "recorded_version"), "", "no source for recorded_version");
});

// A vendor that names no update command offers no update anywhere.
test("CopilotUpdate.TheUpdateCommandIsExactlyTheVendorsEntry", () => {
  assert.ok(!("update_args" in pluginFacts()), "copilot_cli names an update command it has not recorded");
});

// An automatic update is on exactly where a recording allows it: the vendor has none, so it is never on.
test("CopilotUpdate.AnAutomaticUpdateIsOnExactlyWhereARecordingAllowsIt", () => {
  const recorded = existsSync(join(pluginDir, "tests", "fixtures", "update_current.txt"));
  assert.equal(pluginFacts().update_auto === true, recorded);
});

// The manifest grants the dialog capability, and the installer where the vendor needs it.
test("CopilotUpdate.TheManifestGrantsTheDialogAndWhereNeededTheInstaller", () => {
  const capabilities = manifest().capabilities;
  assert.ok("dialog" in capabilities, "not granted the dialog capability");
  assert.equal("installer" in capabilities, VENDOR.installer);
});

// A vendor with no check of its own names none.
test("CopilotUpdate.TheVendorNamesNoCheckOfItsOwn", () => {
  assert.ok(!("update_check_args" in pluginFacts()));
});
