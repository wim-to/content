import { Archive, BookOpen, Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { app, useApp } from "@/lib/app";
import { normalizeUrl } from "@/lib/discovery";
import { t } from "@/lib/i18n";
import { isWebLink } from "@/lib/items";
import { topicNames } from "@/lib/topics";
import { choiceOf, emptyChoice, isArchived, tagChoices, withArchived, withoutTopic, withTag, withTopicRenamed, withTyped, type Place, type SaveChoice } from "@/lib/saveChoice";
import { savedFolders } from "@/lib/saved";
import { canConfirm } from "@/lib/sendTo";
import { Button } from "./ui/button";
import { cn } from "./ui/cn";
import { radioKeys } from "./ui/focus";
import { Dialog } from "./ui/dialog";
import { ConfirmRemove, RemoveButton } from "./ConfirmRemove";
import { TopicChips, chip, chipOn } from "./TopicChips";
import { Input } from "./ui/input";

/**
 * The one sheet for an article (#143, #304, #305), as on Android: Add link (nothing is saved until
 * Save, and Cancel saves nothing), just saved from the reader ("Saved to …"), or one saved before.
 * Headed Save while saving and Organise for one saved before; it doesn't send (#304; Share does).
 * In order: the address (Add link only), To read or Archive (To read to start with when saving; Save
 * shows its icon), the topics with Like in front, the note. Cancel at the bottom left, with Remove
 * next to it for an article saved before (it asks first); Save at the right. Cancel, or closing the
 * sheet, saves nothing; right after a save it takes the save back.
 */
/** A message under the sheet, with Open for a new save (its key). */
type Message = (text: string, openKey?: string) => void;

export function SaveSheet({ onMessage }: { onMessage: Message }) {
  const { sheet, library } = useApp();
  const item = sheet && sheet.kind !== "new" ? library.items.find((i) => i.key === sheet.key) : undefined;
  // Removed on another device meanwhile: a sheet that only stopped showing would keep the keyboard's shortcuts off.
  const gone = !!sheet && sheet.kind !== "new" && !item;
  useEffect(() => {
    if (gone) app.closeSheet();
  }, [gone]);
  if (!sheet || gone) return null;
  // A fresh state for every article the sheet opens on.
  return <Sheet key={sheet.kind === "new" ? "new" : `${sheet.kind}:${sheet.key}`} kind={sheet.kind} initial={item ? choiceOf(item) : emptyChoice} itemKey={item?.key ?? null} onMessage={onMessage} />;
}

function Sheet({
  kind,
  initial,
  itemKey,
  onMessage,
}: {
  kind: "new" | "justSaved" | "topics" | "note";
  initial: SaveChoice;
  itemKey: string | null;
  onMessage: Message;
}) {
  const { library } = useApp();
  // What it opened with, also when a sync changes the article meanwhile.
  const [opened] = useState(initial);
  const [choice, setChoice] = useState(opened);
  const [address, setAddress] = useState("");
  const [removingNote, setRemovingNote] = useState(false);
  const saved = kind !== "new";
  const typed = normalizeUrl(address);
  const link = typed && isWebLink(typed) ? typed : null;
  const name = (place: Place) => (place.kind === "toread" ? t("toRead") : place.kind === "archive" ? t("archiveTab") : place.name);
  const save = (picked: SaveChoice) => {
    const chosen = withTyped(picked, "", "", savedFolders(library));
    const savedTo = t("savedTo").replace("{place}", () => name(chosen.place));
    if (saved && itemKey) {
      if (JSON.stringify(chosen) !== JSON.stringify(opened)) app.organise(itemKey, chosen, opened);
      // Saved by the browser extension a moment ago: the message says where it went.
      if (kind === "justSaved") onMessage(savedTo);
    } else if (link) {
      const key = app.saveNew(link, chosen);
      if (!key) onMessage(t("addLinkInvalid"));
      else onMessage(savedTo, key);
    }
    app.closeSheet();
  };
  // Cancel, or closing the sheet, saves nothing: just saved, the save is taken back.
  const cancel = () => {
    if (kind === "justSaved" && itemKey) app.undoSave(itemKey);
    app.closeSheet();
  };
  // One sheet, headed for what it does: Save while saving, Organise for one saved before.
  const title = kind === "topics" ? t("tags") : kind === "note" ? t("note") : t("saveArticle");
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && cancel()}
      title={title}
      closeLabel={t("close")}
      cancel={t("cancel")}
      // A note there already: the trash can removes it, asking first (as on Android).
      headerAction={kind === "note" && initial.note.trim() ? <RemoveButton onClick={() => setRemovingNote(true)} /> : undefined}
      footer={
        <>
          {/* Just the word: To read or Archive is the choice above, with its own icons. */}
          <Button data-autofocus={kind === "justSaved" ? "" : undefined} onClick={() => save(choice)} disabled={!canConfirm(choice, saved || link !== null)}>
            {t("saveArticle")}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {kind === "new" ? (
          <Input autoFocus value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === "Enter" && link && save(choice)} placeholder={t("webAddress")} aria-label={t("webAddress")} type="url" inputMode="url" />
        ) : null}
        {kind === "topics" ? (
          <Topics choice={choice} setChoice={setChoice} withLike={false} />
        ) : kind === "note" ? (
          <NoteField choice={choice} setChoice={setChoice} autoFocus />
        ) : null}
        {/* Only sent: nothing of it is kept, so there is nothing to tag or note. */}
        {kind !== "topics" && kind !== "note" && choice.keep ? (
          <>
        {/* To read or Archive, above the topics: a tabs list, the web's look. */}
        <div role="radiogroup" onKeyDown={radioKeys} aria-label={t("saveArticle")} className="grid h-9 grid-cols-2 rounded-lg pointer-coarse:h-auto bg-muted p-[3px] text-muted-foreground">
          {[false, true].map((archive) => {
            const on = isArchived(choice) === archive;
            return (
              <button
                key={String(archive)}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => setChoice((c) => withArchived(c, archive))}
                className={cn("inline-flex h-full cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors", on ? "bg-card text-foreground shadow-sm" : "hover:text-foreground")}
              >
                {archive ? <Archive className="size-4 shrink-0" aria-hidden="true" /> : <BookOpen className="size-4 shrink-0" aria-hidden="true" />}
                {archive ? t("archiveTab") : t("toRead")}
              </button>
            );
          })}
        </div>
        <Section title={t("tags")}>
          <Topics choice={choice} setChoice={setChoice} withLike />
        </Section>
        <NoteField choice={choice} setChoice={setChoice} />
          </>
        ) : null}
      </div>
      <ConfirmRemove open={removingNote} title={t("noteRemoveTitle")} body={t("noteRemoveBody")} onConfirm={() => save({ ...choice, note: "" })} onClose={() => setRemovingNote(false)} />
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

