// The loader for Next (withPrune adds it in `next dev` only): the server's URL comes in PRUNE_DEV_URL,
// which withPrune sets in next.config's `env` during development.
import React from 'react';
import ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { loadPrune } from './loader-core.mjs';

loadPrune(process.env.PRUNE_DEV_URL, React, ReactDOM, ReactDOMClient);
