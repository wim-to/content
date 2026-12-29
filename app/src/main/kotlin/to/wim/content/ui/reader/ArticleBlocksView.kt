package to.wim.content.ui.reader

import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.geometry.Offset
import android.content.ClipData
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.contextmenu.builder.item
import androidx.compose.foundation.text.contextmenu.modifier.appendTextContextMenuComponents
import androidx.compose.foundation.text.contextmenu.modifier.filterTextContextMenuComponents
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.text.selection.rememberSelectionState
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.fromHtml
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import coil3.compose.AsyncImage
import kotlinx.coroutines.launch
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import to.wim.content.ui.theme.InTextDirection
import to.wim.content.R
import to.wim.content.data.Mark
import to.wim.content.feed.ArticleBlock
import to.wim.content.feed.EmbedKind
import to.wim.content.feed.TextLayout
import to.wim.content.feed.hits
import to.wim.content.ui.ExternalApps

/**
 * The article's main picture above the title, 16:9. Disappears when it can't be loaded. Tapping it
 * shows it whole, full screen, to zoom in ([ImageViewer]).
 */
@Composable
fun HeroImage(url: String) {
    var failed by remember(url) { mutableStateOf(false) }
    var open by remember(url) { mutableStateOf(false) }
    if (failed) return
    if (open) ImageViewer(url, null) { open = false }
    AsyncImage(
        model = url,
        contentDescription = stringResource(R.string.reader_image_view),
        contentScale = ContentScale.Crop,
        onError = { failed = true },
        modifier =
            Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(MaterialTheme.shapes.large)
                .background(MaterialTheme.colorScheme.surfaceContainerHighest)
                .clickable(onClickLabel = stringResource(R.string.reader_image_view), role = Role.Image) { open = true },
    )
}

/**
 * Highlights in the reader (#102): each paragraph's marks, and what selecting text and tapping a mark
 * do. Null where the text can't be highlighted.
 */
class Highlighting(
    val marks: Map<Int, List<Mark>>,
    /** Text selected in paragraph [Int] was highlighted, with a note to write when the Boolean is true. */
    val onCreate: (Int, Selected, Boolean) -> Unit,
    /** A highlight was tapped. */
    val onOpen: (String) -> Unit,
)

/** Text selected in a paragraph, and where in it the word starts that the selection starts in. */
class Selected(
    val text: String,
    val from: Int,
)

/** A paragraph's place among the reader's paragraphs, for [Highlighting]. */
class Paragraph(
    val index: Int,
    val highlighting: Highlighting,
)

/** A paragraph's text as the reader shows it, for anchoring highlights (the same text [TextBlock] draws). */
fun paragraphText(html: String): String = AnnotatedString.fromHtml(html).trimmed().text

/**
 * A run of article text in the reader's style; links open through [onOpenLink]. With [paragraph],
 * its highlights are drawn and selecting text offers Highlight and Note.
 */
@Composable
fun TextBlock(
    html: String,
    style: TextStyle,
    links: TextLinkStyles,
    modifier: Modifier = Modifier,
    paragraph: Paragraph? = null,
    onOpenLink: (String) -> Unit,
) {
    val open by rememberUpdatedState(onOpenLink)
    val base =
        remember(html, links) {
            AnnotatedString
                .fromHtml(TextLayout.withCodeStyle(html), linkStyles = links) { link -> (link as? LinkAnnotation.Url)?.let { open(it.url) } }
                .trimmed()
        }
    MarkedText(base, style, modifier, paragraph)
}

