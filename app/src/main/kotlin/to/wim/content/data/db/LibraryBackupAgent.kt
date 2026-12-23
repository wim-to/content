package to.wim.content.data.db

import android.app.backup.BackupAgent
import android.app.backup.BackupDataInput
import android.app.backup.BackupDataOutput
import android.app.backup.FullBackupDataOutput
import android.content.Context
import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/**
 * Android's backup to the user's Google account stops, without saying so, for an app with more than
 * 25 MB, which the texts of a few dozen feeds reach. So that backup gets a copy of the library small
 * enough to always go ([LibraryBackup]), in the place of the library itself (res/xml/data_extraction_rules.xml).
 * Copying to a new phone has no such limit and takes the library as it is.
 */
class LibraryBackupAgent : BackupAgent() {
    /** Called twice for a backup: to measure it, and to make it. */
    override fun onFullBackup(data: FullBackupDataOutput) {
        // After a restore the copy is all there is until the app is opened, and this can come first.
        LibraryBackup.takeIn(this)
        val library = getDatabasePath(LibraryDatabase.NAME)
        val copy = LibraryBackup.copyIn(filesDir)
        val copied =
            data.transportFlags and FLAG_DEVICE_TO_DEVICE_TRANSFER != 0 ||
                !library.exists() ||
                try {
                    LibraryBackup.write(library, copy, LibraryBackup.room(data.quota))
                    true
                } catch (e: SQLiteException) {
                    LibraryBackup.delete(copy)
                    false
                }
        try {
            super.onFullBackup(data)
            // Without a copy (no space for it, say) the library itself. When that is too large Android stops
            // and keeps the last backup; an exception here would pass for a backup without a library.
            if (!copied) for (file in LibraryBackup.files(library)) fullBackupFile(file, data)
        } finally {
            if (library.exists()) LibraryBackup.delete(copy)
        }
    }

    /** Whether this restore already made place for its library. */
    private var madePlace = false

    /**
     * A restored library takes the place of one that is there, as Android's own restore does, never mixed
     * with its files. A backup made by version 6.19.10 or older, or without a copy, holds the library
     * itself, which the rules keep out both ways: that is written here.
     */
    override fun onRestoreFile(
        data: ParcelFileDescriptor,
        size: Long,
        destination: File?,
        type: Int,
        mode: Long,
        mtime: Long,
    ) {
        val library = getDatabasePath(LibraryDatabase.NAME)
        val whole = type == TYPE_FILE && destination != null && LibraryBackup.isLibrary(destination, library)
        val copy = type == TYPE_FILE && destination != null && LibraryBackup.isLibrary(destination, LibraryBackup.copyIn(filesDir))
        if ((whole || copy) && !madePlace) {
            LibraryBackup.delete(library)
            madePlace = true
        }
        if (destination == null || !whole) {
            super.onRestoreFile(data, size, destination, type, mode, mtime)
            return
        }
        // Not closed: the next file comes from the same place.
        LibraryBackup.receive(FileInputStream(data.fileDescriptor), size, destination)
    }

    // For the other kind of backup (key/value), which fullBackupOnly turns off.
    override fun onBackup(
        oldState: ParcelFileDescriptor?,
        data: BackupDataOutput?,
        newState: ParcelFileDescriptor?,
    ) = Unit

    override fun onRestore(
        data: BackupDataInput?,
        appVersionCode: Int,
        newState: ParcelFileDescriptor?,
    ) = Unit
}

/** The library's copy for Android's backup: everything of it, with only as many texts as fit. */
object LibraryBackup {
    /** What Android keeps for an app at most, when it doesn't say. */
    private const val LIMIT = 25L * 1024 * 1024

    /** What a byte of text takes at most: of short ones it isn't certain what is their own. */
    private const val MOST_PER_BYTE = 3.0

    /** Room for the copy in a backup of at most [quota] bytes: some is left for the settings and other files. */
    fun room(quota: Long): Long = (if (quota in 1..LIMIT) quota else LIMIT) / 10 * 8

    fun copyIn(filesDir: File): File = File(filesDir, "backup/library.db")

    /**
     * Whether [file] is the database [library] or one of the files SQLite keeps next to it. Android's restore
     * names them by their real place (`/data/data`), an app by a link to it (`/data/user/0`).
     */
    fun isLibrary(
        file: File,
        library: File,
    ): Boolean = file.name in names(library.name) && file.parentFile?.canonicalFile == library.parentFile?.canonicalFile

