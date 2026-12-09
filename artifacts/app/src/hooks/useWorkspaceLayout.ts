import { useCallback, useMemo, useState } from "react";
import { useUserSettings } from "./useUserSettings";
import { layoutReducer, normalizeLayout, sameLayout, type LayoutAction, type WorkspaceLayout } from "@/lib/workspace-layout";

/**
 * The Workspace layout with an edit mode: changes apply to a draft at once
 * and are saved to preferences.workspace on Done (only when something
 * changed). Cancel drops the draft.
 */
export function useWorkspaceLayout() {
  const { preferences, saveWorkspaceLayout, loading } = useUserSettings();
  const saved = useMemo(() => normalizeLayout(preferences.workspace), [preferences.workspace]);
  const [draft, setDraft] = useState<WorkspaceLayout | null>(null);
  const editing = draft !== null;
  const layout = draft ?? saved;

  const startEditing = useCallback(() => setDraft(saved), [saved]);
  const cancel = useCallback(() => setDraft(null), []);
  const dispatch = useCallback((action: LayoutAction) => {
    setDraft((d) => (d ? layoutReducer(d, action) : d));
  }, []);
  const done = useCallback(async () => {
    const d = draft;
    setDraft(null);
    if (d && !sameLayout(d, saved)) await saveWorkspaceLayout(d);
  }, [draft, saved, saveWorkspaceLayout]);

  return { layout, editing, loading, startEditing, cancel, done, dispatch };
}
