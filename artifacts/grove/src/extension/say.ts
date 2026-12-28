/** What the panel asks of the worker. Only the worker talks to the database: two copies of one sign-in would end each other. */
export type Ask =
  | { do: "wait"; id: string } | { do: "retry"; id: string } | { do: "undo"; id: string } | { do: "forget"; id: string }
  | { do: "words"; id: string; words: string; tags: string[] }
  | { do: "note"; id: string; text: string; pictures: string[] }
  | { do: "signin"; email: string; password: string } | { do: "signout" } | { do: "status" }
  | { do: "size"; height: number } | { do: "close" } | { do: "open"; what: "home" | "note" };

export interface Outcome {
  state: "saved" | "waiting" | "signin" | "problem";
  problem?: string;
  /** Could not even be read from the page, so there is nothing to try again with. */
  lost?: boolean;
  /** Had already been saved a moment ago. */
  again?: boolean;
  what: { title: string; host: string; picture: string; video: boolean };
  tags: string[];
}
export interface Status { email: string | null; waiting: { id: string; title: string; problem: string }[] }

export async function ask<T = void>(m: Ask): Promise<T> {
  const r = (await chrome.runtime.sendMessage(m)) as { value?: T; error?: string } | undefined;
  if (!r || r.error) throw new Error(r?.error ?? "Grove did not answer. Try once more.");
  return r.value as T;
}
