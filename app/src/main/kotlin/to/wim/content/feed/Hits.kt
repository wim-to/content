package to.wim.content.feed

/** A place a pattern was found, with the names of Kotlin's MatchResult. A group that isn't there is empty. */
internal class Hit(
    val range: IntRange,
    val groupValues: List<String>,
) {
    val value: String get() = groupValues[0]
}

/**
 * Every place this pattern is in [text], with one matcher for all of them. Kotlin's `findAll`,
 * `find(text, from)` and `replace` with a lambda make a new matcher for every hit, and on Android each
 * of those copies the whole text (a JVM doesn't): a newsletter feed of a few MB with thousands of tags
 * and entities would keep a phone busy for minutes. Use this for texts of any length.
 */
internal fun Regex.hits(text: String): Sequence<Hit> =
    sequence {
        val m = toPattern().matcher(text)
        while (m.find()) yield(Hit(m.start() until m.end(), List(m.groupCount() + 1) { m.group(it).orEmpty() }))
    }

/** [text] with every hit of this pattern replaced by what [with] makes of it. */
internal inline fun Regex.replaceHits(
    text: String,
    with: (Hit) -> String,
): String {
    var out: StringBuilder? = null
    var copied = 0
    for (hit in hits(text)) {
        val to = out ?: StringBuilder(text.length).also { out = it }
        to.append(text, copied, hit.range.first).append(with(hit))
        copied = hit.range.last + 1
    }
    return out?.append(text, copied, text.length)?.toString() ?: text
}