/** [base] with its highlights and the menu over selected text, for [TextBlock], code and captions. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MarkedText(
    base: AnnotatedString,
    style: TextStyle,
    modifier: Modifier = Modifier,
    paragraph: Paragraph? = null,
    color: Color = Color.Unspecified,
    softWrap: Boolean = true,
) {
    val openHighlight by rememberUpdatedState(paragraph?.highlighting?.onOpen)
    val marks = paragraph?.let { it.highlighting.marks[it.index] }.orEmpty()
    val exactColor = HIGHLIGHT.copy(alpha = if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) 0.28f else 0.45f)
    val roughColor = HIGHLIGHT.copy(alpha = 0.18f)
    val text =
        remember(base, marks, paragraph == null) {
            if (paragraph == null) {
                base
            } else {
                buildAnnotatedString {
                    append(base)
                    // Each word knows its place: selected text comes without one, and the same words can be in it twice.
                    for (word in WORD.hits(base.text)) addStringAnnotation(PLACE, word.range.first.toString(), word.range.first, word.range.last + 1)
                    for (mark in marks) {
                        val start = mark.start.coerceIn(0, base.length)
                        val end = mark.end.coerceIn(start, base.length)
                        if (start == end) continue
                        addStyle(
                            SpanStyle(
                                background = if (mark.approximate) roughColor else exactColor,
                                textDecoration = if (mark.approximate) TextDecoration.Underline else null,
                            ),
                            start,
                            end,
                        )
                        addLink(LinkAnnotation.Clickable(mark.highlightId, MARK_STYLES) { openHighlight?.invoke(mark.highlightId) }, start, end)
                    }
                }
            }
        }
    if (text.isEmpty()) return
    if (paragraph == null) {
        SelectionContainer { Text(text, style = style, color = color, softWrap = softWrap, modifier = modifier) }
        return
    }
    // Highlight and Note come first in the menu over selected text (#251). Compose always puts its own
    // items first, so the whole menu is made here: Highlight, Note, Copy, Share, Select all, then the
    // apps that act on selected text (Translate, …), as Android offers them.
    val selection = rememberSelectionState()
    val highlightLabel = stringResource(R.string.highlight_action)
    val noteLabel = stringResource(R.string.note_title)
    val copyLabel = stringResource(android.R.string.copy)
    val shareLabel = stringResource(R.string.action_share)
    val selectAllLabel = stringResource(android.R.string.selectAll)
    val context = LocalContext.current
    val textApps = LocalTextApps.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val create by rememberUpdatedState(paragraph.highlighting.onCreate)
    val index = paragraph.index
    fun selected() = selection.selectedTexts.joinToString("") { it.text }

    fun selection(): Selected {
        val first = selection.selectedTexts.firstNotNullOfOrNull { part -> part.getStringAnnotations(PLACE, 0, part.length).minByOrNull { it.start } }
        return Selected(selected(), first?.item?.toIntOrNull() ?: 0)
    }
    SelectionContainer(
        selection,
        Modifier
            .filterTextContextMenuComponents { it.key is OwnMenuKey }
            .appendTextContextMenuComponents {
                item(HighlightKey, highlightLabel, R.drawable.ic_highlight) {
                    val selected = selection()
                    close()
                    selection.clear()
                    create(index, selected, false)
                }
                item(NoteKey, noteLabel, R.drawable.ic_edit_note) {
                    val selected = selection()
                    close()
                    selection.clear()
                    create(index, selected, true)
                }
                item(CopyKey, copyLabel) {
                    val text = selected()
                    close()
                    selection.clear()
                    scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(text, text))) }
                }
                item(ShareKey, shareLabel) {
                    val text = selected()
                    close()
                    ExternalApps.shareText(context, text, shareLabel)
                }
                item(SelectAllKey, selectAllLabel) { selection.selectAll() }
                for (app in textApps) {
                    item(ProcessTextKey(app.component.flattenToString()), app.label) {
                        val text = selected()
                        close()
                        ExternalApps.processText(context, app, text)
                    }
                }
            },
    ) { Text(text, style = style, color = color, softWrap = softWrap, modifier = modifier) }
}

private const val PLACE = "place"
private val WORD = Regex("""\S+""")

/** The apps that act on selected text (Translate, …), asked for once per article: that takes a moment. */
val LocalTextApps = staticCompositionLocalOf<List<ExternalApps.TextApp>> { emptyList() }

/** A highlight's colour: a marker yellow, thinner on the dark page so the light text on it reads (as the web app's). */
private val HIGHLIGHT = Color(0xFFFFD54F)

/** A highlight can be tapped but isn't a link: without a style of its own it would get a link's colour and underline. */
private val MARK_STYLES = TextLinkStyles(SpanStyle())

/** The menu's own items: everything else Compose would add is left out (see [TextBlock]). */
private interface OwnMenuKey

private object HighlightKey : OwnMenuKey

private object NoteKey : OwnMenuKey

private object CopyKey : OwnMenuKey

private object ShareKey : OwnMenuKey

private object SelectAllKey : OwnMenuKey

private data class ProcessTextKey(
    val component: String,
) : OwnMenuKey

