package to.wim.content.sync

import to.wim.content.data.Feed
import to.wim.content.data.Folder
import to.wim.content.data.Library

/**
 * Combines this device's changes with the other devices' changes, without clocks: [base] is the
 * sync file as this device last wrote or read it. Whatever differs from [base] on one side is a
 * change on that side and wins; when both sides changed the same thing, this device wins, except
 * that an edit beats a removal (nothing the user just changed disappears).
 */
object SyncMerge {
    fun merge(
        base: SyncDocument?,
        local: SyncDocument,
        remote: SyncDocument,
    ): SyncDocument {
        val b = base ?: SyncDocument()
        // Without a base (just signed in) nothing says who changed what: both sides' feeds and tags stay,
        // and one that is in both is as the account has it, not as this device had it long ago.
        val ownFolders = if (base == null) underAccount(local.folders, remote.folders) { it.id } else local.folders
        val ownFeeds = if (base == null) underAccount(local.feeds, remote.feeds) { it.url } else local.feeds
        val folders = mergeRecords(b.folders, ownFolders, remote.folders, ::mergeFolder) { it.id }
        val folderIds = folders.mapTo(HashSet()) { it.id }
        // A topic that is gone may have become another one with its name (topicsForTags): its feeds go along.
        val names = (b.folders + remote.folders + local.folders).associate { it.id to it.title.trim().lowercase() }
        val byName = folders.asReversed().associate { it.title.trim().lowercase() to it.id }
        val feeds =
            mergeRecords(b.feeds, ownFeeds, remote.feeds, ::mergeFeed, ::ownFeed) { it.url }
                .map { if (it.folderId != null && it.folderId !in folderIds) it.copy(folderId = names[it.folderId]?.let(byName::get)) else it }
        return SyncDocument(folders, feeds, settings(b.settings, local.settings, remote.settings), legacyRead = remote.legacyRead)
    }

    /**
     * The settings part of [merge]. A device that has no synced settings yet (it never synced, or synced before
     * settings were in the file) takes the file's, so its defaults don't overwrite the user's choices.
     * Emptiness there doesn't wipe what the user wrote here.
     */
    fun settings(
        base: Map<String, String>,
        local: Map<String, String>,
        remote: Map<String, String>,
    ): Map<String, String> = if (base.isEmpty()) SyncSettings.join(local, remote) else mergeSettings(base, local, remote)

    /** This device's records, each as the account has it when it has it too. */
    private fun <T> underAccount(
        local: List<T>,
        remote: List<T>,
        key: (T) -> String,
    ): List<T> {
        val there = remote.associateBy(key)
        return local.map { there[key(it)] ?: it }
    }

    /** Per setting: a change on this device wins, otherwise the other devices' value (or its removal). */
    private fun mergeSettings(
        base: Map<String, String>,
        local: Map<String, String>,
        remote: Map<String, String>,
    ): Map<String, String> {
        val result = HashMap<String, String>()
        val joined = SyncSettings.join(local, remote)
        for (k in (base.keys + local.keys + remote.keys)) {
            val value = if (local[k] == base[k]) remote[k] else local[k]
            // Disconnected here (Instapaper refused the old sign-in) while another device connected again:
            // the new connection counts, else every device would lose it.
            val reconnected = k == SyncSettings.INSTAPAPER_TOKEN && local[k] == "" && remote[k] != base[k] && !remote[k].isNullOrEmpty()
            // New to this device (the app was updated) while another device used it already: what is here is
            // the default, not a choice.
            val isNew = k !in base && k in local && k in remote && k != SyncSettings.INSTAPAPER_TOKEN && k !in SyncSettings.importNames
            when {
                reconnected -> result[k] = remote.getValue(k)
                isNew -> joined[k]?.let { result[k] = it }
                value != null -> result[k] = value
            }
        }
        return result
    }

    /** What changed on one side counts; changed on both, this device's. */
    private fun <T> changed(
        base: T?,
        local: T,
        remote: T,
    ): T = if (local == base) remote else local

    private fun mergeFolder(
        base: SyncFolder?,
        local: SyncFolder,
        remote: SyncFolder,
    ) = local.copy(title = changed(base?.title, local.title, remote.title), icon = changed(base?.icon, local.icon, remote.icon))

