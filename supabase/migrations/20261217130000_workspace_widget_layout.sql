-- Workspace layout for every widget the user owns, including agent-made ones.
-- RLS lets the app client update only created_by = 'user' rows (the content of an
-- agent widget belongs to the agent), but hiding, moving and resizing a widget is the
-- user's own choice. Column-level RLS does not exist, so the change goes through this
-- function, which touches only position, size and hidden, and only the caller's rows.
-- Idempotent: safe to run twice.

CREATE OR REPLACE FUNCTION public.set_workspace_widget_layout(
  p_id uuid,
  p_position integer,
  p_size text,
  p_hidden boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  UPDATE public.workspace_widgets
     SET position = COALESCE(p_position, position),
         size = COALESCE(p_size, size),
         hidden = COALESCE(p_hidden, hidden),
         updated_at = now()
   WHERE id = p_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'widget not found'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.set_workspace_widget_layout(uuid, integer, text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_workspace_widget_layout(uuid, integer, text, boolean) TO authenticated;
