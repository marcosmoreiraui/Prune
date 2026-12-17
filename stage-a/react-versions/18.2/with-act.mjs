// React 18.2 as the tests import it: `act` moved to `react` in 18.3; before, it was in react-dom/test-utils.
export * from 'react-real';
import * as React from 'react-real';
export default React.default || React;
export { act } from 'react-dom-real/test-utils';
