import { describe, expect, it } from "vitest";
import { parseVimeoMessage, resolveExternalVideoEmbed } from "./externalVideoEmbed.js";

describe("resolveExternalVideoEmbed", () => {
  it("resolves YouTube watch, youtu.be, shorts, live, embed, timestamps, and mute option", () => {
    expect(resolveExternalVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      provider: "YouTube",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
      aspect: "16:9",
      fallbackThumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      autoPlaySupported: true,
      playerKind: "youtube",
      supportsPlaybackSync: true,
      videoId: "dQw4w9WgXcQ",
      startSeconds: undefined,
    });

    expect(
      resolveExternalVideoEmbed("https://youtu.be/dQw4w9WgXcQ?t=1m30s", { muted: true }),
    ).toEqual({
      provider: "YouTube",
      embedUrl:
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&mute=1&start=90",
      aspect: "16:9",
      fallbackThumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      autoPlaySupported: true,
      playerKind: "youtube",
      supportsPlaybackSync: true,
      videoId: "dQw4w9WgXcQ",
      startSeconds: 90,
    });

    expect(
      resolveExternalVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s"),
    )?.toMatchObject({
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=3723",
      startSeconds: 3723,
    });

    expect(
      resolveExternalVideoEmbed("https://www.youtube.com/embed/dQw4w9WgXcQ?start=45"),
    )?.toMatchObject({
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=45",
      startSeconds: 45,
    });

    expect(resolveExternalVideoEmbed("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toMatchObject({
      provider: "YouTube",
      aspect: "9:16",
      playerKind: "youtube",
      supportsPlaybackSync: true,
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
    });

    expect(resolveExternalVideoEmbed("https://www.youtube.com/live/dQw4w9WgXcQ")).toMatchObject({
      provider: "YouTube",
      aspect: "16:9",
      playerKind: "youtube",
    });

    expect(
      resolveExternalVideoEmbed("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"),
    ).toMatchObject({
      provider: "YouTube",
      embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
    });
  });

  it("resolves Twitch clips, VODs, and live channels with parent hostname and mute", () => {
    expect(
      resolveExternalVideoEmbed("https://clips.twitch.tv/FunClipSlug-123", {
        parentHostname: "rewind.example.com",
        muted: true,
      }),
    ).toEqual({
      provider: "Twitch",
      embedUrl:
        "https://clips.twitch.tv/embed?clip=FunClipSlug-123&parent=rewind.example.com&autoplay=true&muted=true",
      aspect: "16:9",
      autoPlaySupported: true,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    });

    expect(
      resolveExternalVideoEmbed(
        "https://www.twitch.tv/streamer/clip/AnotherClip_99",
        "rewind.example.com",
      ),
    ).toMatchObject({
      provider: "Twitch",
      playerKind: "iframe",
      supportsPlaybackSync: false,
      embedUrl:
        "https://clips.twitch.tv/embed?clip=AnotherClip_99&parent=rewind.example.com&autoplay=true",
    });

    expect(
      resolveExternalVideoEmbed("https://www.twitch.tv/videos/123456789?t=01h02m03s", "localhost"),
    ).toEqual({
      provider: "Twitch",
      embedUrl:
        "https://player.twitch.tv/?video=123456789&parent=localhost&autoplay=true&time=01h02m03s",
      aspect: "16:9",
      autoPlaySupported: true,
      playerKind: "twitch-vod",
      supportsPlaybackSync: true,
      videoId: "123456789",
      timeParam: "01h02m03s",
      parentHostname: "localhost",
    });

    expect(resolveExternalVideoEmbed("https://www.twitch.tv/shroud", "localhost")).toMatchObject({
      provider: "Twitch",
      playerKind: "iframe",
      supportsPlaybackSync: false,
      embedUrl: "https://player.twitch.tv/?channel=shroud&parent=localhost&autoplay=true",
    });

    expect(
      resolveExternalVideoEmbed("https://www.twitch.tv/directory", "localhost"),
    ).toBeUndefined();
  });

  it("resolves Twitter, X, and proxy hosts to Tweet embed URLs", () => {
    const urls = [
      "https://twitter.com/jack/status/20",
      "https://x.com/jack/status/20",
      "https://fxtwitter.com/jack/status/20",
      "https://vxtwitter.com/jack/status/20",
      "https://fixupx.com/jack/status/20",
      "https://x.com/i/web/status/20",
    ];

    for (const url of urls) {
      expect(resolveExternalVideoEmbed(url)).toEqual({
        provider: "X / Twitter",
        embedUrl: "https://platform.twitter.com/embed/Tweet.html?id=20&theme=dark&dnt=true",
        aspect: "tweet",
        autoPlaySupported: false,
        playerKind: "twitter",
        supportsPlaybackSync: false,
        videoId: "20",
      });
    }
  });

  it("resolves TikTok video URLs and ignores shortlinks", () => {
    expect(
      resolveExternalVideoEmbed("https://www.tiktok.com/@creator/video/7123456789012345678"),
    ).toEqual({
      provider: "TikTok",
      embedUrl: "https://www.tiktok.com/embed/v2/7123456789012345678",
      aspect: "9:16",
      autoPlaySupported: false,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    });

    expect(
      resolveExternalVideoEmbed("https://www.tiktok.com/embed/v2/7123456789012345678"),
    ).toMatchObject({
      provider: "TikTok",
      embedUrl: "https://www.tiktok.com/embed/v2/7123456789012345678",
    });

    expect(resolveExternalVideoEmbed("https://vm.tiktok.com/ZM8abc123/")).toBeUndefined();
  });

  it("resolves Vimeo, Streamable, Instagram, and Reddit URLs", () => {
    expect(resolveExternalVideoEmbed("https://vimeo.com/123456789")).toEqual({
      provider: "Vimeo",
      embedUrl: "https://player.vimeo.com/video/123456789?autoplay=1&api=1&playsinline=1",
      aspect: "16:9",
      autoPlaySupported: true,
      playerKind: "vimeo",
      supportsPlaybackSync: true,
      videoId: "123456789",
    });

    expect(
      resolveExternalVideoEmbed("https://vimeo.com/123456789/abcdef1234", { muted: true }),
    ).toMatchObject({
      embedUrl:
        "https://player.vimeo.com/video/123456789?autoplay=1&api=1&playsinline=1&muted=1&h=abcdef1234",
      supportsPlaybackSync: true,
    });

    expect(resolveExternalVideoEmbed("https://player.vimeo.com/video/123456789")).toMatchObject({
      embedUrl: "https://player.vimeo.com/video/123456789?autoplay=1&api=1&playsinline=1",
    });

    expect(resolveExternalVideoEmbed("https://streamable.com/abc123", { muted: true })).toEqual({
      provider: "Streamable",
      embedUrl: "https://streamable.com/e/abc123?autoplay=1&muted=1",
      aspect: "16:9",
      autoPlaySupported: true,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    });

    expect(resolveExternalVideoEmbed("https://streamable.com/e/abc123")).toMatchObject({
      embedUrl: "https://streamable.com/e/abc123?autoplay=1",
    });

    expect(resolveExternalVideoEmbed("https://www.instagram.com/reel/Cx123_abc/")).toEqual({
      provider: "Instagram",
      embedUrl: "https://www.instagram.com/reel/Cx123_abc/embed/",
      aspect: "4:5",
      autoPlaySupported: false,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    });

    expect(resolveExternalVideoEmbed("https://www.instagram.com/reels/Cx123_abc/")).toMatchObject({
      embedUrl: "https://www.instagram.com/reel/Cx123_abc/embed/",
    });

    expect(resolveExternalVideoEmbed("https://www.instagram.com/p/Cx123_abc/")).toMatchObject({
      embedUrl: "https://www.instagram.com/p/Cx123_abc/embed/",
    });

    expect(
      resolveExternalVideoEmbed("https://www.reddit.com/r/gaming/comments/1abcde/cool_clip/"),
    ).toEqual({
      provider: "Reddit",
      embedUrl: "https://embed.reddit.com/r/gaming/comments/1abcde/?embed=true&theme=dark",
      aspect: "4:5",
      autoPlaySupported: false,
      playerKind: "iframe",
      supportsPlaybackSync: false,
    });

    expect(
      resolveExternalVideoEmbed("https://vxreddit.com/r/gaming/comments/1abcde/cool_clip/"),
    ).toMatchObject({
      provider: "Reddit",
      embedUrl: "https://embed.reddit.com/r/gaming/comments/1abcde/?embed=true&theme=dark",
    });
  });

  it("rejects non-HTTP URLs, invalid URLs, and unknown hosts", () => {
    expect(resolveExternalVideoEmbed(undefined)).toBeUndefined();
    expect(resolveExternalVideoEmbed("not a url")).toBeUndefined();
    expect(resolveExternalVideoEmbed("javascript:alert(1)")).toBeUndefined();
    expect(resolveExternalVideoEmbed("https://example.com/watch?v=dQw4w9WgXcQ")).toBeUndefined();
  });
});

describe("parseVimeoMessage", () => {
  it("parses JSON string and object payloads from Vimeo postMessage events", () => {
    expect(
      parseVimeoMessage(
        JSON.stringify({
          event: "timeupdate",
          data: { seconds: 15, duration: 60, percent: 0.25 },
        }),
      ),
    ).toEqual({
      event: "timeupdate",
      seconds: 15,
      duration: 60,
      percent: 0.25,
    });

    expect(parseVimeoMessage({ event: "ended" })).toEqual({ event: "ended" });
    expect(parseVimeoMessage("not-json")).toBeNull();
    expect(parseVimeoMessage({})).toBeNull();
    expect(parseVimeoMessage(null)).toBeNull();
  });
});
