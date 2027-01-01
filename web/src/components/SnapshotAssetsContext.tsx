import { createContext, useContext, type ReactNode } from "react";
import type { CustomEmojiAsset, ResolvedMentions, RewindSnapshot } from "@rewind/core";

export interface SnapshotAssetsContextValue {
  customEmojis?: Record<string, CustomEmojiAsset>;
  resolvedMentions?: ResolvedMentions;
}

const SnapshotAssetsContext = createContext<SnapshotAssetsContextValue>({});

export function SnapshotAssetsProvider({
  snapshot,
  children,
}: {
  snapshot: RewindSnapshot;
  children: ReactNode;
}) {
  return (
    <SnapshotAssetsContext.Provider
      value={{
        customEmojis: snapshot.customEmojis,
        resolvedMentions: snapshot.resolvedMentions,
      }}
    >
      {children}
    </SnapshotAssetsContext.Provider>
  );
}

export function useSnapshotAssets(): SnapshotAssetsContextValue {
  return useContext(SnapshotAssetsContext);
}
