package to.wim.content.push

/**
 * What a "shared" poke says about the share (#235), for the notification: the first article's title
 * and intro, who shared it and how many articles. The feed loader puts it in the message
 * (worker/src/push.ts, `previewData`); an older one sends none, and the notification says only that
 * something was shared. It has no picture: whoever shares chooses the picture's address, and loading
 * it for a notification would tell that server this phone's IP address before the user tapped
 * anything, so an "image" an older feed loader still sends is not read. Plain Kotlin, unit tested.
 */
data class SharedPreview(
    val title: String,
    val intro: String,
    val from: String,
    val count: Int,
) {
    companion object {
        /** The preview in a message's [data], or null when it has none. */
        fun of(data: Map<String, String>): SharedPreview? {
            val title = data["title"]?.trim().orEmpty()
            if (title.isEmpty()) return null
            return SharedPreview(
                title = title,
                intro = data["intro"]?.trim().orEmpty(),
                // "sender": Firebase keeps "from" for itself.
                from = data["sender"]?.trim().orEmpty(),
                count = data["count"]?.toIntOrNull()?.coerceAtLeast(1) ?: 1,
            )
        }
    }
}
