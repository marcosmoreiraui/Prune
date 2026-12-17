export default function Thing(p: { tone?: string; children?: unknown }) { return <b>{p.children as any}</b>; }
