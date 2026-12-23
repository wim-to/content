package to.wim.content.ui.feeds

import to.wim.content.data.Folder

/** What the topic chips in the Add feed and Organise sheets (#307, #314) can do with the topics; each is stored at once. */
class TopicEditActions(
    val onNew: (title: String, icon: String) -> Unit,
    /** A new name or icon; null: not changed, so what another device changed meanwhile stays. */
    val onEdit: (topic: Folder, title: String?, icon: String?) -> Unit,
    /** Calls [removed] once it is gone; it stays when the text of its saved newsletters couldn't be stored. */
    val onRemove: (topic: Folder, removed: () -> Unit) -> Unit,
    val onReorder: (ids: List<String>) -> Unit,
)
