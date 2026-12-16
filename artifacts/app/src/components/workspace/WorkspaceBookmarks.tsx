import { useArchiveState } from "@/hooks/useArchiveState";
import { useBookmarks } from "@/hooks/useBookmarks";
import ArchiveBookmarksView from "../archive/ArchiveBookmarksView";
import { ArchiveAIProvider } from "../archive/ArchiveAIProvider";
import { usePendingDeletes } from "../archive/pending-deletes";

export default function WorkspaceBookmarks() {
  const archive = useArchiveState();
  const bookmarks = useBookmarks();
  const pending = usePendingDeletes();
  const blocks = pending.size ? archive.blocks.filter(b => !pending.has(b.id)) : archive.blocks;
  return <ArchiveAIProvider><div className="mt-5">
    <ArchiveBookmarksView bookmarks={bookmarks} blocks={blocks} updateBlock={archive.updateBlock} deleteBlock={archive.deleteBlock} />
  </div></ArchiveAIProvider>;
}
