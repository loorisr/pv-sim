export type Screen = 'site' | 'array' | 'equipment' | 'sizing' | 'results' | 'selfuse';

export type StepStatus = 'todo' | 'done' | 'bad';

export const SCREENS: { id: Screen; label: string }[] = [
  { id: 'site', label: 'Site' },
  { id: 'array', label: 'Array' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'sizing', label: 'Sizing' },
  { id: 'results', label: 'Results' },
  { id: 'selfuse', label: 'Self-use' },
];
