// The selection lives in the query string (?t=<technology>), which cannot be read
// while prerendering, so this page is rendered in the browser only.
export const ssr = false;
