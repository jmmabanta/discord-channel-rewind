import { describe, expect, it } from "vitest";
import { formatDiscordTimestamp, parseDiscordContent } from "./formatting.js";

describe("parseDiscordContent", () => {
  it("resolves user, channel, and role mentions with fallbacks", () => {
    const nodes = parseDiscordContent(
      "Hey <@123456789012345678> check <#223456789012345678> with <@&323456789012345678> and <@999999999999999999>",
      {
        resolvedMentions: {
          users: { "123456789012345678": "Alex" },
          channels: { "223456789012345678": "general" },
          roles: { "323456789012345678": "Mods" },
        },
      },
    );

    expect(nodes).toEqual([
      { type: "text", text: "Hey " },
      { type: "mention", kind: "user", id: "123456789012345678", label: "@Alex" },
      { type: "text", text: " check " },
      { type: "mention", kind: "channel", id: "223456789012345678", label: "#general" },
      { type: "text", text: " with " },
      { type: "mention", kind: "role", id: "323456789012345678", label: "@Mods" },
      { type: "text", text: " and " },
      { type: "mention", kind: "user", id: "999999999999999999", label: "@unknown-user" },
    ]);
  });

  it("parses custom static and animated emojis and attaches assets", () => {
    const asset = {
      id: "111222333444555666",
      name: "party_blob",
      animated: true,
      url: "https://cdn.discordapp.com/emojis/111222333444555666.gif",
      localPath: "./data/rewinds/abc/assets/emojis/111222333444555666.gif",
    };
    const nodes = parseDiscordContent(
      "Let's go <a:party_blob:111222333444555666> <:cool:999888777666555444>",
      {
        customEmojis: { [asset.id]: asset },
      },
    );

    expect(nodes).toEqual([
      { type: "text", text: "Let's go " },
      { type: "custom-emoji", id: asset.id, name: "party_blob", animated: true, asset },
      { type: "text", text: " " },
      { type: "custom-emoji", id: "999888777666555444", name: "cool", animated: false },
    ]);
  });

  it("parses markdown formatting, spoilers, timestamps, and links while leaving code untouched", () => {
    const nodes = parseDiscordContent(
      "**bold _italic_** ~~nope~~ ||secret|| `**not bold**` <t:1700000000:R> https://example.com/a.",
    );

    expect(nodes[0]).toEqual({
      type: "bold",
      children: [
        { type: "text", text: "bold " },
        { type: "italic", children: [{ type: "text", text: "italic" }] },
      ],
    });
    expect(nodes[2]).toEqual({
      type: "strikethrough",
      children: [{ type: "text", text: "nope" }],
    });
    expect(nodes[4]).toEqual({
      type: "spoiler",
      children: [{ type: "text", text: "secret" }],
    });
    expect(nodes[6]).toEqual({ type: "inline-code", code: "**not bold**" });
    expect(nodes[8]).toEqual({ type: "timestamp", unixSeconds: 1700000000, style: "R" });
    expect(nodes[10]).toEqual({
      type: "link",
      url: "https://example.com/a",
      label: "https://example.com/a",
    });
    expect(nodes[11]).toEqual({ type: "text", text: "." });
  });

  it("parses fenced code blocks with optional language", () => {
    const nodes = parseDiscordContent("```ts\nconst x = **1**;\n```");
    expect(nodes).toEqual([{ type: "code-block", language: "ts", code: "const x = **1**;" }]);
  });

  it("parses links nested inside spoilers", () => {
    const nodes = parseDiscordContent("||https://example.com/secret||");
    expect(nodes).toEqual([
      {
        type: "spoiler",
        children: [
          {
            type: "link",
            url: "https://example.com/secret",
            label: "https://example.com/secret",
          },
        ],
      },
    ]);
  });
});

describe("formatDiscordTimestamp", () => {
  it("formats relative and absolute Discord timestamps", () => {
    const nowMs = 1_700_000_000_000;
    expect(formatDiscordTimestamp(1_700_000_000 - 3600, "R", "en-US", nowMs)).toMatch(/1 hour ago/);
    expect(formatDiscordTimestamp(1_700_000_000, "D", "en-US", nowMs)).toMatch(/2023/);
  });
});