/** A heading inside the article: bolder and, for h1 to h3, larger than the text. */
@Composable
fun HeadingBlock(
    block: ArticleBlock.Heading,
    style: TextStyle,
    links: TextLinkStyles,
    paragraph: Paragraph? = null,
    modifier: Modifier = Modifier,
    onOpenLink: (String) -> Unit,
) {
    val scale =
        when (block.level) {
            1, 2 -> 1.3f
            3 -> 1.15f
            else -> 1f
        }
    TextBlock(
        block.html,
        style.copy(fontSize = style.fontSize * scale, fontWeight = FontWeight.Bold, lineHeight = 1.3.em),
        links,
        modifier.padding(top = 8.dp).semantics { heading() },
        paragraph,
        onOpenLink,
    )
}

/** A quote: its paragraphs beside a bar in the theme colour. */
@Composable
fun QuoteBlock(
    block: ArticleBlock.Quote,
    style: TextStyle,
    links: TextLinkStyles,
    /** The first paragraph's place; the others follow it. */
    first: Paragraph? = null,
    onOpenLink: (String) -> Unit,
) {
    val barColor = MaterialTheme.colorScheme.primary
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier =
            Modifier
                .fillMaxWidth()
                .drawBehind {
                    val width = 3.dp.toPx()
                    drawRect(barColor, topLeft = Offset(if (layoutDirection == LayoutDirection.Rtl) size.width - width else 0f, 0f), size = Size(width, size.height))
                }
                .padding(start = 16.dp),
    ) {
        block.paragraphs.forEachIndexed { i, paragraph ->
            TextBlock(
                paragraph,
                style.copy(fontStyle = FontStyle.Italic, color = MaterialTheme.colorScheme.onSurfaceVariant),
                links,
                paragraph = first?.let { Paragraph(it.index + i, it.highlighting) },
                onOpenLink = onOpenLink,
            )
        }
    }
}

/** Code or other preformatted text: monospace, its own line breaks, scrolls sideways. */
@Composable
fun CodeBlock(
    block: ArticleBlock.Code,
    style: TextStyle,
    paragraph: Paragraph? = null,
) = CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
    // Code starts at the left, in every language.
    MarkedText(
        remember(block.text) { AnnotatedString(block.text) },
        style = style.copy(fontFamily = FontFamily.Monospace, fontSize = style.fontSize * 0.85f, lineHeight = 1.4.em),
        softWrap = false,
        paragraph = paragraph,
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(MaterialTheme.shapes.small)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                .horizontalScroll(rememberScrollState())
                .padding(12.dp),
    )
}

/** A list: each item behind its bullet or number, nested items further in. */
@Composable
fun ListBlockView(
    block: ArticleBlock.ListBlock,
    style: TextStyle,
    links: TextLinkStyles,
    /** The first item's place; the others follow it. */
    first: Paragraph? = null,
    onOpenLink: (String) -> Unit,
) {
    // As wide as the widest number ("100." with large text), so the text of all items lines up.
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val markerWidth =
        remember(block, style, density) {
            val widest = block.items.map { it.marker }.distinct().maxOfOrNull { measurer.measure(it, style, softWrap = false).size.width } ?: 0
            with(density) { maxOf(28.dp, widest.toDp() + 8.dp) }
        }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        block.items.forEachIndexed { i, item ->
            Row(Modifier.padding(start = (20 * minOf(item.depth - 1, DEEPEST_INDENT)).dp)) {
                Text(
                    item.marker,
                    style = style,
                    textAlign = TextAlign.End,
                    softWrap = false,
                    modifier = Modifier.width(markerWidth).padding(end = 8.dp).clearAndSetSemantics {},
                )
                TextBlock(item.html, style, links, Modifier.weight(1f), first?.let { Paragraph(it.index + i, it.highlighting) }, onOpenLink)
            }
        }
    }
}

