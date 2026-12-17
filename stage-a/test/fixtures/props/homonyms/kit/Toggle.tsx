export function Toggle({ shape = 'round' }: { shape?: 'round' | 'square' }) {
  return <button data-shape={shape} />;
}
