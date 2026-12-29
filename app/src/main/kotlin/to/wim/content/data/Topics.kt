package to.wim.content.data

/*
 * Topics: one way to group feeds and saved articles. A topic is a [Folder] (a name and an icon, in
 * the user's order): a feed is in one topic at most ([Feed.folderId]), a saved article has any
 * number of them, as its tags ([Item.tags], by name, case ignored). The sync file keeps folders and
 * tags as they were, so nothing changes in its format: these rules keep the two in step. Plain
 * Kotlin, unit tested, the same as the web app's topics.ts.
 */

/** The id of the topic made for a tag that has none yet: the same on every device, so two devices make one. */
fun topicIdFor(name: String): String = "topic:" + name.trim().lowercase()

/**
 * Every tag on a saved article has its topic, and no two topics share a name. A tag without one
 * (from Instapaper, an older app or another device) gets a topic of its own at the end, with the
 * default icon; topics with the same name (made on two devices at once) become the one with the
 * smallest id, where the first of them stood, with the feeds of all: the same one on every device,
 * whatever order each has, or two devices could each remove the other's. The same library when nothing changes. Applied when the library is read
 * and after every change, like [Saved.foldersToTags].
 */
fun Library.topicsForTags(): Library {
    var topics = folders
    var feedsNow = feeds
    // Same name: the one with the smallest id stays, the others' feeds move to it.
    val byName = topics.groupBy { it.title.trim().lowercase() }.mapValues { (_, same) -> same.minBy { it.id } }
    val moved = topics.associate { it.id to byName.getValue(it.title.trim().lowercase()).id }.filter { (id, stays) -> id != stays }
    if (moved.isNotEmpty()) {
        topics = topics.map { byName.getValue(it.title.trim().lowercase()) }.distinctBy { it.id }
        feedsNow = feedsNow.map { f -> moved[f.folderId]?.let { f.copy(folderId = it) } ?: f }
    }
    val missing =
        items
            .flatMap { it.tags }
            .map(String::trim)
            .filter { it.isNotEmpty() && it.lowercase() !in byName }
            .distinctBy { it.lowercase() }
    if (missing.isEmpty() && moved.isEmpty()) return this
    val ids = topics.mapTo(HashSet()) { it.id }
    val added =
        missing.map { name ->
            // Taken by a tag that had this name before it was renamed: the next free one, the same on every device.
            var id = topicIdFor(name)
            var n = 2
            while (!ids.add(id)) id = "${topicIdFor(name)}~${n++}"
            Folder(id, name)
        }
    return copy(folders = topics + added, feeds = feedsNow)
}

/**
 * The articles follow the tags another device removed or renamed: [before] is the account's list at
 * the last sync, [after] the list now (names by id). Without this, an article that got the tag here
 * meanwhile would make it again ([topicsForTags]). A name that is still a tag stays. As the web app's
 * followTopics.
 */
fun Library.followTopics(
    before: Map<String, String>,
    after: Map<String, String>,
): Library {
    fun key(name: String) = name.trim().lowercase()
    val names = after.values.mapTo(HashSet(), ::key)
    val to = before.entries.filter { key(it.value) !in names }.associate { key(it.value) to after[it.key]?.trim() }
    if (to.isEmpty() || items.none { i -> i.tags.any { key(it) in to } }) return this
    return copy(
        items =
            items.map { i ->
                if (i.tags.none { key(it) in to }) i else i.copy(tags = cleanTags(i.tags.mapNotNull { if (key(it) in to) to[key(it)] else it }))
            }.filter { it.kept }, // With nothing else of the user's on it, it goes with its tag.
    )
}

/** The topic with this name (case ignored), or null. */
fun Library.topicNamed(name: String): Folder? = folders.firstOrNull { it.title.trim().equals(name.trim(), ignoreCase = true) }

/**
 * A new topic at the end, or the library as it is when the name is blank or taken (case ignored):
 * a topic's name is what a saved article's tag refers to, so it is never there twice.
 */
fun Library.addTopic(
    id: String,
    title: String,
    icon: String = IconCatalog.DEFAULT,
): Library = if (title.isBlank() || topicNamed(title) != null) this else addFolder(Folder(id, title.trim(), icon))

/**
 * Whether [title] is the name of a tag other than [id] (null: a new tag), case and spaces around
 * it ignored. Tags aren't merged by giving one another's name (2026-11-15), so the tag sheet says
 * the name is taken instead of saving it.
 */
fun List<Folder>.nameTaken(
    id: String?,
    title: String,
): Boolean = any { it.id != id && it.title.trim().equals(title.trim(), ignoreCase = true) }

/**
 * Renames a topic and sets its icon (null: stays as it is), on its feeds and on every saved article that has it. The
 * name of another topic changes nothing ([nameTaken]): tags are never merged.
 */
fun Library.renameTopic(
    id: String,
    title: String?,
    icon: String?,
): Library {
    val topic = folder(id) ?: return this
    val clean = (title ?: topic.title).trim()
    if (clean.isEmpty()) return this
    if (folders.nameTaken(id, clean)) return this
    return updateFolder(id, clean, icon ?: topic.icon).renameTag(topic.title, clean).feedFoldersToTags()
}

/** Removes a topic: its feeds stay, without a topic, and its saved articles stay, without it. */
fun Library.removeTopic(id: String): Library {
    val topic = folder(id) ?: return this
    return removeFolder(id).removeTag(topic.title).feedFoldersToTags()
}

