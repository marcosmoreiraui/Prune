// prune for Next: `export default withPrune(nextConfig)` in next.config. Development only.
import type { NextConfig } from 'next';

type Context = { defaultConfig: NextConfig };
type ConfigInput = NextConfig | ((phase: string, context: Context) => NextConfig | Promise<NextConfig>);

export declare function withPrune(config?: ConfigInput): (phase: string, context: Context) => Promise<NextConfig>;
export default withPrune;
