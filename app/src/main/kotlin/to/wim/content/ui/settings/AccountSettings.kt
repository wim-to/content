package to.wim.content.ui.settings

import androidx.compose.runtime.LaunchedEffect
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.relocation.BringIntoViewRequester
import android.Manifest
import android.content.pm.PackageManager
import android.text.format.DateUtils
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import coil3.compose.SubcomposeAsyncImage
import to.wim.content.R
import to.wim.content.sync.AccountState
import to.wim.content.sync.Gravatar
import to.wim.content.sync.SignInQuestion
import to.wim.content.sync.SyncProblem
import to.wim.content.sync.LinkSent
import to.wim.content.sync.SyncStatus
import to.wim.content.ui.ExternalApps
import to.wim.content.ui.home.rememberFolderIconPainter
import to.wim.content.ui.theme.SettingItem
import to.wim.content.ui.theme.SettingsBlock
import to.wim.content.ui.theme.SettingsSection
import to.wim.content.ui.theme.SwitchSetting
import to.wim.content.ui.theme.Tile
import to.wim.content.ui.theme.TileItem

/**
 * The Content account (#166, docs/account.md): sign in with an emailed link; it syncs feeds, read
 * articles, Saved and settings. Instapaper is only a connected service (#215). Signed in: who (the email
 * address with its Gravatar picture and name, #234), how sync is doing, Sync now, Add email address (an account
 * opened with Instapaper), Sign out, Sign out other devices and Delete synced data. Shown once the stored sign-in is known.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AccountSection(
    state: AccountState,
    status: SyncStatus,
    /** The name on the address's Gravatar profile (#234), shown above the address. */
    name: String? = null,
    /** Notify me when something is shared with me (#235): on or off, null when the build has no notifications. */
    notifyShared: Boolean? = null,
    /** Turns it on or off; the result says whether that worked. */
    onNotifyShared: (Boolean, (Boolean) -> Unit) -> Unit = { _, _ -> },
    lastSyncedAt: Long?,
    onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit,
    onSyncNow: () -> Unit,
    onSignOut: () -> Unit,
    onSignOutOthers: () -> Unit,
    onDeleteData: () -> Unit,
    showImages: Boolean = true,
) {
    if (state is AccountState.Loading) return
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var confirmOthers by rememberSaveable { mutableStateOf(false) }
    Column {
    // Signed out, the first row already says "Content account".
    SettingsSection(title = if (state is AccountState.SignedIn) stringResource(R.string.account_title) else null) {
        if (state !is AccountState.SignedIn) {
            TileItem(
                title = stringResource(R.string.account_title),
                leading = { Icon(painterResource(R.drawable.ic_cloud_sync), contentDescription = null) },
            )
            EmailLinkForm(R.string.account_email_send, onSendLink)
            WebAppRow()
            return@SettingsSection
        }
        val email = state.session.email
        val signedOutThere = (status as? SyncStatus.Failed)?.problem == SyncProblem.SignedOut
        Tile {
        ListItem(
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            headlineContent = { Text(name?.takeIf { it.isNotBlank() } ?: email ?: stringResource(R.string.account_title), style = MaterialTheme.typography.titleMedium) },
            // With a name, the address goes under it.
            overlineContent = if (email != null && !name.isNullOrBlank()) ({ Text(email) }) else null,
            supportingContent = {
                when {
                    status is SyncStatus.Syncing -> Text(stringResource(R.string.sync_syncing))
                    status is SyncStatus.Failed -> Text(stringResource(status.problem.messageRes()), color = MaterialTheme.colorScheme.error)
                    lastSyncedAt != null ->
                        Text(
                            stringResource(
                                R.string.sync_last,
                                DateUtils.getRelativeTimeSpanString(lastSyncedAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString(),
                            ),
                        )
                    else -> Text(stringResource(R.string.sync_never))
                }
            },
            leadingContent = {
                // The Gravatar picture of the address, if it has one; else the cloud.
                val cloud: @Composable () -> Unit = { Icon(painterResource(R.drawable.ic_cloud_sync), contentDescription = null) }
                if (email != null && showImages) {
                    SubcomposeAsyncImage(
                        model = Gravatar.url(email),
                        contentDescription = null,
                        loading = { cloud() },
                        error = { cloud() },
                        modifier = Modifier.size(40.dp).clip(CircleShape),
                    )
                } else {
                    cloud()
                }
            },
        )
        }
        // Signed out on another device: the way back in is right here, as on the web.
        if (signedOutThere) EmailLinkForm(R.string.account_email_send, onSendLink)
        SettingsBlock {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!signedOutThere) {
                    FilledTonalButton(onClick = onSyncNow, enabled = status !is SyncStatus.Syncing) { Text(stringResource(R.string.sync_now)) }
                }
                TextButton(onClick = onSignOut) { Text(stringResource(R.string.account_sign_out)) }
                if (!signedOutThere) {
                    TextButton(onClick = { confirmOthers = true }) { Text(stringResource(R.string.account_sign_out_others)) }
                }
                if (!signedOutThere) {
                    TextButton(
                        onClick = { confirmDelete = true },
                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    ) { Text(stringResource(R.string.account_delete_data)) }
                }
            }
        }
        if (notifyShared != null) NotifySharedSwitch(notifyShared, onNotifyShared)
        if (email == null && !signedOutThere) {
            // Opened with Instapaper: an address added once opens the same account.
            TileItem(
                title = stringResource(R.string.account_add_email),
            )
            EmailLinkForm(R.string.account_email_send, onSendLink)
        }
        WebAppRow()
    }
    // What the account does, or what adding an address does, as footer text under the group.
    if (state !is AccountState.SignedIn) {
        SettingsExplanation(R.string.account_summary)
    } else if (state.session.email == null) {
        SettingsExplanation(R.string.account_add_email_summary)
    }
    }
    if (confirmOthers) {
        AlertDialog(
            onDismissRequest = { confirmOthers = false },
            title = { Text(stringResource(R.string.account_sign_out_others)) },
            text = { Text(stringResource(R.string.account_sign_out_others_confirm)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmOthers = false
                        onSignOutOthers()
                    },
                ) { Text(stringResource(R.string.account_sign_out)) }
            },
            dismissButton = { TextButton(onClick = { confirmOthers = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(stringResource(R.string.account_delete_data)) },
            text = { Text(stringResource(R.string.account_delete_confirm)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmDelete = false
                        onDeleteData()
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

/** Asks before a sign-in link nobody asked for here signs in, or one replaces this device's library with that account's. */
@Composable
fun SignInQuestionDialog(
    question: SignInQuestion,
    onAnswer: (Boolean) -> Unit,
) {
    AlertDialog(
        onDismissRequest = { onAnswer(false) },
        title = { Text(stringResource(R.string.account_question_title, question.email)) },
        text = {
            Text(
                when (question.replaces) {
                    null -> stringResource(if (question.empty) R.string.account_question_empty else R.string.account_question_adds)
                    "" -> stringResource(R.string.account_question_replaces_other)
                    else -> stringResource(R.string.account_question_replaces, question.replaces)
                },
            )
        },
        confirmButton = { TextButton(onClick = { onAnswer(true) }) { Text(stringResource(R.string.newsletter_own_sign_in)) } },
        dismissButton = { TextButton(onClick = { onAnswer(false) }) { Text(stringResource(R.string.action_cancel)) } },
    )
}

@StringRes
private fun SyncProblem.messageRes(): Int =
    when (this) {
        SyncProblem.Offline -> R.string.sync_failed_offline
        SyncProblem.SignedOut -> R.string.sync_failed_signed_out
        SyncProblem.ServerError -> R.string.sync_failed_server
        SyncProblem.UnreadableFile -> R.string.sync_failed_file
        SyncProblem.NotSetUp -> R.string.sync_failed_setup
        SyncProblem.Storage -> R.string.sync_failed_storage
    }

/** An email address and a button that emails a link to it; then says to open the email. */
@Composable
private fun EmailLinkForm(
    @StringRes button: Int,
    onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit,
) {
    SettingsBlock { EmailLinkFields(button, onSendLink) }
}

/**
 * The address field, the button that emails a sign-in link, and what happened (sent to …, or
 * couldn't be sent). Settings › Account and the welcome screen use it (#166).
 */
@Composable
fun EmailLinkFields(
    @StringRes button: Int,
    onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit,
    modifier: Modifier = Modifier,
    /** As wide as the field: on a centred page, where a button at the left looks lost. */
    wideButton: Boolean = false,
) {
    var email by rememberSaveable { mutableStateOf("") }
    // Not kept: the answer goes to the screen that asked, so a new one would wait forever.
    var sending by remember { mutableStateOf(false) }
    var sentTo by rememberSaveable { mutableStateOf<String?>(null) }
    var failed by rememberSaveable { mutableStateOf<LinkSent?>(null) }
    val valid = EMAIL.matches(email.trim())
    val send = {
        sending = true
        failed = null
        sentTo = null
        val to = email.trim()
        onSendLink(to) { result ->
            sending = false
            if (result == LinkSent.Sent) sentTo = to else failed = result
        }
    }
    // On a low screen the answer would be under the edge.
    val answer = remember { BringIntoViewRequester() }
    LaunchedEffect(sentTo, failed) { if (sentTo != null || failed != null) answer.bringIntoView() }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = email,
            onValueChange = {
                email = it
                failed = null
            },
            label = { Text(stringResource(R.string.account_email)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { if (valid && !sending) send() }),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(enabled = valid && !sending, onClick = send, modifier = if (wideButton) Modifier.fillMaxWidth() else Modifier) { Text(stringResource(button), textAlign = TextAlign.Center) }
        sentTo?.let { Text(stringResource(R.string.account_email_sent, it), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.bringIntoViewRequester(answer).semantics { liveRegion = LiveRegionMode.Polite }) }
        failed?.let {
            val text = if (it == LinkSent.TooSoon) R.string.account_email_too_soon else R.string.account_email_failed
            Text(
                stringResource(text),
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.bringIntoViewRequester(answer).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}

private val EMAIL = Regex("""^[^\s@]+@[^\s@]+\.[^\s@]+$""")

/**
 * Notify me when something is shared with me (#235). Turning it on asks Android's permission first
 * (Android 13 and later); refused, it says where to allow it.
 */
@Composable
private fun NotifySharedSwitch(
    on: Boolean,
    onChange: (Boolean, (Boolean) -> Unit) -> Unit,
) {
    val context = LocalContext.current
    var busy by remember { mutableStateOf(false) }
    var denied by remember { mutableStateOf(false) }
    val turnOn = {
        busy = true
        onChange(true) { busy = false }
    }
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            denied = !granted
            if (granted) turnOn()
        }
    SwitchSetting(
        title = stringResource(R.string.notify_shared_setting),
        summary = null,
        checked = on,
        warning = if (denied) stringResource(R.string.notify_shared_denied) else null,
        onCheckedChange = { value ->
            // While the last change is still being sent, a tap does nothing.
            if (!busy) {
                denied = false
                when {
                    !value -> {
                        busy = true
                        onChange(false) { busy = false }
                    }
                    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED -> turnOn()
                    else -> permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        },
    )
}

/** The web app (content.wim.to): the same account on a computer. Tapping it opens it in the browser. */
@Composable
private fun WebAppRow() {
    val context = LocalContext.current
    SettingItem(
        title = stringResource(R.string.account_web_title),
        summary = stringResource(R.string.account_web_summary),
        icon = rememberFolderIconPainter("computer"),
        trailing = { Icon(painterResource(R.drawable.ic_open_in_new), contentDescription = null) },
        onClick = { ExternalApps.openLink(context, WEB_APP_URL) },
    )
}

private const val WEB_APP_URL = "https://content.wim.to"
