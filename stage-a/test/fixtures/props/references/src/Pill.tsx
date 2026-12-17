// A component in a project that tsconfig.json only references (the layout create-vite writes).
export function Pill({ tone = 'plain' }: { tone?: 'plain' | 'loud'; compact?: boolean }) {
  return <span data-tone={tone} />;
}
