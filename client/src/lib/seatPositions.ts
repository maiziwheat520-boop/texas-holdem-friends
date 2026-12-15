// Keep the outer seats inside the felt container, even on narrow screens.
const left = 'max(var(--seat-edge), 15%)';
const right = 'calc(100% - max(var(--seat-edge), 15%))';
const self = { top: '100%', left: '50%' };
const opposite = { top: '0%', left: '50%' };

export function getSeatPositions(count: number) {
  if (count === 2) return [self, opposite];
  if (count === 6) {
    return [
      self,
      { top: '70%', left },
      { top: '28%', left },
      opposite,
      { top: '28%', left: right },
      { top: '70%', left: right },
    ];
  }
  return [
    self,
    { top: '79%', left },
    { top: '56%', left: 'max(var(--seat-edge), 9%)' },
    { top: '33%', left },
    { top: '0%', left: 'min(38%, calc(50% - var(--seat-edge)))' },
    { top: '0%', left: 'max(62%, calc(50% + var(--seat-edge)))' },
    { top: '33%', left: right },
    { top: '56%', left: 'calc(100% - max(var(--seat-edge), 9%))' },
    { top: '79%', left: right },
  ];
}
