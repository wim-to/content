package to.wim.content.data.db

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.nio.file.Files

class LibraryBackupTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val megabyte = 1024L * 1024

    private fun file(path: String) = File(folder.root, path).apply { parentFile?.mkdirs() }

    @Test
    fun `the copy stays well under what Android backs up`() {
        assertTrue(LibraryBackup.room(25 * megabyte) in 19 * megabyte..20 * megabyte)
        // Android doesn't say, or more than it really keeps; or less.
        assertEquals(LibraryBackup.room(25 * megabyte), LibraryBackup.room(-1))
        assertEquals(LibraryBackup.room(25 * megabyte), LibraryBackup.room(Long.MAX_VALUE))
        assertTrue(LibraryBackup.room(10 * megabyte) <= 8 * megabyte)
    }

    @Test
    fun `an older backup's library is known by its place and name`() {
        val library = file("databases/library.db")
        assertTrue(LibraryBackup.isLibrary(file("databases/library.db"), library))
        assertTrue(LibraryBackup.isLibrary(file("databases/library.db-wal"), library))
        assertFalse(LibraryBackup.isLibrary(file("databases/other.db"), library))
        assertFalse(LibraryBackup.isLibrary(file("files/backup/library.db"), library))
        // The app reaches its own files through a link.
        Files.createSymbolicLink(File(folder.root, "user").toPath(), folder.root.toPath())
        assertTrue(LibraryBackup.isLibrary(library, File(folder.root, "user/databases/library.db")))
    }

    @Test
    fun `a restored file is read to its end, also when it can't be written`() {
        val stream = "library, next file".byteInputStream()
        LibraryBackup.receive(stream, 7, file("databases/library.db"))
        assertEquals("library", file("databases/library.db").readText())
        assertEquals(", next file", stream.readBytes().decodeToString())

        // A folder in its place, as if there is no space.
        val rest = "library, next file".byteInputStream()
        file("databases/taken/inside").writeText("")
        LibraryBackup.receive(rest, 7, file("databases/taken"))
        assertEquals(", next file", rest.readBytes().decodeToString())

        // Half a library is none.
        LibraryBackup.receive("lib".byteInputStream(), 7, file("databases/library.db"))
        assertFalse(file("databases/library.db").exists())
    }

    @Test
    fun `a restored copy becomes the library, never in the place of one that is there`() {
        val library = file("databases/library.db")
        val copy = LibraryBackup.copyIn(folder.root)
        LibraryBackup.takeIn(library, copy)
        assertFalse(library.exists())

        file("backup/library.db").writeText("restored")
        LibraryBackup.takeIn(library, copy)
        assertEquals("restored", library.readText())
        assertFalse(copy.exists())

        // Left behind by a backup that was cut off.
        copy.writeText("left behind")
        file("backup/library.db-journal").writeText("")
        LibraryBackup.takeIn(library, copy)
        assertEquals("restored", library.readText())
        assertEquals(emptyList<String>(), copy.parentFile?.list()?.toList())
    }
}
