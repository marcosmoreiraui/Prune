// prune for Next (CommonJS config): `module.exports = withPrune(nextConfig)`. Development only.
import type { NextConfig } from 'next';

type Context = { defaultConfig: NextConfig };
type ConfigInput = NextConfig | ((phase: string, context: Context) => NextConfig | Promise<NextConfig>);

declare function withPrune(config?: ConfigInput): (phase: string, context: Context) => Promise<NextConfig>;
declare namespace withPrune {
  export { withPrune };
  export { withPrune as default };
}
export = withPrune;
