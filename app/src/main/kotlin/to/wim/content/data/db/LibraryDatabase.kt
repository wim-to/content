package to.wim.content.data.db

import android.content.Context
import androidx.room.AutoMigration
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.Upsert
import to.wim.content.data.Library
import to.wim.content.data.LibraryChanges
import to.wim.content.data.LibraryRows

/** The length of the longest text kept for an item. */
data class TextLength(
    val itemKey: String,
    val length: Int,
)

/** What changed in what this device last synced of the account's items, and their version. */
data class SyncedRows(
    val put: List<SyncRowRow>,
    val delete: List<String>,
    val version: Long,
)

/** Everything in the library tables, read in one transaction. */
data class LibraryTables(
    val folders: List<FolderRow>,
    val feeds: List<FeedRow>,
    val articles: List<ArticleRow>,
    val items: List<ItemRow>,
    val readElsewhere: List<ReadElsewhereRow> = emptyList(),
)

@Dao
abstract class LibraryDao {
    @Query("SELECT * FROM folders ORDER BY position")
    protected abstract suspend fun folders(): List<FolderRow>

    @Query("SELECT * FROM feeds ORDER BY position")
    protected abstract suspend fun feeds(): List<FeedRow>

    @Query("SELECT * FROM articles")
    protected abstract suspend fun articles(): List<ArticleRow>

    @Query("SELECT * FROM items")
    protected abstract suspend fun items(): List<ItemRow>

    @Query("SELECT * FROM read_elsewhere")
    protected abstract suspend fun readElsewhere(): List<ReadElsewhereRow>

    @Transaction
    open suspend fun read(): LibraryTables = LibraryTables(folders(), feeds(), articles(), items(), readElsewhere())

    @Query("UPDATE folders SET title = SUBSTR(title, 1, :name) WHERE LENGTH(title) > :name")
    protected abstract suspend fun shortenFolders(name: Int)

    @Query(
        "UPDATE feeds SET title = SUBSTR(title, 1, :name), siteUrl = CASE WHEN LENGTH(siteUrl) > :link THEN NULL ELSE siteUrl END, " +
            "iconUrl = CASE WHEN LENGTH(iconUrl) > :link THEN NULL ELSE iconUrl END WHERE LENGTH(title) > :name OR LENGTH(siteUrl) > :link OR LENGTH(iconUrl) > :link",
    )
    protected abstract suspend fun shortenFeeds(
        name: Int,
        link: Int,
    )

    @Query(
        "UPDATE items SET title = SUBSTR(title, 1, :name), description = SUBSTR(description, 1, :name), " +
            "imageUrl = CASE WHEN LENGTH(imageUrl) > :link THEN NULL ELSE imageUrl END WHERE LENGTH(title) > :name OR LENGTH(description) > :name OR LENGTH(imageUrl) > :link",
    )
    protected abstract suspend fun shortenItems(
        name: Int,
        link: Int,
    )

    /** For a library that can't be read: cuts what an earlier version stored at any length (LibraryRows does it now). */
    @Transaction
    open suspend fun shorten() {
        shortenFolders(Library.MAX_NAME_LENGTH)
        shortenFeeds(Library.MAX_NAME_LENGTH, Library.MAX_LINK_LENGTH)
        shortenItems(Library.MAX_NAME_LENGTH, Library.MAX_LINK_LENGTH)
    }

    @Query("DELETE FROM folders")
    protected abstract suspend fun clearFolders()

    @Query("DELETE FROM feeds")
    protected abstract suspend fun clearFeeds()

    @Query("DELETE FROM articles")
    protected abstract suspend fun clearArticles()

    @Query("DELETE FROM items")
    protected abstract suspend fun clearItems()

    @Query("DELETE FROM read_elsewhere")
    protected abstract suspend fun clearReadElsewhere()

    @Upsert
    protected abstract suspend fun upsertReadElsewhere(rows: List<ReadElsewhereRow>)

    @Query("DELETE FROM read_elsewhere WHERE `key` IN (:keys)")
    protected abstract suspend fun deleteReadElsewhere(keys: List<String>)

    @Upsert
    protected abstract suspend fun upsertFolders(rows: List<FolderRow>)

    @Upsert
    protected abstract suspend fun upsertFeeds(rows: List<FeedRow>)

