export type Framing = "plain" | "value" | "trust" | "tech" | "resume";
export interface ClientTerm { id: string; term: string; aliases: string[]; definition: string; score: number; slug?: string }
export interface ClientBundle { terms: ClientTerm[]; perPageCap: number; glossaryBase?: string }
export interface Decision { framing: Framing; show: boolean; text: string; source: string }
