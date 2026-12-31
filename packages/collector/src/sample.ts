import type { MediaItem, MediaType, MessageReaction, RewindMessage } from "@rewind/core";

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

/**
 * Generates a realistic 32-message sample dataset across 6 authors
 * (Alex: 11, Maya: 8, Sam: 6, Priya: 4, Jordan: 2, Casey: 1)
 * covering 12 text messages, 10 picsum.photos pictures, and 10 video clips.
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
        { emoji: "🔥", count: 6 },
      ],
    }),
    // Tie-breaker pair: 1006 (earlier) and 1007 (later) both have 15 reactions
    makeSampleMessage({
      id: "1006",
      author: AUTHORS.jordan,
      content:
        "I accidentally replied-all to the entire org with 'sounds good, bringing donuts' and now I owe 40 people donuts.",
      timestamp: `${year}-01-22T14:05:00.000Z`,
      reactions: [
        { emoji: "🍩", count: 9 },
        { emoji: "😭", count: 6 },
      ],
    }),
    makeSampleMessage({
      id: "1007",
      author: AUTHORS.maya,
      content: "Board game night this Saturday! Vote with 🍕 for pizza or 🌮 for tacos.",
      timestamp: `${year}-08-11T17:50:00.000Z`,
      reactions: [
        { emoji: "🍕", count: 8 },
        { emoji: "🌮", count: 7 },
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
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-ridge-sunset", 900, 560, "ridge-sunset.jpg")],
    }),
    makeSampleMessage({
      id: "2002",
      author: AUTHORS.alex,
      content: "Finally cleaned up the desk setup and hid all the cables behind the monitor.",
      timestamp: `${year}-02-18T19:45:00.000Z`,
      reactions: [
        { emoji: "✨", count: 12 },
        { emoji: "🔥", count: 10 },
        { emoji: "👏", count: 5 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-desk-setup", 800, 600, "desk-setup.jpg")],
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
      content: "Attempt #3 at homemade ramen from scratch. Broth simmered for 10 hours!",
      timestamp: `${year}-05-30T02:10:00.000Z`,
      reactions: [
        { emoji: "🍜", count: 13 },
        { emoji: "🤤", count: 9 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-homemade-ramen", 800, 600, "homemade-ramen.jpg")],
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
      content: "Team offsite whiteboard after 3 hours of architecture brainstorming.",
      timestamp: `${year}-08-29T20:40:00.000Z`,
      reactions: [
        { emoji: "🧠", count: 9 },
        { emoji: "😂", count: 7 },
      ],
      mediaType: "picture",
      mediaItems: [makePicsumItem("rewind-whiteboard-chaos", 900, 500, "whiteboard-chaos.jpg")],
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

    // --- 10 Video Messages ---
    makeSampleMessage({
      id: "3001",
      author: AUTHORS.alex,
      content: "Quick 30-second demo of the new slideshow transitions in action!",
      timestamp: `${year}-10-05T15:00:00.000Z`,
      reactions: [
        { emoji: "🎬", count: 10 },
        { emoji: "🔥", count: 8 },
        { emoji: "👏", count: 4 },
      ],
      mediaType: "video",
      mediaItems: [
        {
          url: "https://example.invalid/launch-demo.mp4",
          contentType: "video/mp4",
          filename: "launch-demo.mp4",
        },
      ],
    }),
    makeSampleMessage({
      id: "3002",
      author: AUTHORS.maya,
      content: "Timelapse of the thunderstorm rolling over the bay.",
      timestamp: `${year}-07-11T23:45:00.000Z`,
      reactions: [
        { emoji: "⚡", count: 9 },
        { emoji: "😮", count: 7 },
      ],
      mediaType: "video",
      mediaItems: [
        {
          url: "https://example.invalid/storm-timelapse.mp4",
          contentType: "video/mp4",
          filename: "storm-timelapse.mp4",
        },
      ],
    }),
    makeSampleMessage({
      id: "3003",
      author: AUTHORS.sam,
      content: "My dog figuring out how to open the treat cabinet on camera.",
      timestamp: `${year}-03-27T17:30:00.000Z`,
      reactions: [
        { emoji: "🐶", count: 8 },
        { emoji: "😂", count: 5 },
      ],
      mediaType: "video",
      mediaItems: [
        {
          url: "https://example.invalid/treat-heist.mp4",
          contentType: "video/mp4",
          filename: "treat-heist.mp4",
        },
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
      mediaItems: [
        {
          url: "https://example.invalid/sourdough-timelapse.mp4",
          contentType: "video/mp4",
          filename: "sourdough-timelapse.mp4",
        },
      ],
    }),
    makeSampleMessage({
      id: "3005",
      author: AUTHORS.alex,
      content: "Live soundcheck clip from the indie show downtown last night.",
      timestamp: `${year}-05-08T03:15:00.000Z`,
      reactions: [
        { emoji: "🎸", count: 6 },
        { emoji: "🔥", count: 5 },
      ],
      mediaType: "video",
      mediaItems: [
        {
          url: "https://example.invalid/downtown-soundcheck.mp4",
          contentType: "video/mp4",
          filename: "downtown-soundcheck.mp4",
        },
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
      mediaItems: [
        {
          url: "https://example.invalid/morning-kayak.mp4",
          contentType: "video/mp4",
          filename: "morning-kayak.mp4",
        },
      ],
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
      mediaItems: [
        {
          url: "https://example.invalid/keyboard-soundtest.mp4",
          contentType: "video/mp4",
          filename: "keyboard-soundtest.mp4",
        },
      ],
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
      mediaItems: [
        {
          url: "https://example.invalid/park-loop-set.mp4",
          contentType: "video/mp4",
          filename: "park-loop-set.mp4",
        },
      ],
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
      mediaItems: [
        {
          url: "https://example.invalid/drone-test-flight.mp4",
          contentType: "video/mp4",
          filename: "drone-test-flight.mp4",
        },
      ],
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
      mediaItems: [
        {
          url: "https://example.invalid/lake-fireworks.mp4",
          contentType: "video/mp4",
          filename: "lake-fireworks.mp4",
        },
      ],
    }),
  ];
}
