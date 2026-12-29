import { expect, it } from "vitest";
import { embedOf } from "../src/lib/embeds";

/** The same as Android's ArticleBlocksTest. */
it("playlists and unlisted videos keep what they need to play", () => {
  const live = embedOf("https://www.youtube.com/embed/live_stream?channel=UC12_ab-cdefgh");
  expect(live.url).toBe("https://www.youtube.com/channel/UC12_ab-cdefgh/live");
  expect(live.player).toBe("https://www.youtube-nocookie.com/embed/live_stream?channel=UC12_ab-cdefgh&rel=0&playsinline=1");
  expect(live.thumbnailUrl).toBeNull();
  const list = embedOf("https://www.youtube.com/embed/videoseries?list=PL12_ab-c");
  expect(list.url).toBe("https://www.youtube.com/playlist?list=PL12_ab-c");
  expect(list.player).toBe("https://www.youtube-nocookie.com/embed/videoseries?list=PL12_ab-c&rel=0&playsinline=1");
  expect(embedOf("https://player.vimeo.com/video/12345?h=abcdef12&dnt=1").player).toBe("https://player.vimeo.com/video/12345?h=abcdef12");
  expect(embedOf("https://vimeo.com/12345/abcdef12").url).toBe("https://vimeo.com/12345/abcdef12");
  expect(embedOf("https://vimeo.com/12345").player).toBe("https://player.vimeo.com/video/12345");
});

it("starts no player by itself, whatever the site asks for", () => {
  expect(embedOf("https://w.soundcloud.com/player/?url=x&auto_play=true&color=y").player).toBe("https://w.soundcloud.com/player/?url=x&color=y");
  expect(embedOf("https://bandcamp.com/EmbeddedPlayer/album=1/autoplay=true/size=large/").player).toBe("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/");
  expect(embedOf("https://embed.music.apple.com/us/album/x/1?autoplay=true").player).toBe("https://embed.music.apple.com/us/album/x/1");
});