    @Upsert
    protected abstract suspend fun upsertArticles(rows: List<ArticleRow>)

    @Upsert
    protected abstract suspend fun upsertItems(rows: List<ItemRow>)

    @Query("UPDATE articles SET read = :read WHERE `key` IN (:keys)")
    protected abstract suspend fun markArticles(
        keys: List<String>,
        read: Boolean,
    )

    @Query("DELETE FROM articles WHERE `key` IN (:keys)")
    protected abstract suspend fun deleteArticles(keys: List<String>)

    @Query("DELETE FROM items WHERE `key` IN (:keys)")
    protected abstract suspend fun deleteItems(keys: List<String>)

    @Query("DELETE FROM item_texts WHERE itemKey IN (:keys)")
    protected abstract suspend fun deleteTexts(keys: List<String>)

    /** Instapaper's own texts, kept before #134: Reader always reads its own text now. */
    @Query("DELETE FROM item_texts WHERE source = 'instapaper'")
    abstract suspend fun deleteServiceTexts()

    @Query("SELECT itemKey, MAX(LENGTH(html)) AS length FROM item_texts GROUP BY itemKey")
    abstract suspend fun textLengths(): List<TextLength>

    @Query("SELECT html FROM item_texts WHERE itemKey = :itemKey AND source = :source")
    abstract suspend fun text(
        itemKey: String,
        source: String,
    ): String?

    @Upsert
    abstract suspend fun putText(row: ItemTextRow)

    @Query("SELECT value FROM meta WHERE name = :name")
    abstract suspend fun meta(name: String): String?

    @Upsert
    abstract suspend fun putMeta(row: MetaRow)

    /** Writes what changed between two libraries, all or nothing. */
    @Transaction
    open suspend fun write(changes: LibraryChanges) {
        changes.folders?.let { folders ->
            clearFolders()
            upsertFolders(folders.mapIndexed(LibraryRows::folder))
        }
        changes.feeds?.let { feeds ->
            clearFeeds()
            upsertFeeds(feeds.mapIndexed(LibraryRows::feed))
        }
        changes.deletedArticles.chunked(CHUNK).forEach { deleteArticles(it) }
        changes.articles.chunked(CHUNK).forEach { upsertArticles(it.map(LibraryRows::article)) }
        changes.readMarks.entries.groupBy({ it.value }, { it.key }).forEach { (read, keys) -> keys.chunked(CHUNK).forEach { markArticles(it, read) } }
        changes.deletedItems.chunked(CHUNK).forEach {
            deleteItems(it)
            deleteTexts(it)
        }
        changes.items.chunked(CHUNK).forEach { upsertItems(it.map(LibraryRows::item)) }
        changes.deletedReadElsewhere.chunked(CHUNK).forEach { deleteReadElsewhere(it) }
        changes.readElsewhere.entries.chunked(CHUNK).forEach { batch -> upsertReadElsewhere(batch.map { ReadElsewhereRow(it.key, it.value) }) }
    }

    @Query("SELECT * FROM sync_rows")
    abstract suspend fun syncRows(): List<SyncRowRow>

    @Upsert
    protected abstract suspend fun upsertSyncRows(rows: List<SyncRowRow>)

    @Query("DELETE FROM sync_rows WHERE `key` IN (:keys)")
    protected abstract suspend fun deleteSyncRows(keys: List<String>)

    @Query("DELETE FROM sync_rows")
    protected abstract suspend fun clearSyncRows()

    @Query("SELECT * FROM service_rows WHERE service = :service")
    abstract suspend fun serviceRows(service: String): List<ServiceRowRow>

    @Upsert
    protected abstract suspend fun upsertServiceRows(rows: List<ServiceRowRow>)

    @Query("DELETE FROM service_rows WHERE service = :service AND itemKey IN (:keys)")
    protected abstract suspend fun deleteServiceRows(
        service: String,
        keys: List<String>,
    )

    @Query("DELETE FROM service_rows WHERE service = :service")
    protected abstract suspend fun clearServiceRows(service: String)

    @Query("DELETE FROM meta WHERE name = :name")
    protected abstract suspend fun deleteMeta(name: String)