/** A picture inside the article, full width, with its caption. Tapping it shows it full screen ([ImageViewer]). */
@Composable
fun InlineImage(
    url: String,
    caption: String?,
    alt: String?,
    /** The caption's place. */
    paragraph: Paragraph? = null,
) {
    var failed by remember(url) { mutableStateOf(false) }
    var open by remember(url) { mutableStateOf(false) }
    // Without its picture a caption says little, unless the reader marked something in it.
    if (failed) {
        if (caption != null && paragraph != null && !paragraph.highlighting.marks[paragraph.index].isNullOrEmpty()) Caption(caption, paragraph)
        return
    }
    if (open) ImageViewer(url, caption) { open = false }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        AsyncImage(
            model = url,
            contentDescription = alt ?: caption,
            contentScale = ContentScale.FillWidth,
            onError = { failed = true },
            modifier =
                Modifier
                    .fillMaxWidth()
                    .clip(MaterialTheme.shapes.medium)
                    .clickable(onClickLabel = stringResource(R.string.reader_image_view), role = Role.Image) { open = true },
        )
        if (caption != null) {
            Caption(caption, paragraph)
        }
    }
}

@Composable
private fun Caption(
    caption: String,
    paragraph: Paragraph?,
) = InTextDirection(caption) {
    MarkedText(remember(caption) { AnnotatedString(caption) }, MaterialTheme.typography.bodySmall, it, paragraph, MaterialTheme.colorScheme.onSurfaceVariant)
}

/**
 * Embedded content (a video, a post): an embed with a player shows that player straight away
 * ([EmbedPlayer], it plays when tapped), with a link to the service under it (the owner's choice,
 * 2026-11-02). One without a player is a card that opens [ArticleBlock.Embed.url] in its app or
 * the browser.
 */
@Composable
fun EmbedBlock(
    embed: ArticleBlock.Embed,
    showThumbnail: Boolean,
    onOpen: (String) -> Unit,
) {
    if (embed.player == null) {
        EmbedCard(embed, showThumbnail, onOpen = { onOpen(embed.url) })
        return
    }
    var asked by rememberSaveable(embed.player) { mutableStateOf(false) }
    if (embed.waits && !asked) {
        EmbedCard(embed, showThumbnail, onOpen = { asked = true })
        return
    }
    Column(Modifier.fillMaxWidth()) {
        EmbedPlayer(embed, showPreview = showThumbnail, onOpenLink = onOpen)
        val service = embed.kind.label
        if (service != null) {
            TextButton(
                onClick = { onOpen(embed.url) },
                modifier = Modifier.align(Alignment.End),
                contentPadding = ButtonDefaults.TextButtonWithIconContentPadding,
            ) {
                Icon(painterResource(R.drawable.ic_open_in_new), contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                Text(stringResource(R.string.embed_open_in, service), modifier = Modifier.padding(start = 8.dp))
            }
        }
    }
}

/**
 * The card of an embed without a player (a post, another site's iframe): a preview picture when
 * there is one, the service's name, and the site it opens.
 */
@Composable
private fun EmbedCard(
    embed: ArticleBlock.Embed,
    showThumbnail: Boolean,
    onOpen: () -> Unit,
) {
    val label =
        embed.kind.label
            ?: stringResource(if (embed.kind == EmbedKind.Video) R.string.embed_video else R.string.embed_other)
    val detail = embed.url.substringAfter("://").substringBefore('/')
    Surface(
        onClick = onOpen,
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            if (showThumbnail && embed.thumbnailUrl != null) {
                Box(contentAlignment = Alignment.Center) {
                    AsyncImage(
                        model = embed.thumbnailUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .aspectRatio(16f / 9f)
                                .background(MaterialTheme.colorScheme.surfaceContainerHighest),
                    )
                    Icon(
                        painter = painterResource(R.drawable.ic_play),
                        contentDescription = null,
                        tint = Color.White,
                        modifier =
                            Modifier
                                .size(56.dp)
                                .background(Color.Black.copy(alpha = 0.55f), CircleShape)
                                .padding(12.dp),
                    )
                }
            }
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(
                    painterResource(R.drawable.ic_open_in_new),
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                )
                Column(Modifier.weight(1f)) {
                    Text(label, style = MaterialTheme.typography.titleSmall)
                    Text(
                        detail,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/** Html → AnnotatedString keeps the leading and trailing line breaks of block elements. */
private fun AnnotatedString.trimmed(): AnnotatedString {
    val start = indexOfFirst { !it.isWhitespace() }
    if (start < 0) return AnnotatedString("")
    val end = indexOfLast { !it.isWhitespace() } + 1
    return subSequence(start, end)
}

/** Lists in lists move to the right up to here: further on no room would be left for their text. */
private const val DEEPEST_INDENT = 6
