package to.wim.content.instapaper

import to.wim.content.sync.Json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder

/** Instapaper API v2, called straight from the phone with the user's access token (InstapaperReadingList uses it). */
class InstapaperClient(
    private val http: OkHttpClient,
    private val token: String,
    private val apiBase: String = API_BASE,
) {
    suspend fun list(
        view: InstapaperView,
        offset: Int,
        limit: Int,
    ): InstapaperPage = parsePage(call("GET", listPath(view, offset, limit)))

    /**
     * Saves [url]; with [content], Content's HTML for it, which Instapaper shows instead of fetching
     * the page (#247). Saving one Instapaper already has updates it with what is sent (its text,
     * #468) and brings it to the top of its list; [archived] then keeps it where it is.
     */
    suspend fun save(
        url: String,
        title: String?,
        content: String? = null,
        archived: Boolean? = null,
    ): InstapaperBookmark? {
        val body = buildMap<String, Any?> {
            put("url", url)
            if (!title.isNullOrBlank()) put("title", title)
            if (!content.isNullOrBlank()) put("content", content)
            if (archived != null) put("archived", archived)
        }
        // Only an answer that can't be read is let go: a call that failed must not pass for one that got through.
        val text = call("POST", "/bookmarks", Json.write(body))
        return parseBookmark(runCatching { Json.parse(text) }.getOrNull())
    }

    suspend fun move(
        id: Long,
        section: String,
    ) {
        call("POST", "/bookmarks/$id/move", Json.write(mapOf("section" to section)))
    }

    suspend fun like(
        id: Long,
        liked: Boolean,
    ): Boolean {
        val text = call(if (liked) "POST" else "DELETE", "/bookmarks/$id/like")
        return parseBookmark(runCatching { Json.parse(text) }.getOrNull())?.liked ?: liked
    }

    /**
     * One page of everything changed since [since] (seconds since 1970, at least 1), across every
     * section: the changed bookmarks and the ids of deleted ones.
     */
    suspend fun changesSince(
        since: Long,
        offset: Int,
        limit: Int,
    ): InstapaperChanges = parseChanges(call("GET", "/bookmarks?since=${since.coerceAtLeast(1)}&limit=$limit&offset=$offset"))

    /** Changes the title and/or the reading progress; returns the bookmark afterwards. */
    suspend fun updateBookmark(
        id: Long,
        title: String? = null,
        progress: Float? = null,
        progressAt: Long = System.currentTimeMillis() / 1000,
    ): InstapaperBookmark? {
        val body =
            buildMap<String, Any?> {
                if (title != null) put("title", title)
                if (progress != null) put("progress", mapOf("percentage" to progress.toDouble(), "timestamp" to progressAt))
            }
        val text = call("POST", "/bookmarks/$id", Json.write(body))
        return parseBookmark(runCatching { Json.parse(text) }.getOrNull())
    }

    /** A bookmark's highlights (#164). */
    suspend fun highlights(bookmarkId: Long): List<InstapaperHighlight> = parseHighlights(call("GET", "/bookmarks/$bookmarkId/highlights"))

    /** Makes a highlight of the [position]th occurrence (from 0) of [text]; 403 when a free account used its five a month. */
    suspend fun addHighlight(
        bookmarkId: Long,
        text: String,
        note: String,
        position: Int,
    ): InstapaperHighlight {
        val body =
            buildMap<String, Any?> {
                put("text", text)
                if (note.isNotBlank()) put("note", note)
                put("position", position.toLong())
            }
        return parseHighlight(parseJson(call("POST", "/bookmarks/$bookmarkId/highlights", Json.write(body)))) ?: throw InstapaperException(InstapaperProblem.ServerError)
    }

    suspend fun deleteHighlight(id: Long) {
        call("DELETE", "/highlights/$id")
    }

    suspend fun delete(id: Long) {
        call("DELETE", "/bookmarks/$id")
    }

    suspend fun setTags(
        id: Long,
        add: List<String>,
        removeIds: List<Long>,
    ): List<InstapaperTag> {
        val body = mapOf("add_tags" to add.map { mapOf("name" to it) }, "remove_tags" to removeIds.map { mapOf("id" to it) })
        return parseTagList(call("POST", "/bookmarks/$id/tags", Json.write(body)), "tags")
    }

    suspend fun folders(): List<InstapaperFolder> = parseFolderList(call("GET", "/folders"))

    suspend fun createFolder(title: String): InstapaperFolder =
        parseFolder(parseJson(call("POST", "/folders", Json.write(mapOf("title" to title))))) ?: throw InstapaperException(InstapaperProblem.ServerError)

    suspend fun deleteFolder(id: Long) {
        call("DELETE", "/folders/$id")
    }

    suspend fun reorderFolders(order: List<Pair<Long, Int>>): List<InstapaperFolder> {
        val body = mapOf("order" to order.map { (id, position) -> mapOf("folder_id" to id, "position" to position) })
        return parseFolderList(call("POST", "/folders/reorder", Json.write(body)))
    }

    suspend fun tags(): List<InstapaperTag> = parseTagList(call("GET", "/tags"), "tags")

    suspend fun renameTag(
        id: Long,
        name: String,
    ): InstapaperTag =
        parseTag(parseJson(call("POST", "/tags/$id", Json.write(mapOf("name" to name))))) ?: throw InstapaperException(InstapaperProblem.ServerError)

    /** When Instapaper last answered, by its own clock (milliseconds), or null: this device's may be wrong. */
    @Volatile
    var answeredAt: Long? = null
        private set

    private suspend fun call(
        method: String,
        path: String,
        body: String? = null,
    ): String =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder().url(apiBase + path).header("Authorization", "Bearer $token").header("Accept", "application/json")
            when (method) {
                "GET" -> builder.get()
                "DELETE" -> builder.delete()
                else -> builder.post((body ?: "").toRequestBody(JSON_TYPE))
            }
            val response =
                try {
                    http.newCall(builder.build()).execute()
                } catch (e: IOException) {
                    throw InstapaperException(InstapaperProblem.Offline, e)
                }
            response.use { r ->
                val text =
                    try {
                        r.body.string()
                    } catch (e: IOException) {
                        throw InstapaperException(InstapaperProblem.Offline, e)
                    }
                answeredAt = r.headers.getDate("Date")?.time
                if (!r.isSuccessful) throw InstapaperException(problemForStatus(r.code))
                text
            }
        }

    companion object {
        const val API_BASE = "https://www.instapaper.com/api/2"
        const val PAGE_SIZE = 25
        private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()

        fun problemForStatus(code: Int): InstapaperProblem =
            when {
                code == 401 -> InstapaperProblem.SignedOut
                code == 403 -> InstapaperProblem.NotApproved
                code == 429 -> InstapaperProblem.RateLimited
                code in 400..499 -> InstapaperProblem.Invalid
                else -> InstapaperProblem.ServerError
            }

        /** The path and query for one page of one list. */
        fun listPath(
            view: InstapaperView,
            offset: Int,
            limit: Int,
        ): String {
            val query =
                buildList {
                    add("limit=$limit")
                    add("offset=$offset")
                    when (view) {
                        InstapaperView.Home -> add("section=home")
                        InstapaperView.Archive -> add("section=archive")
                        InstapaperView.Liked -> add("section=liked")
                        is InstapaperView.InFolder -> {
                            add("section=folder")
                            add("folder_id=${view.folderId}")
                        }
                        is InstapaperView.WithTag -> {
                            add("section=tag")
                            add("tag=" + URLEncoder.encode(view.name, "UTF-8"))
                        }
                    }
                }
            return "/bookmarks?" + query.joinToString("&")
        }

        private fun parseJson(text: String): Any? =
            try {
                Json.parse(text)
            } catch (e: Json.ParseException) {
                throw InstapaperException(InstapaperProblem.ServerError, e)
            }

        private fun Any?.asLong(): Long? = (this as? Number)?.toLong()

        fun parsePage(text: String): InstapaperPage {
            val root = parseJson(text) as? Map<*, *> ?: throw InstapaperException(InstapaperProblem.ServerError)
            val bookmarks = (root["bookmarks"] as? List<*>).orEmpty().mapNotNull(::parseBookmark)
            return InstapaperPage(bookmarks, (root["total"].asLong() ?: bookmarks.size.toLong()).toInt())
        }

        fun parseBookmark(value: Any?): InstapaperBookmark? {
            val map = value as? Map<*, *> ?: return null
            val id = map["id"].asLong() ?: return null
            return InstapaperBookmark(
                id = id,
                url = map["url"] as? String,
                title = (map["title"] as? String).orEmpty(),
                description = (map["description"] as? String).orEmpty(),
                time = map["time"].asLong() ?: 0L,
                liked = map["liked"] == true,
                archived = map["archived"] == true,
                folderId = map["folder_id"].asLong(),
                tags = (map["tags"] as? List<*>).orEmpty().mapNotNull(::parseTag),
                imageUrl = (map["image"] as? String)?.takeIf { it.startsWith("https://") },
                progress = (((map["progress"] as? Map<*, *>)?.get("percentage") as? Number)?.toFloat() ?: 0f).coerceIn(0f, 1f),
                progressAt = ((map["progress"] as? Map<*, *>)?.get("timestamp")).asLong() ?: map["progress_timestamp"].asLong() ?: 0L,
                privateSource = (map["private_source"] as? String)?.takeIf { it.isNotBlank() },
            )
        }

        /** A `since` page: `{"bookmarks": [...], "deleted_ids": [...]}`. */
        fun parseChanges(text: String): InstapaperChanges {
            val root = parseJson(text) as? Map<*, *> ?: throw InstapaperException(InstapaperProblem.ServerError)
            val bookmarks = (root["bookmarks"] as? List<*>).orEmpty()
            val deleted = (root["deleted_ids"] as? List<*>).orEmpty()
            return InstapaperChanges(bookmarks.mapNotNull(::parseBookmark), deleted.mapNotNull { it.asLong() }, bookmarks.size + deleted.size)
        }

        fun parseHighlight(value: Any?): InstapaperHighlight? {
            val map = value as? Map<*, *> ?: return null
            val id = map["id"].asLong() ?: return null
            return InstapaperHighlight(
                id = id,
                text = (map["text"] as? String).orEmpty(),
                note = (map["note"] as? String).orEmpty(),
                position = (map["position"].asLong() ?: 0L).toInt(),
                time = map["time"].asLong() ?: 0L,
            )
        }

        /** A list, bare or wrapped as {"highlights": [...]}. */
        fun parseHighlights(text: String): List<InstapaperHighlight> {
            val list =
                when (val root = parseJson(text)) {
                    is List<*> -> root
                    is Map<*, *> -> root["highlights"] as? List<*>
                    else -> null
                } ?: throw InstapaperException(InstapaperProblem.ServerError)
            return list.mapNotNull(::parseHighlight).filter { it.text.isNotBlank() }
        }

        fun parseTag(value: Any?): InstapaperTag? {
            val map = value as? Map<*, *> ?: return null
            val id = map["id"].asLong() ?: return null
            return InstapaperTag(id, (map["name"] as? String).orEmpty())
        }

        /** A list wrapped as {"tags": [...]}. */
        fun parseTagList(
            text: String,
            key: String,
        ): List<InstapaperTag> {
            val root = parseJson(text) as? Map<*, *> ?: throw InstapaperException(InstapaperProblem.ServerError)
            return (root[key] as? List<*>).orEmpty().mapNotNull(::parseTag)
        }

        fun parseFolder(value: Any?): InstapaperFolder? {
            val map = value as? Map<*, *> ?: return null
            val id = map["id"].asLong() ?: return null
            return InstapaperFolder(id, (map["title"] as? String).orEmpty(), (map["position"].asLong() ?: 0L).toInt())
        }

        /** A list wrapped as {"folders": [...]}, in the user's order. */
        fun parseFolderList(text: String): List<InstapaperFolder> {
            val root = parseJson(text) as? Map<*, *> ?: throw InstapaperException(InstapaperProblem.ServerError)
            return (root["folders"] as? List<*>).orEmpty().mapNotNull(::parseFolder).sortedBy { it.position }
        }
    }
}
