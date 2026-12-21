package to.wim.content.push

import to.wim.content.rssReaderApp
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/** Firebase's messages to this phone (#235): a poke that something was shared (with its preview), and new tokens. */
class SharedMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        // On Firebase's own thread, which waits: the phone may put the app away as soon as this returns.
        if (message.data["kind"] == "shared") runBlocking { rssReaderApp.push.received(SharedPreview.of(message.data)) }
    }

    override fun onNewToken(token: String) {
        val app = rssReaderApp
        app.appScope.launch { app.push.tokenChanged(token) }
    }
}
