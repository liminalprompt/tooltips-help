export type Framing = "plain" | "value" | "trust" | "tech" | "resume";
export interface ClientTerm { id: string; term: string; aliases: string[]; definition: string; score: number; slug?: string; mentions?: "first" | "all"; excludePaths?: string[] }
export interface ClientBundle { terms: ClientTerm[]; perPageCap: number; mentions: "first" | "all"; glossaryBase?: string }
export interface Decision { framing: Framing; show: boolean; text: string; source: string }
