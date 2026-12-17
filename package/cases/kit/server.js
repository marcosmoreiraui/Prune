// next/server, for the copy of a file a case draws: there is no request, and nothing runs after one.
export const connection = async () => {};
export const after = () => {};
export const unstable_after = after;
export const NextResponse = Response;
export const NextRequest = Request;
export const userAgent = () => ({ isBot: false, ua: navigator.userAgent, browser: {}, device: {}, engine: {}, os: {}, cpu: {} });
export const userAgentFromString = userAgent;
