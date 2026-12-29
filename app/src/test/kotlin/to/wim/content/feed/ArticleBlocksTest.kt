package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ArticleBlocksTest {
    private val base = "https://example.com/posts/1"

    @Test
    fun `splits text, pictures with captions and embeds in order`() {
        val blocks =
            ArticleBlocks.split(
                """
                <p>Intro</p>
                <figure><img src="/a.jpg" alt="A"><figcaption>The <b>caption</b></figcaption></figure>
                <p>Middle <img src="b.png"> text</p>
                <iframe src="https://www.youtube-nocookie.com/embed/abc123XYZ_-" allowfullscreen></iframe>
                <p>End</p>
                """.trimIndent(),
                base,
            )
        assertEquals(
            listOf(
                ArticleBlock.Text::class,
                ArticleBlock.Image::class,
                ArticleBlock.Text::class,
                ArticleBlock.Image::class,
                ArticleBlock.Text::class,
                ArticleBlock.Embed::class,
                ArticleBlock.Text::class,
            ),
            blocks.map { it::class },
        )
        assertEquals(ArticleBlock.Image("https://example.com/a.jpg", "The caption", "A"), blocks[1])
        assertEquals(ArticleBlock.Image("https://example.com/posts/b.png", null), blocks[3])
        assertEquals(
            ArticleBlock.Embed(
                EmbedKind.YouTube,
                "https://www.youtube.com/watch?v=abc123XYZ_-",
                "https://i.ytimg.com/vi/abc123XYZ_-/hqdefault.jpg",
                player = "https://www.youtube-nocookie.com/embed/abc123XYZ_-?rel=0&playsinline=1",
            ),
            blocks[5],
        )
    }

    @Test
    fun `a caption written twice in a row shows once`() {
        val blocks = ArticleBlocks.split("<p>The bell. Credit: A. Photographer</p><p>The bell.  Credit: A. Photographer</p><p>Text</p>", base)
        assertEquals(listOf(ArticleBlock.Text("The bell. Credit: A. Photographer"), ArticleBlock.Text("Text")), blocks)
    }

    @Test
    fun `recognises Vimeo, plain videos and other embeds`() {
        assertEquals(EmbedKind.Vimeo, ArticleBlocks.embedFor("https://player.vimeo.com/video/76979871", base)?.kind)
        assertEquals("https://vimeo.com/76979871", ArticleBlocks.embedFor("https://player.vimeo.com/video/76979871", base)?.url)
        assertEquals("https://player.vimeo.com/video/76979871", ArticleBlocks.embedFor("https://player.vimeo.com/video/76979871", base)?.player)
        val other = ArticleBlocks.embedFor("http://maps.example.com/embed?x=1", base)!!
        // Unknown iframes never play inside: their card opens them (upgraded to https).
        assertEquals(ArticleBlock.Embed(EmbedKind.Other, "https://maps.example.com/embed?x=1", null), other)
        assertNull(ArticleBlocks.embedFor("javascript:alert(1)", base))
        val video = ArticleBlocks.split("<video poster=\"p.jpg\"><source src=\"v.mp4\"></video>", base).single()
        assertEquals(ArticleBlock.Embed(EmbedKind.Video, "https://example.com/posts/v.mp4", "https://example.com/posts/p.jpg", player = "https://example.com/posts/v.mp4"), video)
    }

    @Test
    fun `knows the major players, with the page to open and the player to load`() {
        fun embed(src: String) = ArticleBlocks.embedFor(src, base)!!
        val track = embed("//open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?utm_source=generator")
        assertEquals(EmbedKind.Spotify, track.kind)
        assertEquals("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", track.url)
        assertEquals("https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC", track.player)
        // Always the full player: the compact one is cramped.
        assertEquals(EmbedSize.fixed(352), track.size)
        assertEquals(EmbedSize.fixed(352), embed("https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M").size)
        assertEquals("https://open.spotify.com/episode/abc", embed("https://open.spotify.com/embed-podcast/episode/abc").url)

        val cloud = embed("https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/artist/song&color=%23ff5500")
        assertEquals(EmbedKind.SoundCloud, cloud.kind)
        assertEquals("https://soundcloud.com/artist/song", cloud.url)
        assertEquals("https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/artist/song&color=%23ff5500", cloud.player)
        // Nothing starts by itself, whatever the site asks for.
        assertEquals("https://w.soundcloud.com/player/?url=x&color=y", embed("https://w.soundcloud.com/player/?url=x&auto_play=true&color=y").player)
        assertEquals("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/", embed("https://bandcamp.com/EmbeddedPlayer/album=1/autoplay=true/size=large/").player)
        assertEquals(EmbedSize.fixed(166), cloud.size)

        val daily = embed("https://www.dailymotion.com/embed/video/x8abc12")
        assertEquals(EmbedKind.Dailymotion, daily.kind)
        assertEquals("https://www.dailymotion.com/video/x8abc12", daily.url)
        assertEquals("https://www.dailymotion.com/embed/video/x8abc12", daily.player)
        assertEquals("https://www.dailymotion.com/video/x8abc12", embed("https://geo.dailymotion.com/player.html?video=x8abc12").url)

        val song = embed("https://embed.music.apple.com/be/album/name/123?i=456")
        assertEquals(EmbedKind.AppleMusic, song.kind)
        assertEquals("https://music.apple.com/be/album/name/123?i=456", song.url)
        assertEquals(EmbedSize.fixed(175), song.size)
        assertEquals(EmbedSize.fixed(450), embed("https://embed.music.apple.com/be/album/name/123").size)
        assertEquals(EmbedKind.ApplePodcasts, embed("https://embed.podcasts.apple.com/us/podcast/show/id1").kind)

        assertEquals(EmbedKind.Bandcamp, embed("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/").kind)
        val tikTok = embed("https://www.tiktok.com/embed/v2/7212345678901234567")
        assertEquals("https://www.tiktok.com/player/v1/7212345678901234567", tikTok.player)
        assertEquals(EmbedSize.VERTICAL, tikTok.size)
        assertEquals(EmbedKind.YouTube, embed("https://www.youtube.com/live/abcdefgh123").kind)

        // Posts need their sites' scripts: a card that opens the post, no player.
        val post = embed("https://platform.twitter.com/embed/Tweet.html?dnt=true&id=1234567890")
        assertEquals(ArticleBlock.Embed(EmbedKind.X, "https://x.com/i/status/1234567890", null), post)
        assertEquals(ArticleBlock.Embed(EmbedKind.Instagram, "https://www.instagram.com/p/Cabc_12/", null), embed("https://www.instagram.com/p/Cabc_12/embed/captioned"))
    }

    @Test
    fun `a player's page holds only the player, its address escaped`() {
        val page = Embeds.playerPage(ArticleBlock.Embed(EmbedKind.SoundCloud, "https://soundcloud.com/a", null, player = "https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/a&x=\"><script>"))!!
        assertTrue(page.contains("<iframe src=\"https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/a&amp;x=&quot;&gt;&lt;script&gt;\""))
        assertFalse(page.contains("<script>"))
        val video = Embeds.playerPage(Embeds.video("https://example.com/v.mp4", null))!!
        assertTrue(video.contains("<video src=\"https://example.com/v.mp4\" controls playsinline preload=\"none\"></video>"))
        assertNull(Embeds.playerPage(ArticleBlock.Embed(EmbedKind.Other, "https://example.com/", null)))
    }

    @Test
    fun `a video follows the pictures' rules, and shows its preview until Play`() {
        val pixels =
            listOf(
                """<video src="/v.mp4" width="1" height="1"></video>""",
                """<video src="/v.mp4" style="width:1px;height:1px"></video>""",
                """<video src="https://pixel.wp.com/v.gif"></video>""",
                """<video><source src="https://pixel.wp.com/v.gif"></video>""",
            )
        for (html in pixels) assertEquals(html, emptyList<ArticleBlock>(), ArticleBlocks.split(html, base))
        val video = ArticleBlocks.split("""<video poster="https://pixel.wp.com/p.gif"><source src="https://pixel.wp.com/v.gif"><source src="http://example.com/v.mp4"></video>""", base).single()
        assertEquals(Embeds.video("https://example.com/v.mp4", null), video)
        val previewed = Embeds.video("https://example.com/v.mp4", "https://example.com/p.jpg?a=1&b=2")
        assertTrue(Embeds.playerPage(previewed)!!.contains("poster=\"https://example.com/p.jpg?a=1&amp;b=2\""))
        assertFalse(Embeds.playerPage(previewed, showPreview = false)!!.contains("poster"))
    }

    @Test
    fun `an address inside a picture's address stays as it is`() {
        val image = ArticleBlocks.split("""<img src="https://resize.example/?u=http://example.com/p.jpg">""", base).single() as ArticleBlock.Image
        assertEquals("https://resize.example/?u=http://example.com/p.jpg", image.url)
    }

    @Test
    fun `an address no player has is only a link`() {
        val long = Embeds.of("https://www.youtube.com/embed/dQw4w9WgXcQ?x=" + "a".repeat(5000))
        assertEquals(EmbedKind.Other, long.kind)
        assertNull(long.player)
    }

    @Test
    fun `skips tracking pixels and picks the largest srcset picture`() {
        val blocks =
            ArticleBlocks.split(
                """<img src="https://feeds.feedburner.com/~r/x/~4/abc" width="1" height="1">""" +
                    """<img src="https://stats.wordpress.com/b.gif?x=1">""" +
                    """<img src="s.jpg" srcset="s.jpg 400w, l.jpg 1600w, m.jpg 800w">""" +
                    """<img data-src="lazy.jpg" src="data:image/gif;base64,R0lGOD">""",
                base,
            )
        assertEquals(
            listOf("https://example.com/posts/l.jpg", "https://example.com/posts/lazy.jpg"),
            blocks.map { (it as ArticleBlock.Image).url },
        )
    }

    @Test
    fun `skips the open tracking pixels of mail platforms and pictures of 0 or 1 pixel by their style`() {
        val pixels =
            listOf(
                "https://x.us1.list-manage.com/track/open.php?u=1&id=2",
                "https://a.example/track/open?id=1",
                "https://mandrillapp.com/track/open.php?u=1",
                "https://u1.ct.sendgrid.net/wf/open?upn=abc",
                "https://eotrx.substackcdn.com/open?token=abc",
                "https://link.mail.beehiiv.com/ss/o/abc/def.gif",
                "https://open.convertkit-mail2.com/abc",
                "https://pstmrk.it/open/abc",
                "https://e.customeriomail.com/e/o/abc",
                "https://x.hubspotemail.net/e2t/o/abc",
                "https://a.example/o.gif?id=1",
            )
        val html =
            pixels.joinToString("") { """<img src="$it">""" } +
                """<img src="https://a.example/p.gif" style="width:1px;height:1px">""" +
                """<img src="https://a.example/ok.jpg" style="width:100%">"""
        assertEquals(listOf("https://a.example/ok.jpg"), ArticleBlocks.split(html, base).map { (it as ArticleBlock.Image).url })
    }

    @Test
    fun `Substack's pictures keep the commas in their addresses`() {
        // Substack (and other image servers) put commas in the address: they are no separators.
        val srcset = "https://substackcdn.com/image/fetch/\$s_!aB1c!,w_424,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 424w, https://substackcdn.com/image/fetch/\$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 1456w,https://substackcdn.com/image/fetch/\$s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 848w"
        assertEquals(
            listOf("https://substackcdn.com/image/fetch/\$s_!aB1c!,w_424,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png" to "424w", "https://substackcdn.com/image/fetch/\$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png" to "1456w", "https://substackcdn.com/image/fetch/\$s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png" to "848w"),
            ArticleBlocks.srcsetCandidates(srcset),
        )
        val html = """<figure><a href="https://substackcdn.com/image/fetch/${'$'}s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png"><picture><source type="image/webp" srcset="$srcset"><img src="https://substackcdn.com/image/fetch/${'$'}s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png" srcset="$srcset" width="1456"></picture></a><figcaption>A chart</figcaption></figure>"""
        assertEquals(listOf(ArticleBlock.Image("https://substackcdn.com/image/fetch/\$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png", "A chart")), ArticleBlocks.split(html, base))
        // A comma right after an address ends it; a candidate without descriptor counts as 1x.
        assertEquals(listOf("a.jpg" to "", "b.jpg" to "2x"), ArticleBlocks.srcsetCandidates("a.jpg, b.jpg 2x"))
        assertEquals(listOf("a,b.jpg" to ""), ArticleBlocks.srcsetCandidates(" a,b.jpg,, "))
        assertEquals(emptyList<Pair<String, String>>(), ArticleBlocks.srcsetCandidates(null))
    }

    @Test
    fun `picture addresses become absolute https`() {
        assertEquals("https://cdn.example.com/a.jpg", ArticleBlocks.imageUrl("http://cdn.example.com/a.jpg", base))
        assertEquals("https://cdn.example.com/a.jpg", ArticleBlocks.imageUrl("//cdn.example.com/a.jpg", base))
        assertEquals("https://example.com/img/a.jpg", ArticleBlocks.imageUrl("/img/a.jpg", base))
        assertNull(ArticleBlocks.imageUrl("data:image/png;base64,xx", base))
        assertNull(ArticleBlocks.imageUrl("ftp://example.com/a.jpg", base))
        assertNull(ArticleBlocks.imageUrl("  ", base))
    }

    @Test
    fun `finds the first real picture`() {
        assertEquals(
            "https://example.com/posts/real.jpg",
            ArticleBlocks.firstImage("<img src=\"px.gif\" width=\"1\"><p>x</p><img src=\"real.jpg\">", base),
        )
        assertNull(ArticleBlocks.firstImage("<p>No pictures</p>", base))
    }

    @Test
    fun `the same picture in another size counts as the same`() {
        assertTrue(ArticleBlocks.isSameImage("https://a.com/wp/photo-1024x768.jpg", "https://a.com/wp/photo.jpg?w=2000"))
        assertTrue(ArticleBlocks.isSameImage("https://a.com/x/photo@2x.png", "https://cdn.a.com/photo.png"))
        assertTrue(ArticleBlocks.isSameImage("https://i3.ytimg.com/vi/abc/hqdefault.jpg", "https://i.ytimg.com/vi/abc/hqdefault.jpg"))
        assertFalse(ArticleBlocks.isSameImage("https://i3.ytimg.com/vi/abc/hqdefault.jpg", "https://i.ytimg.com/vi/xyz/hqdefault.jpg"))
        assertFalse(ArticleBlocks.isSameImage("https://a.com/one.jpg", "https://a.com/two.jpg"))
        assertFalse(ArticleBlocks.isSameImage(null, "https://a.com/one.jpg"))
        // Names that many sites give every picture.
        assertTrue(ArticleBlocks.isSameImage("https://i.guim.co.uk/img/a/master/5000.jpg?width=140", "https://i.guim.co.uk/img/a/master/5000.jpg?width=700"))
        for (name in listOf("5000.jpg", "hqdefault.jpg", "image.png", "image-asset.jpeg", "IMAGE-2.png"))
            assertFalse(name, ArticleBlocks.isSameImage("https://a.com/1/$name", "https://a.com/2/$name"))
        assertTrue(ArticleBlocks.isSameImage("https://a.com/_next/image?url=%2Fimg%2Fcat.jpg&w=640&q=75", "https://a.com/_next/image?w=1200&url=%2Fimg%2Fcat.jpg"))
        assertFalse(ArticleBlocks.isSameImage("https://a.com/_next/image?url=%2Fimg%2Fcat.jpg&w=640", "https://a.com/_next/image?url=%2Fimg%2Fdog.jpg&w=640"))
    }

    @Test
    fun `two pictures in one figure both stay, unless they are the same`() {
        fun pictures(vararg urls: String) =
            ArticleBlocks.split("<figure>${urls.joinToString("") { "<img src=\"$it\">" }}</figure>", base).filterIsInstance<ArticleBlock.Image>().size
        assertEquals(2, pictures("https://a.com/2024/01/image.png", "https://a.com/2024/02/image.png"))
        assertEquals(2, pictures("https://a.com/image.php?id=5", "https://a.com/image.php?id=6"))
        assertEquals(1, pictures("https://a.com/image.php?id=5", "https://a.com/image.php?id=5"))
        assertEquals(1, pictures("https://a.com/cat-300x200.jpg", "https://a.com/cat.jpg"))
    }

    @Test
    fun `text without content is dropped, and a tracking pixel doesn't split a paragraph`() {
        val blocks = ArticleBlocks.split("<p>One</p><img src=\"https://x.com/1x1.gif\" width=\"1\"><p>Two and <img src=\"https://x.com/p.gif\" height=\"1\">three</p><p>   </p>", base)
        assertEquals(listOf(ArticleBlock.Text("One"), ArticleBlock.Text("Two and three")), blocks)
    }

    @Test
    fun `a video service's player loads as the page itself, a site's video in a page of its own`() {
        // YouTube refuses a player inside a page without an address (error 153): it loads directly.
        val youTube = ArticleBlocks.embedFor("https://www.youtube.com/embed/abc123XYZ_-", base)!!
        assertEquals(PlayerLoad.Url("https://www.youtube-nocookie.com/embed/abc123XYZ_-?rel=0&playsinline=1"), Embeds.playerLoad(youTube))
        val video = Embeds.playerLoad(Embeds.video("https://example.com/v.mp4", null))
        assertTrue(video is PlayerLoad.Page && video.html.contains("<video src=\"https://example.com/v.mp4\""))
        assertNull(Embeds.playerLoad(ArticleBlock.Embed(EmbedKind.X, "https://x.com/i/status/1", null)))
        assertEquals("https://content.wim.to/", Embeds.PLAYER_ORIGIN)
    }

    @Test
    fun `an audio player loads directly too, on a see-through view`() {
        // Inside an iframe of a page of our own, Spotify, SoundCloud and Bandcamp didn't load on Android.
        val spotify = Embeds.of("https://open.spotify.com/embed/episode/abc123")
        assertEquals(PlayerLoad.Url("https://open.spotify.com/embed/episode/abc123"), Embeds.playerLoad(spotify))
        assertTrue(Embeds.seeThrough(spotify))
        val soundCloud = Embeds.of("https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1&visual=true")
        assertEquals(PlayerLoad.Url("https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1&visual=true"), Embeds.playerLoad(soundCloud))
        assertTrue(Embeds.seeThrough(soundCloud))
        val bandcamp = Embeds.of("https://bandcamp.com/EmbeddedPlayer/album=123/size=large/bgcol=ffffff/linkcol=0687f5/transparent=true/")
        assertEquals(PlayerLoad.Url("https://bandcamp.com/EmbeddedPlayer/album=123/size=large/bgcol=ffffff/linkcol=0687f5/transparent=true/"), Embeds.playerLoad(bandcamp))
        assertTrue(Embeds.seeThrough(bandcamp))
        // Videos keep their black view, and the reader's own video player its black page.
        val youTube = Embeds.of("https://www.youtube.com/embed/abc123XYZ_-")
        assertFalse(Embeds.seeThrough(youTube))
        assertFalse(Embeds.seeThrough(Embeds.video("https://example.com/v.mp4", null)))
        assertTrue((Embeds.playerLoad(Embeds.video("https://example.com/v.mp4", null)) as PlayerLoad.Page).html.contains("background:#000"))
    }

    @Test
    fun `posts, maps, pens and GIFs of the common services play inside`() {
        val bluesky = Embeds.of("https://embed.bsky.app/embed/did:plc:abc123/app.bsky.feed.post/3kxyz")
        assertEquals(EmbedKind.Bluesky, bluesky.kind)
        assertEquals("https://bsky.app/profile/did:plc:abc123/post/3kxyz", bluesky.url)
        assertEquals("https://embed.bsky.app/embed/did:plc:abc123/app.bsky.feed.post/3kxyz", bluesky.player)
        assertTrue(bluesky.size.fitsContent)
        val mastodon = Embeds.of("https://mastodon.social/@Gargron/112345678901234567/embed")
        assertEquals(EmbedKind.Mastodon, mastodon.kind)
        assertEquals("https://mastodon.social/@Gargron/112345678901234567", mastodon.url)
        assertTrue(mastodon.size.fitsContent)
        // Any website can be a Mastodon server: its page loads only after a tap.
        assertTrue(mastodon.waits)
        assertTrue(!bluesky.waits)
        val threads = Embeds.of("https://www.threads.com/@zuck/post/C8abc_1/embed")
        assertEquals(EmbedKind.Threads, threads.kind)
        assertEquals("https://www.threads.net/@zuck/post/C8abc_1", threads.url)
        val reddit = Embeds.of("https://embed.reddit.com/r/Android/comments/1abcde/some_title/?utm_source=embedv2")
        assertEquals(EmbedKind.Reddit, reddit.kind)
        assertEquals("https://www.reddit.com/r/Android/comments/1abcde/some_title/", reddit.url)
        assertEquals("https://embed.reddit.com/r/Android/comments/1abcde/some_title/?embed=true", reddit.player)
        // Twitch is told it plays inside Content's web app, and doesn't start by itself.
        val twitch = Embeds.of("https://player.twitch.tv/?video=v123456&parent=example.com&autoplay=true")
        assertEquals(EmbedKind.Twitch, twitch.kind)
        assertEquals("https://www.twitch.tv/videos/123456", twitch.url)
        assertEquals("https://player.twitch.tv/?video=v123456&parent=content.wim.to&autoplay=false", twitch.player)
        assertTrue(Embeds.playerLoad(twitch) is PlayerLoad.Page)
        val clip = Embeds.of("https://clips.twitch.tv/embed?clip=FunnyClip&parent=example.com")
        assertEquals("https://clips.twitch.tv/FunnyClip", clip.url)
        val map = Embeds.of("https://www.google.com/maps/embed?pb=!1m18!1m12")
        assertEquals(EmbedKind.GoogleMaps, map.kind)
        assertEquals("https://www.google.com/maps/embed?pb=!1m18!1m12", map.player)
        assertEquals(EmbedKind.GoogleMaps, Embeds.of("https://www.google.co.uk/maps/embed?pb=1").kind)
        // Only Google's own addresses: another site whose name starts with "google." is not a map.
        assertEquals(EmbedKind.Other, Embeds.of("https://google.evil.example/maps/embed?pb=1").kind)
        assertEquals(EmbedKind.Other, Embeds.of("https://google.co.nl/maps/embed?pb=1").kind)
        val pen = Embeds.of("https://codepen.io/someone/embed/preview/abcDEF?default-tab=result")
        assertEquals(EmbedKind.CodePen, pen.kind)
        assertEquals("https://codepen.io/someone/pen/abcDEF", pen.url)
        // It starts its author's scripts as soon as it is there: only after a tap.
        assertTrue(pen.waits)
        assertEquals(400, pen.size.height)
        val gif = Embeds.of("https://giphy.com/embed/xT9IgG50Fb7Mi0prBC")
        assertEquals(EmbedKind.Giphy, gif.kind)
        assertEquals("https://giphy.com/gifs/xT9IgG50Fb7Mi0prBC", gif.url)
        // An address that only looks like one stays an unknown embed.
        assertEquals(EmbedKind.Other, Embeds.of("https://example.com/@me/123/other").kind)
    }

    @Test
    fun `posts written for a service's script become their players`() {
        val html =
            "<p>Before</p>" +
                "<blockquote class=\"bluesky-embed\" data-bluesky-uri=\"at://did:plc:abc123/app.bsky.feed.post/3kxyz\" data-bluesky-cid=\"x\"><p>Hello</p></blockquote>" +
                "<blockquote class=\"mastodon-embed\" data-embed-url=\"https://mastodon.social/@Gargron/1123/embed\"><a href=\"https://mastodon.social/@Gargron/1123\">Post</a></blockquote>" +
                "<blockquote class=\"text-post-media\" data-text-post-permalink=\"https://www.threads.net/@zuck/post/C8abc\" data-text-post-version=\"0\"><a href=\"x\">Post</a></blockquote>" +
                "<blockquote class=\"reddit-embed-bq\" data-embed-height=\"500\"><a href=\"https://www.reddit.com/r/Android/comments/1abcde/some_title/\">Title</a></blockquote>" +
                "<blockquote class=\"bluesky-embed\"><p>No address</p></blockquote>" +
                "<blockquote><p>A plain quote</p></blockquote>"
        val blocks = ArticleBlocks.split(html, base)
        val kinds = blocks.filterIsInstance<ArticleBlock.Embed>().map { it.kind }
        assertEquals(listOf(EmbedKind.Bluesky, EmbedKind.Mastodon, EmbedKind.Threads, EmbedKind.Reddit), kinds)
        // A quote it can't read, and a plain quote, stay quotes.
        val text = blocks.filterIsInstance<ArticleBlock.Quote>().flatMap { it.paragraphs }.joinToString(" ")
        assertTrue(text.contains("No address"))
        assertTrue(text.contains("A plain quote"))
    }

    @Test
    fun `a post's measured height is kept within bounds`() {
        assertEquals(480, Embeds.measuredHeight("480"))
        assertEquals(481, Embeds.measuredHeight("480.6"))
        assertNull(Embeds.measuredHeight("0"))
        assertNull(Embeds.measuredHeight("null"))
        assertNull(Embeds.measuredHeight(null))
        assertEquals(Embeds.MAX_POST_HEIGHT, Embeds.measuredHeight("99999"))
    }

    @Test
    fun `Bandcamp's player takes the height its site gives it, or one that fits its address`() {
        // The large player without its big artwork, as a site wrote it: 120 high, not 470.
        val blocks =
            ArticleBlocks.split(
                "<iframe style=\"border: 0; width: 100%; height: 120px;\" src=\"https://bandcamp.com/EmbeddedPlayer/album=1/size=large/bgcol=333333/linkcol=ffffff/artwork=none/tracklist=false/transparent=true/\" seamless></iframe>",
                base,
            )
        assertEquals(120, (blocks.single() as ArticleBlock.Embed).size.height)
        assertEquals(EmbedSize.fixed(208), ArticleBlocks.embedFor("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/", base, statedHeight = 208)!!.size)
        // Without a height from the site: from the address.
        fun height(src: String) = Embeds.of(src).size.height
        assertEquals(470, height("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/tracklist=false/"))
        assertEquals(120, height("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/artwork=small/"))
        assertEquals(42, height("https://bandcamp.com/EmbeddedPlayer/album=1/size=small/"))
        assertEquals(120, height("https://bandcamp.com/EmbeddedPlayer/album=1/"))
        // Other players keep their own sizes, whatever the site says.
        assertEquals(352, Embeds.of("https://open.spotify.com/embed/track/abc", statedHeight = 80).size.height)
    }

    @Test
    fun `reads the height a site gives an iframe, in pixels only`() {
        assertEquals(120, Embeds.statedHeight(null, "border: 0; width: 100%; height: 120px;"))
        assertEquals(120, Embeds.statedHeight("470", "height:120px"))
        assertEquals(208, Embeds.statedHeight("208", null))
        assertEquals(208, Embeds.statedHeight("208px", "width: 100%"))
        assertNull(Embeds.statedHeight("100%", "max-height: 300px"))
        assertNull(Embeds.statedHeight("5", null))
        assertNull(Embeds.statedHeight(null, null))
    }

    @Test
    fun `playlists and unlisted videos keep what they need to play`() {
        val live = Embeds.of("https://www.youtube.com/embed/live_stream?channel=UC12_ab-cdefgh")
        assertEquals("https://www.youtube.com/channel/UC12_ab-cdefgh/live", live?.url)
        assertEquals("https://www.youtube-nocookie.com/embed/live_stream?channel=UC12_ab-cdefgh&rel=0&playsinline=1", live?.player)
        assertNull(live?.thumbnailUrl)
        val list = Embeds.of("https://www.youtube.com/embed/videoseries?list=PL12_ab-c")
        assertEquals("https://www.youtube.com/playlist?list=PL12_ab-c", list.url)
        assertEquals("https://www.youtube-nocookie.com/embed/videoseries?list=PL12_ab-c&rel=0&playsinline=1", list.player)
        assertEquals("https://player.vimeo.com/video/12345?h=abcdef12", Embeds.of("https://player.vimeo.com/video/12345?h=abcdef12&dnt=1").player)
        assertEquals("https://vimeo.com/12345/abcdef12", Embeds.of("https://vimeo.com/12345/abcdef12").url)
        assertEquals("https://player.vimeo.com/video/12345", Embeds.of("https://vimeo.com/12345").player)
    }

    @Test
    fun `a table has a line for each row, its cells apart`() {
        val table =
            "<p>Before</p><table><thead><tr><th>Land</th><th>Score</th></tr></thead><tbody><tr><td><p>België</p></td><td>12</td><td></td></tr>" +
                "<tr><td><a href=\"https://a.example\">Spanje</a></td>\n<td>9<br>8</td></tr></tbody></table><p>After</p>"
        assertEquals(
            listOf("<p>Before", "<b>Land</b> · <b>Score</b>", "België · 12", "<a href=\"https://a.example\">Spanje</a> · 9 8", "After"),
            TextLayout.blocks(table).map { (it as ArticleBlock.Text).html }.mapIndexed { i, html -> if (i == 0) "<p>$html" else html },
        )
    }

    @Test
    fun `a table that only lays out a page keeps its paragraphs`() {
        val long = "A paragraph of text that goes on. ".repeat(5).trim()
        assertEquals(listOf(long, "Aside"), TextLayout.blocks("<table><tr><td>$long</td><td>Aside</td></tr></table>").map { (it as ArticleBlock.Text).html })
        assertEquals(listOf("One", "Two"), TextLayout.blocks("<table><tr><td><p>One</p><p>Two</p></td></tr></table>").map { (it as ArticleBlock.Text).html })
        val nested = TextLayout.blocks("<table><tr><td><table><tr><td>A</td><td>1</td></tr></table></td><td><h2>B</h2></td></tr></table>")
        assertEquals(listOf(ArticleBlock.Text("A · 1"), ArticleBlock.Heading(2, "B")), nested)
    }

    @Test
    fun `a table, code, quote or several pictures in a figure stay`() {
        fun text(html: String) = ArticleBlocks.split(html, base).joinToString("|") { block ->
            when (block) {
                is ArticleBlock.Text -> Html.toPlainText(block.html)
                is ArticleBlock.Quote -> "quote " + block.paragraphs.joinToString { Html.toPlainText(it) }
                is ArticleBlock.Code -> "code " + block.text
                is ArticleBlock.Image -> block.url.substringAfterLast('/') + " " + block.caption
                is ArticleBlock.Embed -> block.kind.name
                else -> block.toString()
            }
        }
        assertEquals("City · People|Ghent · 270,000|Source: Statbel", text("""<figure class="wp-block-table"><table><tr><td>City</td><td>People</td></tr><tr><td>Ghent</td><td>270,000</td></tr></table><figcaption>Source: <a href="https://statbel.fgov.be">Statbel</a></figcaption></figure>"""))
        assertEquals("quote Less is more, Mies", text("""<figure class="wp-block-pullquote"><blockquote><p>Less is more</p><cite>Mies</cite></blockquote></figure>""").replace("moreMies", "more, Mies"))
        assertEquals("code a = 1", text("<figure><pre><code>a = 1</code></pre></figure>"))
        assertEquals("a.jpg null|b.jpg null|Two views", text("""<figure><img src="/a.jpg"><img src="/b.jpg"><figcaption>Two views</figcaption></figure>"""))
        // The same picture for phones and for browsers without scripts; a picture on a player; words next to a picture.
        assertEquals("a.jpg View", text("""<figure><img src="/a.jpg"><img src="/a-300x200.jpg"><noscript><img src="/large.jpg"></noscript><figcaption>View</figcaption></figure>"""))
        assertEquals("a.jpg null", text("""<figure><noscript><img src="/a.jpg"></noscript></figure>"""))
        // The same outside a figure; another picture, or one whose lazy version has no address, stays.
        assertEquals("One|a.jpg null|Two", text("""<p>One</p><p><img src="/a-50x33.jpg"><noscript><img src="/a.jpg"></noscript></p><p>Two</p>"""))
        assertEquals("a.jpg null", text("""<figure><img src="/a-50x33.jpg"><noscript><img src="/a.jpg"></noscript></figure>"""))
        assertEquals("a.jpg null", text("""<img srcset="/a.jpg 2000w" src="/b.jpg"><noscript><img src="/a-300x200.jpg"></noscript>"""))
        assertEquals("a.jpg null|YouTube|a.jpg null", text("""<img src="/a.jpg"><noscript><iframe src="https://www.youtube.com/embed/abc123XYZ_-"></iframe><img src="/a.jpg"></noscript>"""))
        assertEquals("a.jpg null|b.jpg null", text("""<img src="/a.jpg"><noscript><img src="/b.jpg"></noscript>"""))
        assertEquals("a.jpg null", text("""<img src="data:image/gif;base64,AA"><noscript><img src="/a.jpg"></noscript>"""))
        assertEquals("a.jpg null|Text|a.jpg null", text("""<img src="/a.jpg"><p>Text</p><noscript><img src="/a.jpg"></noscript>"""))
        assertEquals("YouTube", text("""<figure><img src="/a.jpg"><iframe src="https://www.youtube.com/embed/abc123XYZ_-"></iframe></figure>"""))
        assertEquals("a.jpg View|Photo: Ann", text("""<figure><img src="/a.jpg"><span>Photo: Ann</span><figcaption>View</figcaption></figure>"""))
    }

    @Test
    fun `a picture about emoji, in a caption or only for browsers without scripts stays a picture`() {
        for (html in listOf(
            """<p><img src="/emoji/a.jpg" alt="The first emoji set, shown in Tokyo"></p>""",
            """<p><img src="/emoji/a.jpg"></p>""",
            """<figure><figcaption><img src="/emoji/a.jpg">Text</figcaption></figure>""",
            """<figure><img src="data:image/gif;base64,AA"><noscript><img src="/emoji/a.jpg"></noscript><div>Photo: X</div></figure>""",
        )) {
            assertEquals(html, listOf("https://site.example/emoji/a.jpg"), ArticleBlocks.split(html, "https://site.example/").filterIsInstance<ArticleBlock.Image>().map { it.url })
        }
    }

    @Test
    fun `an emoji written as a picture is its character, and never the article's picture`() {
        val html = """<p>Well done <img src="https://s.w.org/images/core/emoji/15.0.3/72x72/1f389.png" alt="🎉" class="wp-smiley"> all</p><p><img src="/a.jpg"></p>"""
        assertEquals("https://example.com/a.jpg", ArticleBlocks.firstImage(html, base))
        assertEquals(listOf(ArticleBlock.Text("Well done 🎉 all"), ArticleBlock.Image("https://example.com/a.jpg", null)), ArticleBlocks.split(html, base))
    }
    /** The web app's test/misc.test.ts has the same ones. */
    @Test
    fun `pictures are only the same by a name that says something`() {
        val substack = "https://substackcdn.com/image/fetch/w_1456,c_limit/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F1a2b_1200x800.png"
        assertTrue(ArticleBlocks.isSameImage(substack, "https://substack-post-media.s3.amazonaws.com/public/images/1a2b_1200x800.png"))
        assertTrue(ArticleBlocks.isSameImage("https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=400", "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=2000"))
        assertTrue(ArticleBlocks.isSameImage("https://a.com/image.php?id=5", "https://a.com/image.php?id=5"))
        assertFalse(ArticleBlocks.isSameImage("https://a.com/image.php?id=5", "https://a.com/image.php?id=6"))
        assertFalse(ArticleBlocks.isSameImage("https://a.com/1/large", "https://a.com/2/large"))
    }

    @Test
    fun `an icon isn't the article's first picture`() {
        assertEquals("https://example.com/posts/real.jpg", ArticleBlocks.firstImage("<img src=\"me.jpg\" width=\"40\" height=\"40\"><img src=\"real.jpg\">", base))
    }

    @Test(timeout = 20_000)
    fun `figures hidden inside each other don't keep the app busy`() {
        // Every layer of <template> taken out shows one more </figure>, so each figure turns out to hold the next.
        fun layer(k: Int) = if (k == 0) "" else "<tem".repeat(k - 1) + "<template></template>" + "plate></template>".repeat(k - 1)
        val html = "<figure>".repeat(30) + "x" + (29 downTo 0).joinToString("") { "</fig" + layer(it) + "ure>" }
        assertTrue(ArticleBlocks.split(html, base).isNotEmpty())
    }

    @Test
    fun `a placeholder doesn't hide the picture's real address, and its description is kept`() {
        val shown = { tag: String -> ArticleBlocks.split(tag, base).filterIsInstance<ArticleBlock.Image>().singleOrNull()?.url }
        val real = "https://c.example/real.jpg"
        assertEquals(real, shown("""<img src="data:image/gif;base64,R0" data-src="$real" srcset="data:image/gif;base64,R0" data-srcset="$real 800w">"""))
        assertEquals(real, shown("""<img src="$real" srcset="data:image/gif;base64,R0">"""))
        assertEquals(real, shown("""<img src="$real" data-src="">"""))
        assertEquals(ArticleBlock.Image(real, null, "A chart of \"x > y\""), ArticleBlocks.split("""<img src="$real" alt=" A chart of &quot;x > y&quot; ">""", base).single())
        assertEquals(ArticleBlock.Image(real, "Caption", "A chart"), ArticleBlocks.split("""<figure><img src="$real" alt="A chart"><figcaption>Caption</figcaption></figure>""", base).single())
    }

    @Test
    fun `the picture for browsers without scripts wins from a blurred one with a placeholder`() {
        val html = """<img src="https://c.example/photo-20x20.jpg" srcset="data:image/gif;base64,R0"><noscript><img src="https://c.example/photo.jpg"></noscript>"""
        assertEquals(listOf("https://c.example/photo.jpg"), ArticleBlocks.split(html, base).map { (it as ArticleBlock.Image).url })
    }
}
