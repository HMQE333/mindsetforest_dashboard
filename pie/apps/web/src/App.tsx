import { MessageCircle } from "lucide-react";
import { NavProvider, useNav } from "@/ui/nav";
import { Home } from "@/views/Home";
import { SheetHost } from "@/views/Sheets";

function GlobalChatButton() {
  const { sheet, open } = useNav();
  if (sheet?.kind === "chat") return null;
  return (
    <button onClick={() => open({ kind: "chat" })} aria-label="Open chat"
      className="fixed bottom-5 right-5 z-[60] grid h-12 w-12 place-items-center rounded-full accent-grad text-white shadow-xl shadow-violet/30 transition-transform hover:scale-105 sm:bottom-7 sm:right-7">
      <MessageCircle className="h-5 w-5" />
    </button>
  );
}

export function App() {
  return (
    <NavProvider>
      <div className="min-h-full bg-[radial-gradient(1200px_500px_at_50%_-120px,hsl(263_70%_58%/0.10),transparent)]">
        <Home />
      </div>
      <SheetHost />
      <GlobalChatButton />
    </NavProvider>
  );
}
