import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  TempVoiceStore,
  buildTempVoiceControlsPayload,
  formatTempVoiceName,
} from "../src/temp-voice-logic.js";

describe("Companion Temp Voice Logic", () => {
  it("formats temp voice channel names and enforces Discord's 100-char cap", () => {
    assert.equal(formatTempVoiceName("🔊 {username}'s VC", "Matthew"), "🔊 Matthew's VC");
    assert.equal(formatTempVoiceName("   ", ""), "Member's VC");
    assert.equal(formatTempVoiceName("🔊 {username}", "a".repeat(120)).length, 100);
  });

  it("builds the 4 stateless control buttons matching Worker custom_ids", () => {
    const open = buildTempVoiceControlsPayload("123456789012345678", false, 0);
    assert.deepEqual(
      open.components[0].components.map((b) => b.custom_id),
      [
        "tvc:lock:123456789012345678",
        "tvc:rename:123456789012345678",
        "tvc:limit:123456789012345678",
        "tvc:kick:123456789012345678",
      ],
    );
    assert.equal(open.components[0].components[0].label, "Lock");

    const locked = buildTempVoiceControlsPayload("123456789012345678", true, 5);
    assert.equal(locked.components[0].components[0].label, "Unlock");
    assert.match(locked.embeds[0].description, /Locked/);
    assert.match(locked.embeds[0].description, /Limit: \*\*5\*\*/);
  });

  it("persists and cleans up tracked channel IDs in TempVoiceStore", () => {
    const tmpFile = path.join(os.tmpdir(), `tvc-test-${Date.now()}.json`);
    try {
      const store1 = new TempVoiceStore(tmpFile);
      store1.add("111111111111111111");
      store1.add("222222222222222222");
      assert.equal(store1.has("111111111111111111"), true);

      // Reload from disk simulates VM restart
      const store2 = new TempVoiceStore(tmpFile);
      assert.deepEqual(store2.list().sort(), [
        "111111111111111111",
        "222222222222222222",
      ]);
      store2.delete("111111111111111111");

      const store3 = new TempVoiceStore(tmpFile);
      assert.deepEqual(store3.list(), ["222222222222222222"]);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });
});
