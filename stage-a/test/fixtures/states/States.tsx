import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import useSWR from 'swr';
import { use, useState } from 'react';

type User = { id: string; name: string };
type Page = { items: User[]; total: number };

// a query's three states, each with its own branch
export function UserList() {
  const { data, isPending, error } = useQuery<User[]>({ queryKey: ['users'] });
  if (isPending) return <p className="skeleton">…</p>;
  if (error) return <p role="alert">{error.message}</p>;
  if (data.length === 0) return <p>No users yet</p>;
  return <ul>{data.map((u) => (u.name ? <li key={u.id}>{u.name}</li> : null))}</ul>;
}

// the result kept whole, the status compared, and the list inside the data
export function PagedList() {
  const q = useQuery<Page>({ queryKey: ['page'] });
  if (q.status === 'error') return <div>Failed</div>;
  return (
    <section>
      {q.isFetching && <span>Updating</span>}
      {q.data?.items.length ? <ol /> : <em>Nothing here</em>}
    </section>
  );
}

// no data yet: loading
export function Profile() {
  const { data } = useQuery<User>({ queryKey: ['me'] });
  if (!data) return <div className="spinner" />;
  return <b>{data.name}</b>;
}

// props: an array and an error; a boolean named like a state is a variant, not read by its name
export function Messages({ messages, failure, isLoading, tone }: { messages: string[]; failure?: Error | null; isLoading?: boolean; tone?: 'a' | 'b' }) {
  if (failure) return <p>{failure.message}</p>;
  if (isLoading) return <p>Wait</p>;
  return (
    <div className={tone === 'a' ? 'x' : 'y'}>
      {messages.length === 0 ? <p>Start the chat</p> : messages.map((m) => <span key={m}>{m}</span>)}
    </div>
  );
}

// a branch that draws nothing, and a list made from a prop with array methods (empty when the prop is)
export function Table(props: { rows: User[] }) {
  const [filter] = useState('');
  const visible = props.rows.filter((r) => r.name.includes(filter));
  if (!props.rows) return null;
  return <table>{visible.length ? <tbody /> : <caption>No results</caption>}</table>;
}

// a list computed from something prune can't set; a flag made of two query fields
declare function useRows(): User[];
export function Other() {
  const rows = useRows();
  const a = useQuery<User[]>({ queryKey: ['a'] });
  const b = useQuery<User[]>({ queryKey: ['b'] });
  const busy = a.isLoading || b.isLoading;
  if (busy) return <p>…</p>;
  return <div>{rows.length > 0 && <ul />}</div>;
}

// loading and error are a parent's: Suspense and an error boundary
export function Suspended({ p }: { p: Promise<string> }) {
  const { data } = useSuspenseQuery<User>({ queryKey: ['s'] });
  const text = use(p);
  return <i>{data.name}{text}</i>;
}

// SWR
export function Avatar() {
  const { data, error, isLoading } = useSWR<User>('/me');
  if (isLoading) return <span>…</span>;
  if (error) return <span>!</span>;
  return <img alt={data?.name} />;
}

// comparisons that don't tell a state apart, and a context read with use(): nothing
declare const Ctx: { Provider: unknown; _currentValue: string };
export function Unclear({ rows }: { rows: User[] }) {
  const q = useQuery<User[]>({ queryKey: ['u'] });
  // @ts-expect-error a context, not a promise (the miniature `use` takes promises only)
  const theme = use(Ctx);
  if (q.isPending === undefined) return <p>?</p>;
  return <div className={theme}>{rows.length >= 0 ? <ul /> : <i>none</i>}</div>;
}