    /** A feed changed on both sides, per field: an icon found here doesn't undo a name or tag given elsewhere. */
    private fun mergeFeed(
        base: SyncFeed?,
        local: SyncFeed,
        remote: SyncFeed,
    ): SyncFeed {
        // The user's own name goes before one the feed gives itself.
        val named =
            when {
                remote.renamed && !local.renamed && base?.renamed != true -> remote
                local.title == base?.title && local.renamed == base.renamed -> remote
                else -> local
            }
        val old = base?.tags.orEmpty()
        return SyncFeed(
            url = local.url,
            title = named.title,
            renamed = named.renamed,
            folderId = changed(base?.folderId, local.folderId, remote.folderId),
            siteUrl = changed(base?.siteUrl, local.siteUrl, remote.siteUrl),
            iconUrl = changed(base?.iconUrl, local.iconUrl, remote.iconUrl),
            tags = local.tags.filter { it in remote.tags || it !in old } + remote.tags.filter { it !in local.tags && it !in old },
        )
    }

    /** A feed without what the app fills in itself: a new title, website or icon doesn't bring back a feed removed elsewhere. */
    private fun ownFeed(feed: SyncFeed) = feed.copy(title = if (feed.renamed) feed.title else "", siteUrl = null, iconUrl = null)

    /** Three-way merge of keyed records, keeping the order of the side that reordered. */
    private fun <T> mergeRecords(
        base: List<T>,
        local: List<T>,
        remote: List<T>,
        both: (base: T?, local: T, remote: T) -> T,
        /** What counts as an edit against a removal: the user's own part of a record. */
        own: (T) -> T = { it },
        key: (T) -> String,
    ): List<T> {
        val b = base.associateBy(key)
        val l = local.associateBy(key)
        val r = remote.associateBy(key)
        val merged = LinkedHashMap<String, T>()
        for (k in (l.keys + r.keys + b.keys)) {
            val here = l[k]
            val there = r[k]
            val pick =
                when {
                    here == b[k] -> there
                    there == b[k] -> here
                    here != null && there != null -> both(b[k], here, there)
                    else -> (here ?: there)?.takeIf { left -> b[k]?.let(own) != own(left) }
                }
            if (pick != null) merged[k] = pick
        }
        val localOrderChanged = base.map(key).filter { it in l } != local.map(key).filter { it in b }
        val first = if (localOrderChanged) local else remote
        val second = if (localOrderChanged) remote else local
        val order = LinkedHashSet<String>()
        (first.map(key) + second.map(key)).filter { it in merged }.forEach { order.add(it) }
        return order.map { merged.getValue(it) }
    }

    /** What this device sends to [merge] as its side. */
    fun localDocument(library: Library): SyncDocument = SyncDocument.of(library)

    /**
     * Makes [library] match [merged]: folders and feeds (new feeds start without articles until
     * the next refresh; removed ones lose theirs). A version 2 file's read marks ([SyncDocument.legacyRead])
     * are kept for the articles this device doesn't have, so per-item sync takes them over.
     */
    fun apply(
        library: Library,
        merged: SyncDocument,
    ): Library {
        val existing = library.feeds.associateBy { it.url }
        val feeds =
            merged.feeds.map { f ->
                (existing[f.url] ?: Feed(url = f.url, title = f.title)).copy(
                    title = f.title,
                    renamed = f.renamed,
                    folderId = f.folderId,
                    siteUrl = f.siteUrl ?: existing[f.url]?.siteUrl,
                    iconUrl = f.iconUrl ?: existing[f.url]?.iconUrl,
                    tags = f.tags,
                )
            }
        val urls = feeds.mapTo(HashSet()) { it.url }
        val articles = library.articles.filter { it.feedUrl in urls }
        val have = articles.mapTo(HashSet()) { it.key }
        // The read articles of a feed removed on another device keep their mark, as in removeFeed (#157):
        // without it this device would tell the account they are unread.
        val marks = library.articles.filter { it.read && it.feedUrl !in urls }.associate { it.key to it.sortTime }
        val legacy = merged.legacyRead.filterKeys { it !in have && it !in library.readElsewhere }
        return library.copy(
            feeds = feeds,
            articles = if (articles.size == library.articles.size) library.articles else articles,
            folders = merged.folders.map { Folder(it.id, it.title, it.icon) },
            readElsewhere = if (legacy.isEmpty() && marks.isEmpty()) library.readElsewhere else library.readElsewhere + legacy + marks,
        )
    }

    /** True when [merged] has feeds that [library] doesn't, which then need a refresh. */
    fun hasNewFeeds(
        library: Library,
        merged: SyncDocument,
    ): Boolean = merged.feeds.any { library.feed(it.url) == null }
}
