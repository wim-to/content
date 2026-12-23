import { expect, it } from "vitest";
import { embedOf } from "../src/lib/embeds";

/** The same as Android's ArticleBlocksTest. */
it("playlists and unlisted videos keep what they need to play", () => {
  const list = embedOf("https://www.youtube.com/embed/videoseries?list=PL12_ab-c");
  expect(list.url).toBe("https://www.youtube.com/playlist?list=PL12_ab-c");
  expect(list.player).toBe("https://www.youtube-nocookie.com/embed/videoseries?list=PL12_ab-c&rel=0&playsinline=1");
  expect(embedOf("https://player.vimeo.com/video/12345?h=abcdef12&dnt=1").player).toBe("https://player.vimeo.com/video/12345?h=abcdef12");
  expect(embedOf("https://vimeo.com/12345/abcdef12").url).toBe("https://vimeo.com/12345/abcdef12");
  expect(embedOf("https://vimeo.com/12345").player).toBe("https://player.vimeo.com/video/12345");
});
