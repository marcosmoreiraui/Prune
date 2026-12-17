// Two components with the same name in different folders: the gate's file says which one it is.
export function Toggle({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  return <button data-size={size} />;
}
