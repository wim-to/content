package to.wim.content.data

import android.content.Context
import android.content.ContextWrapper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.nio.file.Files

class DamagedSettingsTest {
    @Test
    fun `a damaged settings file can be used again, and says its settings were lost`() =
        runBlocking {
            val dir = Files.createTempDirectory("settings").toFile()
            val context =
                object : ContextWrapper(null) {
                    override fun getApplicationContext(): Context = this

                    override fun getFilesDir(): File = dir
                }
            File(dir, "datastore").mkdirs()
            File(dir, "datastore/settings.preferences_pb").writeBytes(ByteArray(300) { 0x7f })
            val store = SettingsStore(context, CoroutineScope(SupervisorJob() + Dispatchers.IO))
            assertEquals(SettingsStore.LOST, store.syncedBase())
            store.setThemeMode(ThemeMode.Dark)
            assertEquals(SettingsStore.LOST, store.syncedBase())
        }
}