type ChoiceProps = { choice: SaveChoice; setChoice: React.Dispatch<React.SetStateAction<SaveChoice>> };

/** The topics as chips; Like first while saving (in the reader Like is its own button). */
function Topics({ choice, setChoice, withLike }: ChoiceProps & { withLike: boolean }) {
  const { library } = useApp();
  const has = (name: string) => choice.tags.some((x) => x.trim().toLowerCase() === name.trim().toLowerCase());
  return (
    <TopicChips
      topics={library.folders}
      selected={(topic) => has(topic.title)}
      onToggle={(topic) => setChoice((c) => withTag(c, topic.title))}
      // A topic made here is on the article at once.
      onCreated={(_, title) => setChoice((c) => (c.tags.some((x) => x.toLowerCase() === title.toLowerCase()) ? c : { ...c, tags: [...c.tags, title] }))}
      onRenamed={(from, to) => setChoice((c) => withTopicRenamed(c, from, to))}
      onRemoved={(name) => setChoice((c) => withoutTopic(c, name))}
      // Its names that aren't topics (yet), as plain chips after the topics.
      extra={tagChoices(topicNames(library), choice.tags).filter((name) => !library.folders.some((f) => f.title.toLowerCase() === name.trim().toLowerCase()))}
      isExtraSelected={has}
      onToggleExtra={(name) => setChoice((c) => withTag(c, name))}
      leading={
        withLike ? (
          <button type="button" aria-pressed={choice.liked} onClick={() => setChoice((c) => ({ ...c, liked: !c.liked }))} className={cn(chip, choice.liked ? chipOn : "hover:bg-muted")}>
            <Heart className={cn("size-4", choice.liked && "fill-current")} aria-hidden="true" />
            {t("like")}
          </button>
        ) : undefined
      }
    />
  );
}

/** The note, a few lines to start with. */
function NoteField({ choice, setChoice, autoFocus }: ChoiceProps & { autoFocus?: boolean }) {
  return (
    <label className="block space-y-2 text-sm">
      <span className="block font-semibold">{t("note")}</span>
      <textarea
        autoFocus={autoFocus}
        data-autofocus={autoFocus || undefined}
        value={choice.note}
        onChange={(e) => setChoice((c) => ({ ...c, note: e.target.value }))}
        rows={4}
        className="w-full resize-y rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}
