// Copilot's files on its route: it declares nothing (no subscription on the machine that recorded the others, so no recording shows its form), so its route
// names no class and its files go drawn, even when its agent says at initialize that it takes images, audio and embedded context.
// SPDX-License-Identifier: Apache-2.0

import { test } from "node:test";
import assert from "node:assert/strict";

import { proveServer, withPlugin } from "./rig.mjs";
import { facts as pluginFacts } from "./cli_server.mjs";

const FALLBACK = "look\n\n[drawn text of shot.png]";

/** Runs @p body as a module of an engine that has the library loaded (imports `acp`; `block` is the plugin's acp block, `declared` its
 *  route-level classes, `start()` a state whose agent said it takes everything); answers what it leaves in globalThis.bvnCase. */
async function inWorld(engine, body) {
  const facts = pluginFacts();
  const answer = await engine.script(`import * as acp from "plugin:cli_host/lib/acp.js";
const block = ${JSON.stringify(facts.acp)};
const declared = ${JSON.stringify(Array.isArray(facts.attachments) ? facts.attachments : [])};
const files = [
  { id: "17-1", name: "shot.png", class: "image", mime: "image/png", size: 412, digest: "3f2a91c0aaaa1111", path: "/ram/sessions/attachments/17/attachment-1.png", drawn_segment: "attachment:3f2a91c0aaaa:0" },
  { id: "17-2", name: "other.png", class: "image", mime: "image/png", size: 99, digest: "77e1b0c2bbbb2222", path: "/ram/sessions/attachments/17/attachment-2.png", drawn_segment: "" },
];
const start = () => acp.readMessage({ sessions: { S1: { call: "c1", model: "m1" } }, pending: {} },
  { tag: "initialize", result: { agentCapabilities: { promptCapabilities: { image: true, audio: true, embeddedContext: true } } } }, {}, block, {}).state;
${body}`);
  assert.equal(answer.error, undefined, answer.error);
  return answer.value;
}

// Its routes name no class, no size and no audio format.
test("CopilotAttachments.ItsRoutesDeclareNoAttachments", () =>
  withPlugin({ edit: proveServer }, async (rig) => {
    const routes = await rig.routes();
    assert.ok(routes.length > 0, "the plugin brings no route");
    for (const route of routes) {
      assert.deepEqual(route.attachments, [], `${route.key} declares ${JSON.stringify(route.attachments)}`);
      assert.equal(route.attachment_max_mb, 0);
      assert.deepEqual(route.audio_formats, []);
    }
  }));

// Whatever the agent says it takes, a route that declares nothing sends no block: each file is drawn when it has drawn text and none when it has not,
// and the prompt is the words alone.
test("CopilotAttachments.AnImageIsDrawnEvenWhenTheAgentSaysItTakesImages", () =>
  withPlugin({ edit: proveServer }, async ({ engine }) => {
    const said = await inWorld(engine, `const made = acp.attachmentBlocks(start(), files, declared);
const sent = acp.sendMessage(start(), "c1", "look", "", block, { head: "", files, declared, fallback_words: ${JSON.stringify(FALLBACK)} });
globalThis.bvnCase = JSON.stringify({ made, prompt: sent.rpc[0].params.prompt });`);
    assert.deepEqual(said.made.blocks, []);
    assert.deepEqual(said.made.uses, [{ id: "17-1", used: "drawn" }, { id: "17-2", used: "none" }]);
    assert.deepEqual(said.prompt, [{ type: "text", text: "look" }]);
  }));
