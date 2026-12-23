package to.wim.content

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class FrenchTextTest {
    @Test
    fun `French punctuation never starts a line`() {
        val loose = Regex(""" [?!:;»](?=[\s<.)])|« """)
        val lines = File("src/main/res/values-fr/strings.xml").readLines()
        assertEquals(emptyList<String>(), lines.filter { '>' in it && loose.containsMatchIn(it.substringAfter('>')) })
    }
}