    /** What there is of [database]: its own file and those SQLite keeps next to it. */
    fun files(database: File): List<File> = names(database.name).map { File(database.parentFile, it) }.filter { it.exists() }

    private fun names(name: String) = listOf(name, "$name-wal", "$name-shm", "$name-journal")

    fun delete(database: File) {
        for (file in files(database)) file.delete()
    }

    /**
     * Writes the next [size] bytes of [input] to [file]. All of them are read, also when there is no space
     * to write them: Android waits for that, with the restore of every other app.
     */
    fun receive(
        input: InputStream,
        size: Long,
        file: File,
    ) {
        file.parentFile?.mkdirs()
        var output: OutputStream? =
            try {
                file.outputStream()
            } catch (e: IOException) {
                null
            }
        var whole = output != null
        val buffer = ByteArray(64 * 1024)
        var left = size
        while (left > 0) {
            val count = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
            if (count < 0) break
            left -= count
            try {
                output?.write(buffer, 0, count)
            } catch (e: IOException) {
                whole = false
                output = output.closeQuietly()
            }
        }
        output.closeQuietly()
        if (!whole || left > 0) file.delete()
    }

    private fun OutputStream?.closeQuietly(): OutputStream? {
        try {
            this?.close()
        } catch (e: IOException) {
            // Nothing more to do: the file goes.
        }
        return null
    }

    /**
     * Makes [copy] from [library], at most [room] bytes. What was synced goes first: a restored library is combined
     * with the account's anyway. Then texts, and only then the oldest articles themselves.
     */
    fun write(
        library: File,
        copy: File,
        room: Long,
    ) {
        copy.parentFile?.mkdirs()
        delete(copy)
        open(library, SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING).use {
            it.execSQL("VACUUM INTO ?", arrayOf(copy.path))
        }
        if (copy.length() <= room) return
        open(copy, SQLiteDatabase.OPEN_READWRITE).use { database ->
            database.execSQL("DELETE FROM sync_rows")
            database.execSQL("VACUUM")
            // Aims a little lower every time, as what a row takes is only known afterwards.
            for (part in listOf(97, 90, 80, 65, 50, 30)) {
                if (copy.length() <= room) break
                database.leaveOut(copy.length(), room / 100 * part)
                database.execSQL("VACUUM")
            }
        }
    }

    /** Leaves out what has to go for a database of [size] bytes to become one of [aim]. */
    private fun SQLiteDatabase.leaveOut(
        size: Long,
        aim: Long,
    ) {
        val savedTexts = number("SELECT COALESCE(SUM(LENGTH(CAST(html AS BLOB))), 0) FROM item_texts")
        val texts = savedTexts + number("SELECT COALESCE(SUM(LENGTH(CAST(html AS BLOB))), 0) FROM articles")
        // A text takes more than its length: SQLite leaves pages half empty.
        val perByte = if (texts == 0L) 1.0 else ((size - rowsLength()).toDouble() / texts).coerceIn(1.0, MOST_PER_BYTE)
        // Tens of thousands of articles are too much without their text too. Saved texts keep half the room then.
        val roomForRows = aim - minOf((savedTexts * perByte).toLong(), aim / 2)
        if (rowsLength() > roomForRows) {
            // Read marks can take more than everything else; the newest matter most.
            val articles = lengthOf("articles")
            val others = rowsLength() - articles - lengthOf("read_elsewhere")
            val roomForMarks = maxOf(aim / 4, roomForRows - others - articles)
            execSQL(leaveOutMarks(roomForMarks))
            val roomForArticles = (roomForRows - others - roomForMarks).coerceAtLeast(0)
            if (rowsLength() > roomForRows && articles > roomForArticles) {
                val count = number("SELECT COUNT(*) FROM articles")
                val gone = (count * (articles - roomForArticles) / articles + 1).coerceAtMost(count)
                for (statement in leaveOutArticles(gone)) execSQL(statement)
                execSQL(leaveOutMarks(roomForMarks))
            }
        }
        for (statement in leaveOutTexts(((aim - rowsLength()) / perByte).toLong().coerceAtLeast(0))) execSQL(statement)
    }

