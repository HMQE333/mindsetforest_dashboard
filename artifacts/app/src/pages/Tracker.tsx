import { Navigate } from "react-router-dom";
import { useIsWatch } from "@/hooks/useIsWatch";
import { useAssistantCurrentScope } from "@/hooks/useAssistant";
import TrackerView from "@/components/tracker/TrackerView";

/**
 * /tracker. Stats is a tab of the main app now: this route sends there (old links,
 * bookmarks). Only the small-screen (watch) layout is still served from here.
 */
export default function Tracker() {
  const isWatch = useIsWatch();
  useAssistantCurrentScope(isWatch ? "tracker" : null);
  if (!isWatch) return <Navigate to="/" state={{ module: "tracker" }} replace />;
  return (
    <div className="min-h-screen bg-background">
      <TrackerView watch />
    </div>
  );
}