    /** Stores what changed of a service's state, all or nothing; a null cursor forgets the service. */
    @Transaction
    open suspend fun writeServiceRows(
        service: String,
        put: List<ServiceRowRow>,
        delete: List<String>,
        cursor: String?,
        /** Where its folders came from there (#145), when that changed. */
        origins: String? = null,
        /** What became of the highlights copied there (#164), when that changed. */
        highlights: String? = null,
    ) {
        if (cursor == null) {
            clearServiceRows(service)
            deleteMeta("$service-cursor")
            deleteMeta("$service-origins")
            deleteMeta("$service-highlights")
            deleteMeta("$service-user")
            return
        }
        delete.chunked(CHUNK).forEach { deleteServiceRows(service, it) }
        put.chunked(CHUNK).forEach { upsertServiceRows(it) }
        putMeta(MetaRow("$service-cursor", cursor))
        if (origins != null) putMeta(MetaRow("$service-origins", origins))
        if (highlights != null) putMeta(MetaRow("$service-highlights", highlights))
    }

    /** Forgets everything that was synced with the account. */
    @Transaction
    open suspend fun clearSynced() {
        clearSyncRows()
        deleteMeta(ITEMS_VERSION)
        deleteMeta(SYNC_BASE)
    }

    /** Stores what changed in the synced rows and the items version, all or nothing. */
    @Transaction
    open suspend fun writeSyncRows(
        put: List<SyncRowRow>,
        delete: List<String>,
        version: Long,
    ) {
        delete.chunked(CHUNK).forEach { deleteSyncRows(it) }
        put.chunked(CHUNK).forEach { upsertSyncRows(it) }
        putMeta(MetaRow(ITEMS_VERSION, version.toString()))
    }

    /**
     * Writes a change to the library with what was synced along with it, all or nothing: apart, an
     * app that is closed in between would take what came in for its own change next time.
     */
    @Transaction
    open suspend fun writeWith(
        changes: LibraryChanges,
        items: SyncedRows?,
        base: String?,
    ) {
        write(changes)
        if (items != null) writeSyncRows(items.put, items.delete, items.version)
        if (base != null) putMeta(MetaRow(SYNC_BASE, base))
    }

    /** Replaces everything (moving the old files in), and records [name] so it happens once. */
    @Transaction
    open suspend fun replaceAll(
        changes: LibraryChanges,
        name: String,
    ) {
        clearFolders()
        clearFeeds()
        clearArticles()
        clearItems()
        clearReadElsewhere()
        write(changes)
        putMeta(MetaRow(name, "1"))
    }

    companion object {
        /** SQLite allows at most 999 values in one statement. */
        private const val CHUNK = 500

        /** The account's items version this device last synced to. */
        const val ITEMS_VERSION = "items-version"

        /** The account's document as this device last saved or read it, with its version (sync/SyncManager.kt). */
        const val SYNC_BASE = "sync-base"

        /** The id of the account this library belongs to; backed up with it. */
        const val OWNER = "owner"
    }
}

@Database(
    entities = [
        FolderRow::class, FeedRow::class, ArticleRow::class, ItemRow::class, ItemTextRow::class, MetaRow::class, ReadElsewhereRow::class,
        SyncRowRow::class, ServiceRowRow::class,
    ],
    // 2 added read_elsewhere and sync_rows (per-item sync, #106); 3 service_rows (#109).
    // 6 gave feeds their tags (#187); 8 items their unread mark (newsletters from Instapaper);
    // 9 articles their author's website (a newsletter's sender).
    version = 9,
    exportSchema = true,
    autoMigrations = [AutoMigration(from = 1, to = 2), AutoMigration(from = 2, to = 3), AutoMigration(from = 3, to = 4), AutoMigration(from = 4, to = 5), AutoMigration(from = 5, to = 6), AutoMigration(from = 6, to = 7), AutoMigration(from = 7, to = 8), AutoMigration(from = 8, to = 9)],
)
abstract class LibraryDatabase : RoomDatabase() {
    abstract fun dao(): LibraryDao

    companion object {
        const val NAME = "library.db"

        fun open(context: Context): LibraryDatabase {
            LibraryBackup.takeIn(context)
            return Room.databaseBuilder(context.applicationContext, LibraryDatabase::class.java, NAME).build()
        }
    }
}