/** How many feeds and saved articles (To read and Archive) a topic has, and how many of those are still to read. */
data class TopicCount(
    val feeds: Int,
    val saved: Int,
    val toRead: Int = 0,
)

fun Library.topicCounts(): Map<String, TopicCount> =
    folders.associate { topic ->
        topic.id to
            TopicCount(
                feeds = feeds.count { it.folderId == topic.id },
                saved = items.count { item -> item.readingList != null && item.tags.any { it.trim().equals(topic.title.trim(), ignoreCase = true) } },
                toRead = items.count { item -> item.readingList?.state == ReadingState.ToRead && item.tags.any { it.trim().equals(topic.title.trim(), ignoreCase = true) } },
            )
    }

/**
 * [names] (tags) in the order of their topics, as Manage and ☰ list them; a name without a topic
 * comes after them, alphabetically. Case is ignored; each name keeps its own spelling.
 */
fun Library.inTopicOrder(names: List<String>): List<String> {
    val position = HashMap<String, Int>()
    folders.forEachIndexed { i, f -> position.putIfAbsent(f.title.trim().lowercase(), i) }
    return names.sortedWith(compareBy<String> { position[it.trim().lowercase()] ?: Int.MAX_VALUE }.thenBy { it.lowercase() })
}

/** The topic of each tag name, for its icon. */
fun Library.topicIcons(): Map<String, String> = folders.associate { it.title.trim().lowercase() to it.icon }

/** Every topic's name, in the user's order: what the save and Organise sheets offer. */
fun Library.topicNames(): List<String> = folders.map { it.title }

/**
 * The topic the Add feed sheet has chosen (#307): [id] while that topic exists, else none (it was
 * removed on the sheet's Manage topics page, or merged into another).
 */
fun chosenTopic(
    id: String?,
    topics: List<Folder>,
): String? = id?.takeIf { chosen -> topics.any { it.id == chosen } }

/** The topic being looked at, by its place in ☰ or its chip: where Add feed starts. */
fun Library.topicOf(selection: FeedSelection): String? =
    when (selection) {
        is FeedSelection.InFolder -> selection.folderId
        is FeedSelection.Tagged -> folders.firstOrNull { it.title.equals(selection.tag, ignoreCase = true) }?.id
        else -> null
    }

/** The topics that have feeds, in the user's order: Feeds' places in ☰ and its chips. */
fun feedTopics(
    feeds: List<Feed>,
    topics: List<Folder>,
): List<Folder> = topics.filter { t -> feeds.any { it.folderId == t.id } }

/**
 * Where Back goes from a selection in Feeds: from one feed to its topic (or All without one), from
 * a topic to All; null on All (Back leaves the app).
 */
fun FeedSelection.up(feeds: List<Feed>): FeedSelection? =
    when (this) {
        FeedSelection.All -> null
        is FeedSelection.Sender -> FeedSelection.Single(feedUrl)
        is FeedSelection.Single -> feeds.firstOrNull { it.url == feedUrl }?.folderId?.let { FeedSelection.InFolder(it) } ?: FeedSelection.All
        else -> FeedSelection.All
    }

/** The topics in a new order, by id (Manage topics' drag); topics not named keep their place at the end. */
fun Library.reorderTopics(ids: List<String>): Library {
    val byId = folders.associateBy { it.id }
    val ordered = ids.mapNotNull(byId::get).distinctBy { it.id }
    val rest = folders.filter { t -> ordered.none { it.id == t.id } }
    val result = ordered + rest
    return if (result == folders) this else copy(folders = result)
}

/**
 * The feeds of one topic (null: those without one) in a new order, by address (a topic page's
 * drag). The other feeds keep their places: this topic's feeds take the same slots in the list.
 */
fun Library.reorderFeedsIn(
    topicId: String?,
    urls: List<String>,
): Library {
    val slots = feeds.indices.filter { feeds[it].folderId == topicId }
    val inTopic = slots.map { feeds[it] }
    val ordered = (urls.mapNotNull { u -> inTopic.firstOrNull { it.url == u } } + inTopic).distinctBy { it.url }
    if (ordered == inTopic) return this
    val result = feeds.toMutableList()
    slots.forEachIndexed { i, slot -> result[slot] = ordered[i] }
    return copy(feeds = result)
}

/**
 * A feed dragged into another topic (null: none) in Manage feeds: it moves there, and that topic's
 * feeds take the order [urls] (with the feed among them).
 */
fun Library.moveFeedInto(
    url: String,
    topicId: String?,
    urls: List<String>,
): Library {
    val moved = moveFeed(url, topicId)
    return moved.reorderFeedsIn(moved.feed(url)?.folderId, urls)
}


/**
 * Feeds' topic chips: the topics with articles in the tab shown (unread ones in Unread, read ones
 * in Read), in the user's order; a topic with nothing to show is left out, except the one chosen
 * ([chosen]), so a chip never disappears under your finger.
 */
fun Library.feedChips(
    tab: FeedTab,
    chosen: String?,
): List<String> =
    feedTags().filter { tag ->
        tag.equals(chosen, ignoreCase = true) ||
            articles.any { a -> tab.has(a) && feed(a.feedUrl)?.tags.orEmpty().any { it.equals(tag, ignoreCase = true) } }
    }

/** The feeds (by address) with articles in the tab shown: Feeds' feed chips leave out the others. */
fun Library.feedsWithArticles(tab: FeedTab): Set<String> = articles.filter { tab.has(it) }.mapTo(HashSet()) { it.feedUrl }
