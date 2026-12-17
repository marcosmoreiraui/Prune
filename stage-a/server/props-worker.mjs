// The props service in a process of its own: the checker's first answer for a project takes seconds and
// hundreds of megabytes; the server keeps answering meanwhile, and a worker that outgrows its memory
// limit dies alone and is replaced (server.mjs). A thread was not enough: V8 aborted the whole server.
import { createPropsService } from './props.mjs';

const svc = createPropsService({ root: process.env.PRUNE_APP_ROOT });
process.on('message', ({ id, op, args }) => {
  let result;
  try {
    result = op === 'usages' ? svc.usages(args) : op === 'components' ? svc.components(args) : op === 'returned' ? svc.returned(args) : op === 'use' ? svc.propsAtUse(args) : op === 'name' ? svc.propsByName(args) : svc.props(args);
  } catch (e) { result = { error: String((e && e.message) || e).slice(0, 300) }; }
  process.send({ id, result });
});
// the server went away: nothing left to answer
process.on('disconnect', () => process.exit(0));
