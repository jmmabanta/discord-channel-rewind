import { buildRewindSnapshot } from "./registry.js";
import type {
  CustomEmojiAsset,
  MediaItem,
  MediaType,
  MessageReaction,
  RewindMessage,
  RewindReplyReference,
  RewindSnapshot,
} from "./types.js";

export const SAMPLE_REWIND_TOKEN = "sample";
export const SAMPLE_CHANNEL_NAME = "sample-channel";

export function getDefaultSampleRewindYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 1;
}

const SHIPIT_SVG_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#312e81"/><path d="M32 10c9 7 14 17 14 27l-7 4-7-5-7 5-7-4c0-10 5-20 14-27z" fill="#38bdf8"/><circle cx="32" cy="27" r="5" fill="#fef08a"/><path d="M26 44l6 10 6-10H26z" fill="#f97316"/></svg>',
)}`;

const PARTYBLOB_SVG_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f472b6"/><stop offset="50%" stop-color="#a855f7"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs><path d="M14 40c0-14 8-24 19-24 12 0 18 9 18 22 0 10-7 14-19 14-11 0-18-4-18-12z" fill="url(#g)"/><circle cx="26" cy="31" r="3.2" fill="#0f172a"/><circle cx="39" cy="31" r="3.2" fill="#0f172a"/><path d="M27 39c3 4 9 4 12 0" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/><path d="M18 17l5 2-3 4zm27-3l-2 5 5 1z" fill="#fde047"/></svg>',
)}`;

const SAMPLE_CUSTOM_EMOJIS = {
  shipit: {
    id: "900000000000000001",
    name: "shipit",
    animated: false,
    url: SHIPIT_SVG_DATA_URI,
    localPath: SHIPIT_SVG_DATA_URI,
  },
  partyblob: {
    id: "900000000000000002",
    name: "partyblob",
    animated: false,
    url: PARTYBLOB_SVG_DATA_URI,
    localPath: PARTYBLOB_SVG_DATA_URI,
  },
} as const satisfies Record<string, CustomEmojiAsset>;

export function createSampleCustomEmojis(): Record<string, CustomEmojiAsset> {
  return {
    [SAMPLE_CUSTOM_EMOJIS.shipit.id]: { ...SAMPLE_CUSTOM_EMOJIS.shipit },
    [SAMPLE_CUSTOM_EMOJIS.partyblob.id]: { ...SAMPLE_CUSTOM_EMOJIS.partyblob },
  };
}

function makeCustomReaction(
  key: keyof typeof SAMPLE_CUSTOM_EMOJIS,
  count: number,
): MessageReaction {
  const asset = SAMPLE_CUSTOM_EMOJIS[key];
  return {
    emoji: `:${asset.name}:`,
    count,
    emojiId: asset.id,
    animated: asset.animated,
    localIconPath: asset.localPath,
  };
}

interface SampleAuthor {
  id: string;
  name: string;
  avatarUrl: string;
}

const AUTHORS = {
  alex: {
    id: "user-1",
    name: "Alex",
    avatarUrl: "https://picsum.photos/seed/avatar-alex/96/96",
  },
  maya: {
    id: "user-2",
    name: "Maya",
    avatarUrl: "https://picsum.photos/seed/avatar-maya/96/96",
  },
  sam: {
    id: "user-3",
    name: "Sam",
    avatarUrl: "https://picsum.photos/seed/avatar-sam/96/96",
  },
  priya: {
    id: "user-4",
    name: "Priya",
    avatarUrl: "https://picsum.photos/seed/avatar-priya/96/96",
  },
  jordan: {
    id: "user-5",
    name: "Jordan",
    avatarUrl: "https://picsum.photos/seed/avatar-jordan/96/96",
  },
  casey: {
    id: "user-6",
    name: "Casey",
    avatarUrl: "https://picsum.photos/seed/avatar-casey/96/96",
  },
} satisfies Record<string, SampleAuthor>;

interface SampleMessageInput {
  id: string;
  author: SampleAuthor;
  content: string;
  timestamp: string;
  reactions: MessageReaction[];
  mediaType?: MediaType;
  mediaItems?: MediaItem[];
  replyTo?: RewindReplyReference | null;
}

