package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** testdata/addresses.txt holds for both apps: the web app's test/addresses.test.ts reads it too. */
class WebAddressTest {
    @Test
    fun `writes addresses as browsers do`() {
        val lines = File("../testdata/addresses.txt").readLines().filterNot { it.startsWith("#") || it.isBlank() }
        assertTrue(lines.size > 20)
        for (line in lines) {
            val (base, link, expected) = line.split(" | ")
            assertEquals(line, expected.takeIf { it != "-" }, WebAddress.resolve(base, link))
        }
    }
}
