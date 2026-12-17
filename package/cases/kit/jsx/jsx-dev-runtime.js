import * as dev from 'react/jsx-dev-runtime';
import { given, server } from './jsx-runtime.js';

export const Fragment = dev.Fragment;
export const jsxDEV = (type, props, ...rest) => dev.jsxDEV(server(type), given(props), ...rest);