function makeSampleMessage(input: SampleMessageInput): RewindMessage {
  const reactionCount = input.reactions.reduce((sum, r) => sum + r.count, 0);
  return {
    id: input.id,
    authorId: input.author.id,
    authorName: input.author.name,
    authorAvatarUrl: input.author.avatarUrl,
    authorIsBot: false,
    content: input.content,
    timestamp: input.timestamp,
    reactionCount,
    reactions: input.reactions,
    mediaType: input.mediaType ?? "text",
    mediaItems: input.mediaItems ?? [],
    jumpUrl: `https://discord.com/channels/0/0/${input.id}`,
    ...(input.replyTo !== undefined ? { replyTo: input.replyTo } : {}),
  };
}

function makePicsumItem(seed: string, width: number, height: number, filename: string): MediaItem {
  return {
    url: `https://picsum.photos/seed/${seed}/${width}/${height}`,
    contentType: "image/jpeg",
    filename,
    width,
    height,
  };
}

function makeStockVideoItem(mixkitId: string, filename: string): MediaItem {
  return {
    url: `https://assets.mixkit.co/videos/${mixkitId}/${mixkitId}-720.mp4`,
    contentType: "video/mp4",
    filename,
  };
}

const SOUND_VIDEO_URLS = {
  sintel: "https://media.w3.org/2010/05/sintel/trailer.mp4",
  bunny: "https://media.w3.org/2010/05/bunny/trailer.mp4",
  oceans: "https://vjs.zencdn.net/v/oceans.mp4",
} as const;

function makeSoundVideoItem(key: keyof typeof SOUND_VIDEO_URLS, filename: string): MediaItem {
  return {
    url: SOUND_VIDEO_URLS[key],
    contentType: "video/mp4",
    filename,
  };
}

/**
 * Generates a realistic 44-message sample dataset across 6 authors
 * (Alex: 13, Maya: 10, Sam: 7, Priya: 6, Jordan: 5, Casey: 3)
 * covering 12 ranked text messages, 10 ranked picture messages (including 2-, 3-,
 * and 4-photo posts), 10 video messages (including 2- and 3-video posts using Mixkit
 * stock clips and public sample clips with audio tracks), 3 mixed photo+video messages
 * ranked into both Top Pictures and Top Videos, and 9 zero-reaction neighboring messages
 * demonstrating before/after conversation context (including long clamping, media-with-caption,
 * pure media skipping, reply-before suppression, and same-author setup).
 */
