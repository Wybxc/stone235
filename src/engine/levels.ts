// Both players share one policy and one search. The index is one-based.
// Temperature samples are reproducible from the complete move history.
// Visits are a fixed cap after evaluating the root.
export const levels = [
  { label: '入门', visits: 0, temperature: 3.13 },
  { label: '普通', visits: 0, temperature: 1.06 },
  { label: '高手', visits: 1024, temperature: 0 },
  { label: '宗师', visits: 65536, temperature: 0 },
] as const
export const defaultLevel = 2
export const recommendationLevel = 4
