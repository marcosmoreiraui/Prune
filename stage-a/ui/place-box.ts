/** Where a box opens beside a spot, on the app, a component's page and the canvas of cases: after it, else before it, and
 *  never past the edges of what is in view */
export const beside = (after: number, before: number, width: number, left: number, right: number): number =>
  (after + width <= right ? after : Math.max(left, Math.min(before, right - width)));