export function createSampleMessages(year: number): RewindMessage[] {
  return [
    // --- 12 Text Messages ---
    makeSampleMessage({
      id: "1001",
      author: AUTHORS.alex,
      content:
        "We finally shipped v2.0 on a Friday afternoon and ZERO alerts fired all weekend. Is this real life?",
      timestamp: `${year}-03-14T18:30:00.000Z`,
      reactions: [
        { emoji: "🎉", count: 14 },
        makeCustomReaction("shipit", 12),
        { emoji: "🔥", count: 11 },
        { emoji: "🙏", count: 6 },
      ],
    }),
    makeSampleMessage({
      id: "1002",
      author: AUTHORS.maya,
      content:
        "Hot take: putting a sticky note on your monitor is still the highest-throughput task manager ever invented.",
      timestamp: `${year}-02-09T16:12:00.000Z`,
      reactions: [
        { emoji: "😂", count: 12 },
        { emoji: "💯", count: 9 },
        makeCustomReaction("partyblob", 8),
        { emoji: "👀", count: 4 },
      ],
    }),
    makeSampleMessage({
      id: "1003",
      author: AUTHORS.sam,
      content:
        "Just spent 45 minutes debugging why my local server wasn't updating. I was editing the file in a different repo.",
      timestamp: `${year}-05-19T21:44:00.000Z`,
      reactions: [
        { emoji: "💀", count: 13 },
        { emoji: "😂", count: 8 },
        { emoji: "🫡", count: 3 },
      ],
      replyTo: {
        status: "ok",
        id: "1001",
        authorId: AUTHORS.alex.id,
        authorName: AUTHORS.alex.name,
        authorAvatarUrl: AUTHORS.alex.avatarUrl,
        content:
          "We finally shipped v2.0 on a Friday afternoon and ||ZERO alerts fired|| all weekend. Is this real life?",
        jumpUrl: "https://discord.com/channels/0/0/1001",
      },
    }),
    makeSampleMessage({
      id: "1004",
      author: AUTHORS.priya,
      content:
        "Friendly reminder that drinking water counts as a productivity hack. Go refill your mug!",
      timestamp: `${year}-04-03T15:00:00.000Z`,
      reactions: [
        { emoji: "💧", count: 10 },
        { emoji: "❤️", count: 7 },
        { emoji: "🙌", count: 4 },
      ],
    }),
    makeSampleMessage({
      id: "1005",
      author: AUTHORS.alex,
      content:
        "Anyone else remember when we thought this channel would stay strictly on-topic? Look at us now.",
      timestamp: `${year}-06-28T20:15:00.000Z`,
      reactions: [
        { emoji: "😂", count: 11 },
        makeCustomReaction("shipit", 8),
        { emoji: "🔥", count: 6 },
      ],
    }),
    // Tie-breaker pair: 1006 (earlier) and 1007 (later) both have 20 reactions
    makeSampleMessage({
      id: "1006",
      author: AUTHORS.jordan,
      content:
        "I accidentally replied-all to the entire org with 'sounds good, bringing donuts' and now I owe 40 people donuts.",
      timestamp: `${year}-01-22T14:05:00.000Z`,
      reactions: [
        { emoji: "🍩", count: 11 },
        { emoji: "😭", count: 9 },
      ],
      replyTo: {
        status: "ok",
        id: "1002",
        authorId: AUTHORS.maya.id,
        authorName: AUTHORS.maya.name,
        authorAvatarUrl: AUTHORS.maya.avatarUrl,
        content:
          "Hot take: putting a sticky note on your monitor is still the highest-throughput task manager ever invented.",
        jumpUrl: "https://discord.com/channels/0/0/1002",
      },
    }),
    makeSampleMessage({
      id: "1007",
      author: AUTHORS.maya,
      content: "Board game night this Saturday! Vote with 🍕 for pizza or 🌮 for tacos.",
      timestamp: `${year}-08-11T17:50:00.000Z`,
      reactions: [
        { emoji: "🍕", count: 11 },
        { emoji: "🌮", count: 9 },
      ],
    }),
    makeSampleMessage({
      id: "1008",
      author: AUTHORS.sam,
      content: "Unpopular opinion: light mode is fine if you sit next to a sunny window.",
      timestamp: `${year}-07-04T13:20:00.000Z`,
      reactions: [
        { emoji: "🔦", count: 7 },
        { emoji: "😱", count: 5 },
      ],
      replyTo: {
        status: "deleted",
        id: "999",
      },
    }),
    makeSampleMessage({
      id: "1009",
      author: AUTHORS.alex,
      content:
        "Shoutout to everyone who jumped in to help test the migration script before lunch today.",
      timestamp: `${year}-09-17T19:10:00.000Z`,
      reactions: [
        { emoji: "❤️", count: 6 },
        { emoji: "👏", count: 5 },
      ],
    }),
    makeSampleMessage({
      id: "1010",
      author: AUTHORS.priya,
      content: "Whoever left fresh sourdough in the breakroom is my new favorite human.",
      timestamp: `${year}-10-08T16:40:00.000Z`,
      reactions: [
        { emoji: "🍞", count: 6 },
        { emoji: "😋", count: 4 },
      ],
    }),
    makeSampleMessage({
      id: "1011",
      author: AUTHORS.alex,
      content: "Three-day weekend countdown officially begins now.",
      timestamp: `${year}-11-25T22:00:00.000Z`,
      reactions: [
        { emoji: "🥳", count: 5 },
        { emoji: "🚀", count: 3 },
      ],
    }),
    makeSampleMessage({
      id: "1012",
      author: AUTHORS.casey,
      content: "Happy new year everyone! Wishing you all a great one.",
      timestamp: `${year}-01-01T00:05:00.000Z`,
      reactions: [],
    }),

    // --- 10 Picture Messages (picsum.photos) ---
    makeSampleMessage({
      id: "2001",
      author: AUTHORS.maya,
      content: "Golden hour at the ridge trail — worth every single blister.",
      timestamp: `${year}-07-22T01:15:00.000Z`,
      reactions: [
        { emoji: "😍", count: 15 },
        { emoji: "🌄", count: 9 },
        { emoji: "🔥", count: 8 },
        makeCustomReaction("partyblob", 7),
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-ridge-sunset", 900, 560, "ridge-sunset.jpg")],
    }),
    makeSampleMessage({
      id: "2002",
      author: AUTHORS.alex,
      content: "Finally cleaned up the desk setup and hid all the cables — before and after shots!",
      timestamp: `${year}-02-18T19:45:00.000Z`,
      reactions: [
        { emoji: "✨", count: 12 },
        makeCustomReaction("shipit", 11),
        { emoji: "🔥", count: 10 },
        { emoji: "👏", count: 5 },
      ],
      mediaType: "picture",
      mediaItems: [
        makePicsumItem("rewind-desk-setup", 800, 600, "desk-setup-1.jpg"),
        makePicsumItem("rewind-desk-setup-after", 800, 600, "desk-setup-2.jpg"),
      ],
      replyTo: {
        status: "ok",
        id: "2001",
        authorId: AUTHORS.maya.id,
        authorName: AUTHORS.maya.name,
        authorAvatarUrl: AUTHORS.maya.avatarUrl,
        content: "Golden hour at the ridge trail — worth every single blister.",
        mediaKind: "image",
        thumbnailUrl: "https://picsum.photos/seed/rewind-ridge-sunset/900/560",
        jumpUrl: "https://discord.com/channels/0/0/2001",
      },
    }),
    makeSampleMessage({
      id: "2003",
      author: AUTHORS.sam,
      content: "Saturday morning coffee + foggy harbor view.",
      timestamp: `${year}-04-12T14:30:00.000Z`,
      reactions: [
        { emoji: "☕", count: 11 },
        { emoji: "❤️", count: 8 },
        { emoji: "🌊", count: 5 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-harbor-coffee", 800, 500, "harbor-coffee.jpg")],
    }),
    makeSampleMessage({
      id: "2004",
      author: AUTHORS.priya,
      content: "Attempt #3 at homemade ramen from scratch. Broth, toppings, and final bowl!",
      timestamp: `${year}-05-30T02:10:00.000Z`,
      reactions: [
        { emoji: "🍜", count: 13 },
        { emoji: "🤤", count: 9 },
      ],
      mediaType: "picture",
      mediaItems: [
        makePicsumItem("rewind-homemade-ramen", 800, 600, "homemade-ramen-broth.jpg"),
        makePicsumItem("rewind-ramen-toppings", 800, 600, "homemade-ramen-toppings.jpg"),
        makePicsumItem("rewind-ramen-bowl", 800, 600, "homemade-ramen-bowl.jpg"),
      ],
    }),
    makeSampleMessage({
      id: "2005",
      author: AUTHORS.maya,
      content: "Spotted this surreal reflection right after the afternoon rainstorm.",
      timestamp: `${year}-06-14T22:05:00.000Z`,
      reactions: [
        { emoji: "🤯", count: 10 },
        { emoji: "📸", count: 9 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-rain-reflection", 600, 800, "rain-reflection.jpg")],
    }),
    makeSampleMessage({
      id: "2006",
      author: AUTHORS.alex,
      content: "Team offsite whiteboard gallery after 3 hours of architecture brainstorming.",
      timestamp: `${year}-08-29T20:40:00.000Z`,
      reactions: [
        { emoji: "🧠", count: 9 },
        { emoji: "😂", count: 7 },
      ],
      mediaType: "picture",
      mediaItems: [
        makePicsumItem("rewind-whiteboard-1", 900, 500, "whiteboard-1.jpg"),
        makePicsumItem("rewind-whiteboard-2", 900, 500, "whiteboard-2.jpg"),
        makePicsumItem("rewind-whiteboard-3", 900, 500, "whiteboard-3.jpg"),
        makePicsumItem("rewind-whiteboard-4", 900, 500, "whiteboard-4.jpg"),
      ],
    }),
    makeSampleMessage({
      id: "2007",
      author: AUTHORS.sam,
      content: "First snow of the season outside the window!",
      timestamp: `${year}-11-19T13:15:00.000Z`,
      reactions: [
        { emoji: "❄️", count: 8 },
        { emoji: "⛄", count: 6 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-first-snow", 800, 600, "first-snow.jpg")],
    }),
    makeSampleMessage({
      id: "2008",
      author: AUTHORS.jordan,
      content: "Weekend road trip stop — zero cell service, 10/10 views.",
      timestamp: `${year}-09-04T18:22:00.000Z`,
      reactions: [
        { emoji: "🏕️", count: 7 },
        { emoji: "❤️", count: 5 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-roadtrip-stop", 800, 500, "roadtrip-stop.jpg")],
    }),
    makeSampleMessage({
      id: "2009",
      author: AUTHORS.maya,
      content: "Autumn leaves on the bike path this morning.",
      timestamp: `${year}-10-21T15:08:00.000Z`,
      reactions: [
        { emoji: "🍂", count: 6 },
        { emoji: "🚲", count: 4 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-autumn-path", 800, 550, "autumn-path.jpg")],
    }),
    makeSampleMessage({
      id: "2010",
      author: AUTHORS.alex,
      content: "Late-night city lights from the rooftop terrace.",
      timestamp: `${year}-12-06T04:30:00.000Z`,
      reactions: [
        { emoji: "🌃", count: 5 },
        { emoji: "✨", count: 4 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-city-lights", 900, 560, "city-lights.jpg")],
    }),

    // --- 10 Video Messages (Mixkit stock clips + public sample clips with sound) ---
    makeSampleMessage({
      id: "3001",
      author: AUTHORS.alex,
      content: "Quick demo clip of the coastal waves right before sunset!",
      timestamp: `${year}-10-05T15:00:00.000Z`,
      reactions: [
        { emoji: "🎬", count: 10 },
        makeCustomReaction("shipit", 10),
        { emoji: "🔥", count: 8 },
        { emoji: "👏", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [makeSoundVideoItem("oceans", "coastal-waves.mp4")],
      replyTo: {
        status: "ok",
        id: "2003",
        authorId: AUTHORS.sam.id,
        authorName: AUTHORS.sam.name,
        authorAvatarUrl: AUTHORS.sam.avatarUrl,
        content: "Saturday morning coffee + foggy harbor view.",
        mediaKind: "image",
        thumbnailUrl: "https://picsum.photos/seed/rewind-harbor-coffee/800/500",
        jumpUrl: "https://discord.com/channels/0/0/2003",
      },
    }),
    makeSampleMessage({
      id: "3002",
      author: AUTHORS.maya,
      content: "Two-part timelapse of the clouds and breeze rolling over the valley.",
      timestamp: `${year}-07-11T23:45:00.000Z`,
      reactions: [
        { emoji: "⚡", count: 9 },
        { emoji: "😮", count: 7 },
        makeCustomReaction("partyblob", 6),
      ],
      mediaType: "video",
      mediaItems: [
        makeStockVideoItem("1173", "valley-breeze-1.mp4"),
        makeStockVideoItem("4006", "valley-breeze-2.mp4"),
      ],
    }),
    makeSampleMessage({
      id: "3003",
      author: AUTHORS.sam,
      content: "Three quick clips from our weekend park walk — wait for the last one!",
      timestamp: `${year}-03-27T17:30:00.000Z`,
      reactions: [
        { emoji: "🐶", count: 8 },
        { emoji: "😂", count: 5 },
      ],
      mediaType: "video",
      mediaItems: [
        makeStockVideoItem("4007", "park-walk-1.mp4"),
        makeStockVideoItem("4008", "park-walk-2.mp4"),
        makeStockVideoItem("4010", "park-walk-3.mp4"),
      ],
    }),
    makeSampleMessage({
      id: "3004",
      author: AUTHORS.priya,
      content: "Sourdough oven spring timelapse — finally nailed the hydration ratio!",
      timestamp: `${year}-02-14T16:20:00.000Z`,
      reactions: [
        { emoji: "🍞", count: 7 },
        { emoji: "🤤", count: 5 },
      ],
      mediaType: "video",
      mediaItems: [makeStockVideoItem("4011", "sourdough-timelapse.mp4")],
    }),
    makeSampleMessage({
      id: "3005",
      author: AUTHORS.alex,
      content: "Back-to-back clips from the indie show soundcheck downtown last night.",
      timestamp: `${year}-05-08T03:15:00.000Z`,
      reactions: [
        { emoji: "🎸", count: 6 },
        { emoji: "🔥", count: 5 },
      ],
      mediaType: "video",
      mediaItems: [
        makeSoundVideoItem("sintel", "downtown-soundcheck-1.mp4"),
        makeSoundVideoItem("bunny", "downtown-soundcheck-2.mp4"),
      ],
    }),
    makeSampleMessage({
      id: "3006",
      author: AUTHORS.maya,
      content: "Kayaking under the bridge right as the morning fog started to lift.",
      timestamp: `${year}-06-19T13:50:00.000Z`,
      reactions: [
        { emoji: "🛶", count: 6 },
        { emoji: "🌊", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [makeStockVideoItem("4014", "morning-kayak.mp4")],
    }),
    makeSampleMessage({
      id: "3007",
      author: AUTHORS.alex,
      content: "Mechanical keyboard sound test after lubing all the switches.",
      timestamp: `${year}-08-03T20:10:00.000Z`,
      reactions: [
        { emoji: "⌨️", count: 5 },
        { emoji: "✨", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [makeSoundVideoItem("sintel", "keyboard-soundtest.mp4")],
    }),
    makeSampleMessage({
      id: "3008",
      author: AUTHORS.sam,
      content: "Caught a street musician looping five instruments live in the park.",
      timestamp: `${year}-09-12T22:05:00.000Z`,
      reactions: [
        { emoji: "🎺", count: 5 },
        { emoji: "👏", count: 3 },
      ],
      mediaType: "video",
      mediaItems: [makeStockVideoItem("4016", "park-loop-set.mp4")],
    }),
    makeSampleMessage({
      id: "3009",
      author: AUTHORS.maya,
      content: "First test flight of the mini drone over the soccer field.",
      timestamp: `${year}-11-02T18:40:00.000Z`,
      reactions: [
        { emoji: "🚁", count: 4 },
        { emoji: "😮", count: 3 },
      ],
      mediaType: "video",
      mediaItems: [makeStockVideoItem("4017", "drone-test-flight.mp4")],
    }),
    makeSampleMessage({
      id: "3010",
      author: AUTHORS.alex,
      content: "New Year's Eve fireworks reflected across the lake!",
      timestamp: `${year}-12-31T23:59:00.000Z`,
      reactions: [
        { emoji: "🎆", count: 4 },
        { emoji: "🎉", count: 2 },
      ],
      mediaType: "video",
      mediaItems: [makeStockVideoItem("4018", "lake-fireworks.mp4")],
    }),

    // --- 3 Mixed Photo + Video Messages ---
    makeSampleMessage({
      id: "4001",
      author: AUTHORS.alex,
      content: "Summit weekend photo dump + quick pan video from the overlook!",
      timestamp: `${year}-09-21T18:10:00.000Z`,
      reactions: [
        { emoji: "🏔️", count: 16 },
        { emoji: "🔥", count: 12 },
        makeCustomReaction("shipit", 9),
        { emoji: "😍", count: 7 },
      ],
      mediaType: "video",
      mediaItems: [
        makePicsumItem("rewind-summit-view-1", 900, 600, "summit-view-1.jpg"),
        makePicsumItem("rewind-summit-view-2", 900, 600, "summit-view-2.jpg"),
        makeSoundVideoItem("oceans", "summit-pan.mp4"),
      ],
    }),
    makeSampleMessage({
      id: "4002",
      author: AUTHORS.maya,
      content: "Botanical garden golden hour — snapped a photo and a short clip.",
      timestamp: `${year}-05-11T19:25:00.000Z`,
      reactions: [
        { emoji: "🌻", count: 14 },
        makeCustomReaction("partyblob", 10),
        { emoji: "✨", count: 8 },
        { emoji: "❤️", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [
        makePicsumItem("rewind-garden-bloom", 850, 600, "garden-bloom.jpg"),
        makeStockVideoItem("1173", "garden-breeze.mp4"),
      ],
    }),
    makeSampleMessage({
      id: "4003",
      author: AUTHORS.sam,
      content: "Coastal road trip highlights: one postcard shot and two quick drive clips.",
      timestamp: `${year}-08-16T21:00:00.000Z`,
      reactions: [
        { emoji: "🚗", count: 11 },
        { emoji: "🌊", count: 6 },
        makeCustomReaction("partyblob", 5),
        { emoji: "🙌", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [
        makePicsumItem("rewind-coastal-postcard", 900, 560, "coastal-postcard.jpg"),
        makeSoundVideoItem("bunny", "coastal-drive-1.mp4"),
        makeSoundVideoItem("oceans", "coastal-drive-2.mp4"),
      ],
    }),

    // --- 9 Zero-Reaction Neighboring Messages (showcase conversation context) ---
    // Around 1001 (Alex, Mar 14 18:30): long before message (clamping) + after message
    makeSampleMessage({
      id: "5001",
      author: AUTHORS.jordan,
      content:
        "Wait — did we actually deploy the payment worker and migration script right before signing off for the weekend, or am I reading the release thread completely wrong? Please tell me someone checked the pager duty dashboard before closing their laptop.",
      timestamp: `${year}-03-14T18:28:00.000Z`,
      reactions: [],
    }),
    makeSampleMessage({
      id: "5002",
      author: AUTHORS.maya,
      content: "Do NOT jinx it. Close Slack, close Discord, and enjoy the quiet while it lasts.",
      timestamp: `${year}-03-14T18:31:00.000Z`,
      reactions: [],
    }),
    // Around 1002 (Maya, Feb 09 16:12): media-with-caption before + pure image-only skipped + after text
    makeSampleMessage({
      id: "5003",
      author: AUTHORS.priya,
      content:
        "Just reorganized my entire desk with three new apps and a color-coded kanban board.",
      timestamp: `${year}-02-09T16:08:00.000Z`,
      reactions: [],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-sticky-setup", 800, 600, "sticky-setup.jpg")],
    }),
    makeSampleMessage({
      id: "5004",
      author: AUTHORS.jordan,
      content: "",
      timestamp: `${year}-02-09T16:13:00.000Z`,
      reactions: [],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-monitor-notes", 640, 480, "monitor-notes.jpg")],
    }),
    makeSampleMessage({
      id: "5005",
      author: AUTHORS.casey,
      content: "Honestly the neon yellow ones never crash or ask for a subscription.",
      timestamp: `${year}-02-09T16:15:00.000Z`,
      reactions: [],
    }),
    // Around 1003 (Sam, May 19 21:44, replyTo 1001): before MUST be skipped; after MUST appear
    makeSampleMessage({
      id: "5006",
      author: AUTHORS.priya,
      content: "Did you figure out why the hot reload wasn't picking up your CSS change?",
      timestamp: `${year}-05-19T21:42:00.000Z`,
      reactions: [],
    }),
    makeSampleMessage({
      id: "5007",
      author: AUTHORS.casey,
      content: "We have all been there. The git diff of shame hits different.",
      timestamp: `${year}-05-19T21:46:00.000Z`,
      reactions: [],
    }),
    // Around 1005 (Alex, Jun 28 20:15): same-author before setup + colleague after
    makeSampleMessage({
      id: "5008",
      author: AUTHORS.alex,
      content:
        "Scroll back up to March if you want a laugh — half of this channel is sourdough and desk photos now.",
      timestamp: `${year}-06-28T20:14:00.000Z`,
      reactions: [],
    }),
    makeSampleMessage({
      id: "5009",
      author: AUTHORS.jordan,
      content: "Technically sourdough debugging is still debugging.",
      timestamp: `${year}-06-28T20:20:00.000Z`,
      reactions: [],
    }),
  ];
}

export interface BuildSampleRewindSnapshotOptions {
  year?: number;
  timezone?: string;
}

export function buildSampleRewindSnapshot(
  options: BuildSampleRewindSnapshotOptions = {},
): RewindSnapshot {
  const year = options.year ?? getDefaultSampleRewindYear();
  const timezone = options.timezone ?? "UTC";
  const snapshot = buildRewindSnapshot(createSampleMessages(year), {
    year,
    timezone,
    channelName: SAMPLE_CHANNEL_NAME,
  });
  snapshot.customEmojis = createSampleCustomEmojis();
  return snapshot;
}
