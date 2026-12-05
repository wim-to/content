package to.wim.content.ui.reader

import android.graphics.Bitmap
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import to.wim.content.R
import to.wim.content.feed.SiteSignIns

/**
 * Signing in to a site you pay for (#180): the site's own page in a small browser, where you sign
 * in as usual. Done keeps the cookies the site set (for that site only, on this device), so its
 * articles load in full. Back leaves without keeping anything. The pages it opened are passed on
 * too ([onDone]'s visited), so Content knows where the site's sign-in starts and can renew it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SiteSignInScreen(
    url: String,
    onDone: (site: String, cookie: String?, visited: List<String>) -> Unit,
    onBack: () -> Unit,
) {
    val site = remember(url) { SiteSignIns.siteOf(url) ?: url }
    var current by remember { mutableStateOf(url) }
    // Every page the view opened, redirects included, in order: where signing in left the site and came back.
    val visited = remember { mutableListOf<String>() }

    fun visit(page: String) {
        if (visited.lastOrNull() != page) visited += page
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.site_sign_in_title, site)) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = stringResource(R.string.action_back)) }
                },
                actions = {
                    TextButton(onClick = {
                        val cookies = CookieManager.getInstance()
                        cookies.flush()
                        onDone(site, cookies.getCookie(current)?.takeIf { it.isNotBlank() } ?: cookies.getCookie(url), visited.toList())
                    }) { Text(stringResource(R.string.site_sign_in_done)) }
                },
            )
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            AndroidView(
                factory = { context ->
                    WebView(context).apply {
                        // Signing in needs the site's own scripts; this view shows only that site's pages.
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        CookieManager.getInstance().setAcceptCookie(true)
                        webViewClient =
                            object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(
                                    view: WebView,
                                    request: WebResourceRequest,
                                ): Boolean {
                                    if (request.isForMainFrame) visit(request.url.toString())
                                    return false
                                }

                                override fun onPageStarted(
                                    view: WebView,
                                    page: String,
                                    favicon: Bitmap?,
                                ) {
                                    visit(page)
                                }

                                override fun onPageFinished(
                                    view: WebView,
                                    page: String,
                                ) {
                                    current = page
                                }
                            }
                        loadUrl(url)
                    }
                },
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
    DisposableEffect(Unit) { onDispose { CookieManager.getInstance().flush() } }
}
