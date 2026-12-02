// What the plugin's recordings are: this CLI has none yet. Both fixtures were written by hand from the vendor's documentation (the facts' sources
// say so), so a replay over them would pin our own reading as the vendor's behaviour; their cases read them through the translator
// (cli.test.mjs). The inventory below keeps a recording, when one is made, from being added without an expectation, and a fixture from being added
// without a reason it is not replayed.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The recordings replayed: none. A recording added here has its stored expectation at fixtures/expected/<file>.events.json. */
const RECORDINGS = [];

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** Why a fixture that is not replayed here is not; empty when no reason is known (a fixture the suite does not account for). */
function reasonNotReplayed(file) {
  if (file.endsWith("_from_docs.ndjson")) return "written from the CLI's documentation, not recorded: its cases read it through the translator";
  if (file.endsWith(".txt")) return "a list of arguments no start may carry: read by the plugin's case";
  return "";
}

// Every recording this suite replays has its stored expectation.
test("CliPluginReplayInventory.EveryRecordingHasAnExpectation", () => {
  for (const file of RECORDINGS) assert.ok(existsSync(join(fixtures, "expected", `${file}.events.json`)), `${file} has no stored expectation`);
});

// Every fixture of the plugin is either replayed here or has a reason it is not: a new fixture file must be accounted for.
test("CliPluginReplayInventory.EveryFixtureIsReplayedOrHasAReasonItIsNot", () => {
  for (const entry of readdirSync(fixtures, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    assert.ok(RECORDINGS.includes(entry.name) || reasonNotReplayed(entry.name) !== "", `copilot_cli/${entry.name} is neither replayed nor given a reason it is not`);
  }
});
