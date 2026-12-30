export function trackMaxSpace(targetScore: number): number {
  return targetScore > 0 ? Math.max(targetScore, 20) : 30;
}

// The existing track includes the starting cell 0, so cells 0..30 make 31 cells.
export function trackCellCount(targetScore: number): number {
  return trackMaxSpace(targetScore) + 1;
}

export function trackPosition(score: number, cells: number): { cell: number; lap: number } {
  const safe = Math.max(0, Math.floor(score));
  return { cell: safe % cells, lap: Math.floor(safe / cells) + 1 };
}
