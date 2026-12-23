package to.wim.content.data.db

import android.app.backup.BackupAgent
import android.app.backup.BackupDataInput
import android.app.backup.BackupDataOutput
import android.app.backup.FullBackupDataOutput
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.os.ParcelFileDescriptor
import java.io.EOFException
import java.io.File
import java.io.FileInputStream

/**
 * Android's backup to the user's Google account stops, without saying so, for an app with more than
 * 25 MB, which the texts of a few dozen feeds reach. So that backup gets a copy of the library small
 * enough to always go ([LibraryBackup]), in the place of the library itself (res/xml/data_extraction_rules.xml).
 * Copying to a new phone has no such limit and takes the library as it is.
 */
class LibraryBackupAgent : BackupAgent() {
    /** Called twice for a backup: to measure it, and to make it. */
    override fun onFullBackup(data: FullBackupDataOutput) {
        val copy = LibraryBackup.copyIn(filesDir)
        // Fails rather than going on without it: then the last backup, with the library, stays.
        if (data.transportFlags and FLAG_DEVICE_TO_DEVICE_TRANSFER == 0) {
            val library = getDatabasePath(LibraryDatabase.NAME)
            if (library.exists()) LibraryBackup.write(library, copy, LibraryBackup.room(data.quota))
        }
        try {
            super.onFullBackup(data)
        } finally {
            LibraryBackup.delete(copy)
        }
    }

    /** A backup made by version 6.19.10 or older holds the library itself, which the rules now keep out both ways. */
    override fun onRestoreFile(
        data: ParcelFileDescriptor,
        size: Long,
        destination: File?,
        type: Int,
        mode: Long,
        mtime: Long,
    ) {
        if (type != TYPE_FILE || destination == null || !LibraryBackup.isLibrary(destination, getDatabasePath(LibraryDatabase.NAME))) {
            super.onRestoreFile(data, size, destination, type, mode, mtime)
            return
        }
        destination.parentFile?.mkdirs()
        // Not closed: the next file comes from the same place.
        val input = FileInputStream(data.fileDescriptor)
        destination.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            var left = size
            while (left > 0) {
                val count = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
                if (count < 0) throw EOFException("The backup of the library ends too early")
                output.write(buffer, 0, count)
                left -= count
            }
        }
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

    /** Room for the copy in a backup of at most [quota] bytes: some is left for the settings and other files. */
    fun room(quota: Long): Long = (if (quota in 1..LIMIT) quota else LIMIT) / 10 * 8

    fun copyIn(filesDir: File): File = File(filesDir, "backup/library.db")

    /** Whether [file] is the database [library] or one of the files SQLite keeps next to it. */
    fun isLibrary(
        file: File,
        library: File,
    ): Boolean = file.parentFile == library.parentFile && file.name in names(library.name)

    private fun names(name: String) = listOf(name, "$name-wal", "$name-shm", "$name-journal")

    fun delete(database: File) {
        for (name in names(database.name)) File(database.parentFile, name).delete()
    }

    /** Makes [copy] from [library], at most [room] bytes when leaving out texts can do that. */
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
            // The tables need room of their own, and a text a little more than its length.
            for (part in listOf(70, 35, 0)) {
                for (statement in leaveOut(room / 100 * part)) database.execSQL(statement)
                database.execSQL("VACUUM")
                if (copy.length() <= room) break
            }
        }
    }

    /** A damaged file is left as it is: Android's own answer is to delete it. */
    private fun open(
        file: File,
        flags: Int,
    ): SQLiteDatabase = SQLiteDatabase.openDatabase(file.path, null, flags) { }

    /**
     * The statements that leave at most [texts] bytes of texts. What was synced goes first: a restored
     * library is combined with the account's anyway. The saved articles' texts stay longest, the feeds'
     * own before those from a website (a newsletter's text is nowhere else); then the feeds' newest
     * articles. The others keep their title and link, and get their text again when their feed is
     * refreshed or they are opened.
     */
    private fun leaveOut(texts: Long): List<String> =
        listOf(
            "DELETE FROM sync_rows",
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
            if (copy.renameTo(library)) return
        }
        delete(copy)
    }
}