    /** About what the tables take without the texts in them. */
    private fun SQLiteDatabase.rowsLength(): Long =
        names("SELECT name FROM sqlite_master WHERE type = 'table'", 0).sumOf { lengthOf(it) }

    private fun SQLiteDatabase.names(
        query: String,
        column: Int,
    ): List<String> = rawQuery(query, null).use { buildList { while (it.moveToNext()) add(it.getString(column)) } }

    /** What is in a key or index is there twice. */
    private fun SQLiteDatabase.lengthOf(table: String): Long {
        val columns = names("PRAGMA table_info(`$table`)", 1) - "html"
        val indexed = listOf("key", "id", "url", "feedUrl", "name", "itemKey", "service", "source").filter { it in columns }
        val length = (columns + indexed).joinToString(" + ") { "COALESCE(LENGTH(CAST(`$it` AS BLOB)), 0)" }
        // Each row has some bytes of its own, and a page is never quite full.
        return number("SELECT COALESCE(SUM($length + 30), 0) FROM `$table`") * 115 / 100
    }

    private fun SQLiteDatabase.number(query: String): Long = DatabaseUtils.longForQuery(this, query, null)

    /** A damaged file is left as it is: Android's own answer is to delete it. */
    private fun open(
        file: File,
        flags: Int,
    ): SQLiteDatabase = SQLiteDatabase.openDatabase(file.path, null, flags) { }

    /**
     * The statements that take out the oldest [count] articles of the feeds. A read one leaves its mark, as when
     * its feed is removed (Library.removeFeed): it comes back read when the feed still has it.
     */
    private fun leaveOutArticles(count: Long): List<String> {
        val oldest = "rowid IN (SELECT rowid FROM articles ORDER BY COALESCE(publishedAt, fetchedAt), rowid LIMIT $count)"
        return listOf(
            "INSERT OR IGNORE INTO read_elsewhere (`key`, time) SELECT `key`, COALESCE(publishedAt, fetchedAt) FROM articles WHERE `read` = 1 AND $oldest",
            "DELETE FROM articles WHERE $oldest",
        )
    }

    /** The statement that leaves the newest read marks of articles that aren't in the library, about [length] bytes. */
    private fun leaveOutMarks(length: Long): String =
        "DELETE FROM read_elsewhere WHERE rowid IN (SELECT id FROM (SELECT rowid AS id, " +
            "SUM((2 * LENGTH(CAST(`key` AS BLOB)) + 45) * 115 / 100) OVER (ORDER BY time DESC, rowid ROWS UNBOUNDED PRECEDING) AS total FROM read_elsewhere) WHERE total > $length)"

    /**
     * The statements that leave at most [texts] bytes of texts. The saved articles' texts stay longest, the feeds'
     * own before those from a website (a newsletter's text is nowhere else); then the feeds' newest
     * articles. The others keep their title and link, and get their text again when their feed is
     * refreshed or they are opened.
     */
    private fun leaveOutTexts(texts: Long): List<String> =
        listOf(
            "DELETE FROM item_texts WHERE rowid IN (SELECT id FROM (SELECT rowid AS id, " +
                "SUM(LENGTH(CAST(html AS BLOB))) OVER (ORDER BY source <> 'feed', savedAt DESC, rowid ROWS UNBOUNDED PRECEDING) AS total FROM item_texts) WHERE total > $texts)",
            "UPDATE articles SET html = '' WHERE html <> '' AND rowid IN (SELECT id FROM (SELECT rowid AS id, " +
                "SUM(LENGTH(CAST(html AS BLOB))) OVER (ORDER BY COALESCE(publishedAt, fetchedAt) DESC, rowid ROWS UNBOUNDED PRECEDING) AS total FROM articles) " +
                "WHERE total > $texts - (SELECT COALESCE(SUM(LENGTH(CAST(html AS BLOB))), 0) FROM item_texts))",
        )

    /** Puts a library that Android restored from a backup in its place, before it is opened. */
    fun takeIn(context: Context) = takeIn(context.getDatabasePath(LibraryDatabase.NAME), copyIn(context.filesDir))

    fun takeIn(
        library: File,
        copy: File,
    ) {
        if (!copy.exists()) return
        if (!library.exists()) {
            library.parentFile?.mkdirs()
            // Never without it: it is the only one.
            copy.renameTo(library)
            return
        }
        delete(copy)
    }
}
