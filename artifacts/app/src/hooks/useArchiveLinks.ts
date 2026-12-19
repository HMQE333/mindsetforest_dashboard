import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { indexArchive, type ArchiveLinkIndex } from "@/lib/archive-links";

/**
 * The Archive's links (lib/archive-links.ts), worked out once per change of
 * the notes and shared by everything inside the Archive: the stream, the
 * peek, the reader, the editor. Outside the Archive there is no index and
 * [[links]] read as plain text.
 */
const ArchiveLinksContext = createContext<ArchiveLinkIndex<ArchiveBlock> | null>(null);

export function ArchiveLinksProvider({ blocks, children }: { blocks: readonly ArchiveBlock[]; children: ReactNode }) {
  const index = useMemo(() => indexArchive(blocks), [blocks]);
  return createElement(ArchiveLinksContext.Provider, { value: index }, children);
}

/** The Archive's link index, or null outside the Archive. */
export function useArchiveLinks(): ArchiveLinkIndex<ArchiveBlock> | null {
  return useContext(ArchiveLinksContext);
}
