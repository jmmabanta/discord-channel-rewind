import { describe, expect, it } from "vitest";
import {
  buildGenerateRewindCommand,
  canInvokeGenerateRewind,
  ChannelRunLock,
  formatProgressMessage,
} from "./command.js";

describe("bot command helpers", () => {
  it("defines /generate-rewind with channel, year, refresh, include_threads, and private options", () => {
    const json = buildGenerateRewindCommand().toJSON();
    expect(json.name).toBe("generate-rewind");
    const optionNames = (json.options ?? []).map((o) => o.name);
    expect(optionNames).toEqual(["channel", "year", "refresh", "include_threads", "private"]);

    const channelOption = json.options?.[0] as
      { name: string; type: number; required?: boolean; channel_types?: number[] } | undefined;
    expect(channelOption?.name).toBe("channel");
    expect(channelOption?.type).toBe(7);
    expect(channelOption?.required).toBe(false);
    expect(channelOption?.channel_types).toEqual([0]);
  });

  it("enforces open, admin-only, and allowed-role authorization modes", () => {
    expect(
      canInvokeGenerateRewind(
        { isAdmin: false, hasManageChannel: false, roleIds: [] },
        { adminOnly: false, allowedRoleIds: [] },
      ).allowed,
    ).toBe(true);

    expect(
      canInvokeGenerateRewind(
        { isAdmin: false, hasManageChannel: false, roleIds: [] },
        { adminOnly: true, allowedRoleIds: [] },
      ).allowed,
    ).toBe(false);

    expect(
      canInvokeGenerateRewind(
        { isAdmin: false, hasManageChannel: true, roleIds: [] },
        { adminOnly: true, allowedRoleIds: [] },
      ).allowed,
    ).toBe(true);

    expect(
      canInvokeGenerateRewind(
        { isAdmin: false, hasManageChannel: false, roleIds: ["role-2"] },
        { adminOnly: false, allowedRoleIds: ["role-1", "role-2"] },
      ).allowed,
    ).toBe(true);

    expect(
      canInvokeGenerateRewind(
        { isAdmin: false, hasManageChannel: false, roleIds: ["role-9"] },
        { adminOnly: false, allowedRoleIds: ["role-1", "role-2"] },
      ).allowed,
    ).toBe(false);
  });

  it("prevents concurrent runs on the same channel via ChannelRunLock", () => {
    const lock = new ChannelRunLock();
    expect(lock.tryAcquire("ch-1")).toBe(true);
    expect(lock.tryAcquire("ch-1")).toBe(false);
    expect(lock.tryAcquire("ch-2")).toBe(true);
    lock.release("ch-1");
    expect(lock.tryAcquire("ch-1")).toBe(true);
  });

  it("formats progress updates cleanly", () => {
    const msg = formatProgressMessage("general", 2026, {
      phase: "threads",
      fetchedMessages: 12345,
      pages: 124,
      threadsDone: 2,
      threadsTotal: 5,
    });
    expect(msg).toContain("#general");
    expect(msg).toContain("12,345");
    expect(msg).toContain("2/5");
  });
});
