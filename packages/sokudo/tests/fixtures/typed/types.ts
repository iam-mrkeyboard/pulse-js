export interface User { id: number; name: string; address?: { city: string } }
export interface Props { label: string; kind?: 'a' | 'b' }
export const users: User[] = [];

export interface Home { id: number; title: string; saved: boolean; owner?: { name: string } }
export const search = async (text: string, signal: AbortSignal): Promise<Home[]> => { signal.throwIfAborted(); return [{ id: text.length, title: text, saved: false }]; };
